// The tile wall: one WebGL2 canvas that draws glazed tiles, changes them from one
// look to the next in a wave, and lets the glaze be pushed around while it is wet.

import { VERT, WALL_FRAG, SIM_ADVECT, SIM_FORCE, SIM_DIVERGENCE, SIM_PRESSURE, SIM_PROJECT, PETALS } from './shaders.js'
import { makeBar } from './bar.js'

/** '#rrggbb' to three floats. */
export const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)

/** The glazes: one per ingredient, plus the potter's whites, outline and grout. */
export const GLAZE = {
  cobalt: '#17348f',
  red: '#c9302a',
  amber: '#cf8320',
  green: '#2e8a5b',
  white: '#f3efe4',
  ochre: '#e3a62a',
  manganese: '#3a2431',
  grout: '#cdc5b4',
}
const INK_ORDER = ['cobalt', 'red', 'amber', 'green', 'white', 'ochre', 'manganese', 'grout']

const LOOK_FLOATS = ['pattern', 'variety', 'grout', 'lineW', 'raised', 'gloss', 'breathe', 'seed', 'rosR', 'rosGlow', 'bar']
const LOOK_COLORS = ['base', 'c1', 'c2', 'c3', 'c4', 'line', 'ink', 'ink2']

/**
 * A look is everything about how the wall is tiled at one moment. Colours are
 * '#rrggbb'. Missing fields fall back to a plain white wall.
 */
export function makeLook(look = {}) {
  return {
    pattern: 0,
    variety: 0,
    grout: 1,
    lineW: 0.03,
    raised: 1,
    gloss: 1,
    breathe: 0,
    seed: 0,
    rosR: 0,
    rosGlow: 0,
    bar: 0,
    base: GLAZE.white,
    c1: GLAZE.cobalt,
    c2: GLAZE.cobalt,
    c3: GLAZE.ochre,
    c4: GLAZE.white,
    line: '#fbf9f2',
    ink: GLAZE.cobalt,
    ink2: GLAZE.red,
    ...look,
  }
}

function compile(gl, type, src) {
  const sh = gl.createShader(type)
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh)
    gl.deleteShader(sh)
    throw new Error(`shader: ${log}`)
  }
  return sh
}

function program(gl, vs, fragSrc) {
  const p = gl.createProgram()
  gl.attachShader(p, vs)
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragSrc))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(p)}`)
  const locs = new Map()
  return {
    p,
    /** Uniform location by name, looked up once. */
    u: (name) => {
      if (!locs.has(name)) locs.set(name, gl.getUniformLocation(p, name))
      return locs.get(name)
    },
  }
}

/**
 * Start the wall on a canvas. Returns null when the browser cannot draw it
 * (no WebGL2, or the shader would not build), so the page can fall back.
 */
export function createWall(canvas, { calm = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  if (!gl) return null

  let wall, advect, force, divergence, pressure, project
  try {
    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    wall = program(gl, vs, WALL_FRAG)
    advect = program(gl, vs, SIM_ADVECT)
    force = program(gl, vs, SIM_FORCE)
    divergence = program(gl, vs, SIM_DIVERGENCE)
    pressure = program(gl, vs, SIM_PRESSURE)
    project = program(gl, vs, SIM_PROJECT)
  } catch (err) {
    console.warn('[wall]', err.message)
    return null
  }
  gl.bindVertexArray(gl.createVertexArray())
  gl.disable(gl.BLEND)
  gl.disable(gl.DEPTH_TEST)

  // The glaze can only move if this GPU can render to half-float textures.
  const canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))

  const tex = (w, h, internal, format, type, filter, data = null) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data)
    return t
  }
  const target = (w, h, internal, format) => {
    const t = tex(w, h, internal, format, gl.HALF_FLOAT, gl.LINEAR)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return { t, fb, w, h, ok }
  }
  const pair = (w, h, internal, format) => {
    let a = target(w, h, internal, format)
    let b = target(w, h, internal, format)
    return {
      get read() { return a },
      get write() { return b },
      swap() { [a, b] = [b, a] },
      ok: a.ok && b.ok,
      free() { for (const x of [a, b]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb) } },
    }
  }

  const black = new Uint8Array([0, 0, 0, 255])
  const blank = tex(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, black)
  // Three lettering textures: the look leaving, the look arriving, and one
  // painted ahead of time so the next change does not have to wait for an upload.
  let murA = tex(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, black)
  let murB = tex(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, black)
  let murNext = tex(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, black)
  const NO_MAP = { map: [0, 0, 1, 0], size: [1, 1] }
  let mapA = NO_MAP
  let mapB = NO_MAP
  let staged = null // { mural, map }

  let sim = null // { vel, prs, div, disp, cell }
  let quality = 1
  let dpr = 1
  let cssW = 1
  let cssH = 1

  const s = {
    A: makeLook(),
    B: makeLook(),
    fillA: new Float32Array(PETALS),
    fillB: new Float32Array(PETALS),
    /** Wall y, in tiles, of the shelf the painted bar stands on (a tile edge: n + 0.5). */
    junc: 3.5,
    /** Where wall (0,0) sits and how big a tile is, in CSS px. */
    cam: { x: 0, y: 0, tile: 80 },
    /** The change of look: where it began (wall coords, in tiles), seconds since, tiles per second. */
    wave: { x: 0, y: 0, t: 1e3, speed: 8 },
    /** How long one tile takes to change, in seconds. */
    morphDur: 0.95,
    light: [0, 0],
    press: [0, 0, 0],
    spin: 0,
    kiln: 0,
    stir: 0,
    /** How far stirring has turned the wheel, in radians. */
    wind: 0,
    drops: [-1, -1],
    /** Where the painted bottle, mixing glass and tumbler are (see bar.js). */
    bar: makeBar(),
    /** How fast pushed glaze slumps back, per second. 0: it stays where it is put. */
    heal: 1.1,
    calm,
  }
  const queue = [] // forces waiting for the next simulation step

  function buildSim() {
    if (sim) { sim.vel.free(); sim.prs.free(); sim.disp.free(); gl.deleteTexture(sim.div.t); gl.deleteFramebuffer(sim.div.fb) }
    sim = null
    if (!canFloat) return
    const long = 128
    const k = long / Math.max(cssW, cssH)
    const w = Math.max(8, Math.round(cssW * k))
    const h = Math.max(8, Math.round(cssH * k))
    const next = {
      w, h,
      vel: pair(w, h, gl.RG16F, gl.RG),
      prs: pair(w, h, gl.R16F, gl.RED),
      div: target(w, h, gl.R16F, gl.RED),
      disp: pair(w * 2, h * 2, gl.RG16F, gl.RG),
      /** One simulation cell in CSS px. */
      cell: cssW / w,
    }
    if (next.vel.ok && next.prs.ok && next.div.ok && next.disp.ok) sim = next
  }

  function resize() {
    const r = canvas.getBoundingClientRect()
    cssW = Math.max(1, r.width)
    cssH = Math.max(1, r.height)
    // Keep the drawn picture under a pixel budget so phones stay smooth.
    const budget = 2.3e6 * quality
    dpr = Math.min(window.devicePixelRatio || 1, 2) * Math.min(1, quality + 0.25)
    dpr = Math.min(dpr, Math.sqrt(budget / (cssW * cssH)))
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    buildSim()
  }

  /** Put a mural (see mural.js) into a texture; returns where it sits on the wall. */
  function upload(t, mural) {
    gl.bindTexture(gl.TEXTURE_2D, t)
    if (!mural) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, black)
      return NO_MAP
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mural.canvas)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    return { map: [mural.ox, mural.oy, mural.tile, 1], size: [mural.canvas.width, mural.canvas.height] }
  }

  const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t) }
  const draw = (fb, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function stepSim(dt) {
    const { vel, prs, div, disp, w, h } = sim
    const texel = [1 / w, 1 / h]

    gl.useProgram(advect.p)
    gl.uniform2fv(advect.u('uTexel'), texel)
    gl.uniform1f(advect.u('uDt'), dt)
    gl.uniform1i(advect.u('uVel'), 0)
    gl.uniform1i(advect.u('uSrc'), 1)
    gl.uniform1f(advect.u('uDisp'), 0)
    gl.uniform1f(advect.u('uKeep'), Math.exp(-1.6 * dt))
    bind(0, vel.read.t); bind(1, vel.read.t)
    draw(vel.write.fb, w, h); vel.swap()

    if (queue.length) {
      gl.useProgram(force.p)
      const m = Math.min(cssW, cssH)
      gl.uniform2f(force.u('uAspect'), cssW / m, cssH / m)
      gl.uniform1i(force.u('uSrc'), 0)
      for (const f of queue.splice(0, 6)) {
        gl.uniform2f(force.u('uPoint'), f.x / cssW, 1 - f.y / cssH)
        gl.uniform2f(force.u('uForce'), f.fx, f.fy)
        gl.uniform1f(force.u('uRadius'), f.radius)
        gl.uniform1f(force.u('uKind'), f.kind)
        bind(0, vel.read.t)
        draw(vel.write.fb, w, h); vel.swap()
      }
      queue.length = 0
    }

    gl.useProgram(divergence.p)
    gl.uniform2fv(divergence.u('uTexel'), texel)
    gl.uniform1i(divergence.u('uVel'), 0)
    bind(0, vel.read.t)
    draw(div.fb, w, h)

    gl.useProgram(pressure.p)
    gl.uniform2fv(pressure.u('uTexel'), texel)
    gl.uniform1i(pressure.u('uP'), 0)
    gl.uniform1i(pressure.u('uDiv'), 1)
    bind(1, div.t)
    for (let i = 0; i < 14; i++) {
      gl.uniform1f(pressure.u('uKeep'), i === 0 ? 0.8 : 1)
      bind(0, prs.read.t)
      draw(prs.write.fb, w, h); prs.swap()
    }

    gl.useProgram(project.p)
    gl.uniform2fv(project.u('uTexel'), texel)
    gl.uniform1i(project.u('uP'), 0)
    gl.uniform1i(project.u('uVel'), 1)
    bind(0, prs.read.t); bind(1, vel.read.t)
    draw(vel.write.fb, w, h); vel.swap()

    gl.useProgram(advect.p)
    gl.uniform1f(advect.u('uDisp'), 1)
    gl.uniform1f(advect.u('uKeep'), Math.exp(-s.heal * dt))
    bind(0, vel.read.t); bind(1, disp.read.t)
    draw(disp.write.fb, disp.read.w, disp.read.h); disp.swap()
  }

  function setLook(prefix, look) {
    for (const k of LOOK_FLOATS) gl.uniform1f(wall.u(`${prefix}.${k}`), look[k])
    for (const k of LOOK_COLORS) gl.uniform3fv(wall.u(`${prefix}.${k}`), rgb(look[k]))
  }
  const inks = new Float32Array(INK_ORDER.flatMap((k) => rgb(GLAZE[k])))

  /** Advance the glaze and draw one frame. dt in seconds. */
  function frame(dt, time) {
    s.wave.t += dt
    if (sim) stepSim(Math.min(dt, 1 / 30))

    gl.useProgram(wall.p)
    gl.uniform2f(wall.u('uRes'), canvas.width, canvas.height)
    gl.uniform1f(wall.u('uTime'), time)
    gl.uniform2f(wall.u('uOrigin'), s.cam.x * dpr, s.cam.y * dpr)
    gl.uniform1f(wall.u('uTile'), s.cam.tile * dpr)
    gl.uniform4f(wall.u('uWave'), s.wave.x, s.wave.y, s.wave.t, s.wave.speed)
    gl.uniform4fv(wall.u('uMapA'), mapA.map)
    gl.uniform4fv(wall.u('uMapB'), mapB.map)
    gl.uniform2fv(wall.u('uMurSizeA'), mapA.size)
    gl.uniform2fv(wall.u('uMurSizeB'), mapB.size)
    gl.uniform1f(wall.u('uMorphDur'), s.calm ? 0.4 : s.morphDur)
    gl.uniform2fv(wall.u('uLight'), s.light)
    gl.uniform3fv(wall.u('uPress'), s.press)
    gl.uniform1f(wall.u('uSpin'), s.spin)
    gl.uniform1f(wall.u('uKiln'), s.kiln)
    gl.uniform1f(wall.u('uStir'), s.stir)
    gl.uniform1f(wall.u('uWind'), s.wind)
    gl.uniform1f(wall.u('uCalm'), s.calm ? 1 : 0)
    gl.uniform3fv(wall.u('uInk'), inks)
    gl.uniform2f(wall.u('uDrop[0]'), s.drops[0], 0)
    gl.uniform2f(wall.u('uDrop[1]'), s.drops[1], 0)
    setLook('uA', s.A)
    setLook('uB', s.B)
    gl.uniform1fv(wall.u('uFillA'), s.fillA)
    gl.uniform1fv(wall.u('uFillB'), s.fillB)
    gl.uniform1i(wall.u('uMurA'), 0)
    gl.uniform1i(wall.u('uMurB'), 1)
    gl.uniform1i(wall.u('uDisp'), 2)
    gl.uniform1f(wall.u('uJunc'), s.junc)
    gl.uniform3fv(wall.u('uBot'), s.bar.bot)
    gl.uniform1f(wall.u('uBotLevel'), s.bar.botLevel)
    gl.uniform3fv(wall.u('uCap'), s.bar.cap)
    gl.uniform4fv(wall.u('uStream'), s.bar.stream)
    gl.uniform1f(wall.u('uStreamInk'), s.bar.streamInk)
    gl.uniform1f(wall.u('uKind'), s.bar.kind)
    gl.uniform1f(wall.u('uBotGone'), s.bar.botGone)
    gl.uniform3fv(wall.u('uMix'), s.bar.mix)
    gl.uniform3fv(wall.u('uMixFill'), s.bar.mixFill)
    gl.uniform1f(wall.u('uMixGone'), s.bar.mixGone)
    gl.uniform4fv(wall.u('uSpoon'), s.bar.spoon)
    gl.uniform3fv(wall.u('uCup'), s.bar.cup)
    gl.uniform2fv(wall.u('uCupFill'), s.bar.cupFill)
    gl.uniform3fv(wall.u('uPal'), s.bar.pal)
    gl.uniform2fv(wall.u('uPalFill'), s.bar.palFill)
    gl.uniform2fv(wall.u('uSprig'), s.bar.sprig)
    gl.uniform3fv(wall.u('uClink'), s.bar.clink)
    bind(0, murA); bind(1, murB)
    if (sim) {
      bind(2, sim.disp.read.t)
      const cellPx = sim.cell * dpr
      gl.uniform2f(wall.u('uDispScale'), cellPx, cellPx)
    } else {
      bind(2, blank)
      gl.uniform2f(wall.u('uDispScale'), 0, 0)
    }
    draw(null, canvas.width, canvas.height)
  }

  resize()

  return {
    state: s,
    resize,
    frame,
    /** True when the glaze can be pushed around on this device. */
    get wet() { return !!sim },
    get dpr() { return dpr },
    get size() { return { w: cssW, h: cssH } },
    /** Draw fewer pixels (0.4..1). Used when frames run slow. */
    setQuality(q) { quality = Math.max(0.4, Math.min(1, q)); resize() },
    get quality() { return quality },
    /**
     * Change the wall to a new look, starting from a point on screen (CSS px).
     * The mural is painted lettering from mural.js, or null for none.
     * Returns how long the wave takes to cross the whole wall, in seconds.
     */
    changeTo(look, fills, mural, x, y, { instant = false } = {}) {
      Object.assign(s.A, s.B)
      s.fillA.set(s.fillB)
      ;[murA, murB] = [murB, murA]
      mapA = mapB
      if (staged && staged.mural === mural) {
        ;[murB, murNext] = [murNext, murB]
        mapB = staged.map
      } else {
        mapB = upload(murB, mural)
      }
      staged = null
      Object.assign(s.B, makeLook(look))
      if (fills) s.fillB.set(fills)
      const far = Math.max(Math.hypot(x, y), Math.hypot(cssW - x, y), Math.hypot(x, cssH - y), Math.hypot(cssW - x, cssH - y))
      const v = far / 0.75
      s.wave = { x: (x - s.cam.x) / s.cam.tile, y: (y - s.cam.y) / s.cam.tile, t: instant ? 1e3 : 0, speed: v / s.cam.tile }
      return instant ? 0 : far / v + s.morphDur + 0.1
    },
    /** Upload the next look's lettering now, so changeTo can start without a hitch. */
    prepare(mural) { staged = { mural, map: upload(murNext, mural) } },
    /** Repaint the current look's lettering without a change (after a resize, say). */
    setMural(mural) { mapB = upload(murB, mural) },
    /** Push the glaze at a point: velocity in CSS px per second. */
    push(x, y, vx, vy, radius = 0.085) {
      if (!sim) return
      queue.push({ kind: 0, x, y, fx: vx / sim.cell, fy: -vy / sim.cell, radius })
    },
    /** Twist the glaze about a point. amount: CSS px per second at the rim. */
    swirl(x, y, amount, radius = 0.42) {
      if (!sim) return
      queue.push({ kind: 1, x, y, fx: -amount / sim.cell, fy: 0, radius })
    },
    /** A ring that shoves glaze outward from a point: what a drop does. */
    ring(x, y, amount, at = 0.1, width = 0.06) {
      if (!sim) return
      queue.push({ kind: 2, x, y, fx: amount / sim.cell, fy: at, radius: width })
    },
    /** Put all the glaze back where it belongs at once. */
    settle() {
      if (!sim) return
      for (const t of [sim.disp.read, sim.disp.write, sim.vel.read, sim.vel.write]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
        gl.clearColor(0, 0, 0, 1)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
    },
    /** The current frame as a PNG data URL (call straight after frame()). */
    snapshot: () => canvas.toDataURL('image/png'),
  }
}
