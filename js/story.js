// The story: a plain white wall with one painted tile, then a tap at a time
// through the note, the four pours, the stir, the strain and the garnish, to the recipe card.

import { createWall } from './wall.js'
import { LOOKS } from './looks.js'
import { paintMural } from './mural.js'
import { ANYONE } from './people.js'
import { setupCard } from './recipe.js'
import { CLINK, SHELF, ZOOM, poseBar, pourProgress } from './bar.js'

/** Which ingredient each petal of the rosette stands for (the same order as ING in shaders.js). */
const PETAL_OF = [0, 2, 0, 1, 0, 3, 1, 2, 0, 1, 2]
const TAU = Math.PI * 2
/** How far round the drink has to go to be stirred, in radians. */
const STIRRED = TAU * 2.25

// `poured`: how many ingredients are already in when the step opens. `pours`:
// the ingredient this step adds. `bar`: the bar is painted on the wall for it.
const STEPS = [
  { id: 'cover', poured: 4 },
  { id: 'title', poured: 4 },
  { id: 'note', poured: 4 },
  { id: 'gin', poured: 0, pours: 0, bar: true },
  { id: 'campari', poured: 1, pours: 1, bar: true },
  { id: 'sherry', poured: 2, pours: 2, bar: true },
  { id: 'stgermain', poured: 3, pours: 3, bar: true },
  { id: 'saline', poured: 4, bar: true },
  { id: 'stir', poured: 4, bar: true },
  { id: 'strain', poured: 4, bar: true },
  { id: 'garnish', poured: 4, bar: true },
  { id: 'toast', poured: 4, bar: true },
  { id: 'recipe', poured: 4 },
]
const FIRST = 1 // the first step after the cover
const LAST = STEPS.length - 1

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const smooth = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v) }
const wait = (s) => new Promise((done) => setTimeout(done, s * 1000))
const $ = (id) => document.getElementById(id)

// ---- who it is for: the server writes { code, name, note } into a person's own page
const url = new URL(location.href)
const gift = $('gift') && JSON.parse($('gift').textContent)
const person = { ...ANYONE, ...gift }
// opened from the home screen: there the page is the recipe, not the story
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || url.searchParams.has('home')
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

// each person's home-screen icon opens their own page
if (gift) $('manifest').href = `/${gift.code}.webmanifest`
if (person.name) {
  document.title = `Negroni Fortuna · ${person.name}`
  for (const el of document.querySelectorAll('[data-who]')) el.textContent = person.name
}
for (const el of document.querySelectorAll('[data-who-comma]')) el.textContent = person.name ? `, ${person.name}` : ''
document.querySelector('[data-note-hello]').textContent = person.name ? `${person.name},` : 'Hello,'
document.querySelector('[data-note-body]').replaceChildren(
  ...[person.note].flat().map((text) => Object.assign(document.createElement('p'), { textContent: text })),
)

const stage = $('stage')
const sections = STEPS.map((step) => document.querySelector(`[data-step="${step.id}"]`))
const wall = createWall($('wall'), { calm })

if (!wall) {
  // no WebGL2: the same words as an ordinary page
  document.documentElement.classList.add('plain')
  setupCard({ standalone })
} else {
  run()
}

function run() {
  const s = wall.state
  s.junc = SHELF
  let cam = s.cam

  // ---- layout: the whole scene is measured in tiles, so one number sizes it
  const bars = $('bars')
  function layout() {
    wall.resize()
    const { w, h } = wall.size
    const safe = Math.max(0, parseFloat(getComputedStyle(bars).top) - 9) || 0
    // 3 tiles of plaque and a margin across; plaque, rosette, the bar and the lower wall down
    const tile = Math.round(clamp(Math.min(w / 4.3, (h - safe) / 9.25), 48, 120))
    cam = s.cam = { x: Math.round(w / 2), y: Math.round(safe + 3.75 * tile + Math.max(0, h - safe - 9.25 * tile) * 0.35), tile }
    stage.style.setProperty('--tile', `${tile}px`)
    stage.style.setProperty('--cx', `${cam.x}px`)
    stage.style.setProperty('--cy', `${cam.y}px`)
  }
  // ---- lettering, painted once per step and again after a resize
  let fonts = false
  const murals = new Map()
  function muralFor(i) {
    if (!fonts) return null
    if (!murals.has(i)) murals.set(i, paintMural(sections[i], cam, wall.dpr))
    return murals.get(i)
  }

  // ---- the steps
  let cur = -1
  let token = 0 // changes with every step, so late-arriving work can tell it is stale
  let entered = 0 // when the current step opened, in seconds
  let kiln = null // { t, fired } while the wall is being fired; t < 0 until it starts
  let stir = { wound: 0, turned: 0, speed: 0, auto: false }
  let wheel = 0 // how far stirring has turned the rosette, ever
  let drops = 0
  let barWas = null // how the bar stood when the current step opened
  let clinked = false
  const now = () => performance.now() / 1000

  function fillsFor(step) {
    return Float32Array.from(PETAL_OF, (ingredient) => (ingredient < step.poured ? 1 : 0))
  }

  /** Go to a step, changing the wall from a point on screen. */
  function go(i, x = cam.x, y = cam.y, { instant = false } = {}) {
    i = clamp(i, 0, LAST)
    if (i === cur) return
    const step = STEPS[i]
    kiln = null
    s.drops = [-1, -1]
    barWas = STEPS[cur]?.bar && !instant ? structuredClone(s.bar) : null
    clinked = false
    cur = i
    token++
    entered = now()
    drops = 0

    sections.forEach((el, n) => el.classList.toggle('on', n === i))
    bars.hidden = i === 0 || i === LAST
    ;[...bars.children].forEach((bar, n) => bar.classList.toggle('done', n + FIRST <= i))
    $('back').hidden = i <= FIRST || i === LAST
    $('next').hidden = i === LAST
    $('next').setAttribute('aria-label', i === 0 ? 'Open' : 'Next')

    if (step.id === 'stir') {
      stir = { wound: 0, turned: 0, speed: 0, auto: false }
      s.stir = 0
      s.wind = 0
    }
    // the toast: the glasses clink in front of the old wall, and that fires it. It
    // goes to white heat and comes back changed
    if (step.id === 'toast' && !calm && !instant) kiln = { t: -CLINK - 0.2, fired: false }
    else show(i, x, y, instant)
  }

  function show(i, x, y, instant) {
    const step = STEPS[i]
    const my = token
    const look = step.bar ? { ...LOOKS[step.id], bar: 1 } : LOOKS[step.id]
    wall.changeTo(look, fillsFor(step), muralFor(i), x, y, { instant })
    // have the next step's lettering uploaded before it is asked for
    if (i < LAST) setTimeout(() => { if (my === token) wall.prepare(muralFor(i + 1)) }, 700)
  }

  // ---- taps, drags and keys
  const next = (x, y) => {
    const step = STEPS[cur]
    if (cur === LAST) return
    // a tap on a drink that is not stirred yet stirs it for you, then moves on
    if (step.id === 'stir' && s.stir < 1 && !calm) return void (stir.auto = true)
    go(cur + 1, x, y)
  }
  const back = (x, y) => { if (cur > FIRST && cur < LAST) go(cur - 1, x, y) }
  const onTile = (x, y) => Math.abs(x - cam.x) < cam.tile * 0.8 && y - cam.y > -cam.tile * 0.8 && y - cam.y < cam.tile * 1.7

  let ptr = null
  const look = { x: 0, y: 0 } // where the pointer is, -0.5..0.5, for the window light
  stage.addEventListener('pointerdown', (e) => {
    if (ptr || e.target.closest('.card') || (e.pointerType === 'mouse' && e.button !== 0)) return
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: now(), far: 0 }
    stage.setPointerCapture(e.pointerId)
    s.press = [Math.round((e.clientX - cam.x) / cam.tile), Math.round((e.clientY - cam.y) / cam.tile), s.press[2]]
  })
  stage.addEventListener('pointermove', (e) => {
    look.x = e.clientX / wall.size.w - 0.5
    look.y = e.clientY / wall.size.h - 0.5
    if (!ptr || e.pointerId !== ptr.id) return
    const t = now()
    const dt = Math.max(t - ptr.t, 1 / 240)
    const dx = e.clientX - ptr.x
    const dy = e.clientY - ptr.y
    ptr.far = Math.max(ptr.far, Math.hypot(e.clientX - ptr.x0, e.clientY - ptr.y0))
    // the glaze is wet: a finger drags it. At the stir it turns the swirls instead,
    // and the tiles themselves stay square
    if (STEPS[cur].id !== 'stir') wall.push(e.clientX, e.clientY, dx / dt, dy / dt)
    else if (Math.hypot(e.clientX - cam.x, e.clientY - cam.y) > cam.tile * 0.15) {
      let turn = Math.atan2(e.clientY - cam.y, e.clientX - cam.x) - Math.atan2(ptr.y - cam.y, ptr.x - cam.x)
      if (turn > Math.PI) turn -= TAU
      if (turn < -Math.PI) turn += TAU
      stir.wound += turn
      stir.turned += Math.abs(turn)
      stir.speed += (turn / dt - stir.speed) * 0.3
    }
    Object.assign(ptr, { x: e.clientX, y: e.clientY, t })
  })
  const lift = (e) => {
    if (!ptr || e.pointerId !== ptr.id) return
    const { far, x0, y0 } = ptr
    ptr = null
    if (e.type !== 'pointerup' || far > 12) return
    if (cur === 0) { if (onTile(x0, y0)) go(FIRST, cam.x, cam.y) }
    else if (x0 < wall.size.w * 0.22) back(x0, y0)
    else next(x0, y0)
  }
  stage.addEventListener('pointerup', lift)
  stage.addEventListener('pointercancel', lift)

  // the two buttons are for keyboards and screen readers; taps are read from the stage itself
  $('next').addEventListener('click', (e) => { if (e.detail === 0) next() })
  $('back').addEventListener('click', (e) => { if (e.detail === 0) back() })
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('.card') || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowRight' || (e.key === ' ' && e.target === document.body)) { e.preventDefault(); next() }
    else if (e.key === 'ArrowLeft') back()
  })

  // ---- every frame
  let last = now()
  let slow = { n: 0, sum: 0 }
  function tick() {
    const t = now()
    const dt = Math.min(0.05, t - last)
    last = t
    const step = STEPS[cur]
    const since = t - entered

    // window light follows the pointer a little, and drifts when left alone
    const drift = calm ? 0 : Math.sin(t * 0.13) * 0.02
    s.light[0] += (look.x * 0.09 + drift - s.light[0]) * Math.min(1, dt * 3)
    s.light[1] += (look.y * 0.06 - s.light[1]) * Math.min(1, dt * 3)
    s.press[2] += ((ptr ? 1 : 0) - s.press[2]) * Math.min(1, dt * 14)

    // a pour fills its petals as the liquid runs
    if (step.pours != null) {
      const p = calm ? 1 : pourProgress(since)
      const mine = PETAL_OF.flatMap((ingredient, petal) => (ingredient === step.pours ? [petal] : []))
      const span = 1 + 0.4 * (mine.length - 1)
      mine.forEach((petal, j) => { s.fillB[petal] = smooth(clamp(p, 0, 1) * span - 0.4 * j) })
    }

    if (step.bar) poseBar(s.bar, step, since, {
      from: barWas,
      edge: wall.size.w / 2 / cam.tile / ZOOM,
      stir: { wind: s.wind, mixed: s.stir, speed: stir.speed },
      calm,
    })
    // the glasses meet: the wet glaze round them feels it
    if (step.id === 'toast' && !calm && !clinked && since >= CLINK) {
      clinked = true
      wall.ring(cam.x, cam.y + (SHELF + (s.bar.clink[1] - SHELF) * ZOOM) * cam.tile, 150, 0.06, 0.05)
    }
    // the rosette is always turning, slowly
    if (!calm) s.spin = t * 0.045 - wheel

    // two drops of saline, one after the other
    if (step.id === 'saline') {
      for (let k = 0; k < 2; k++) {
        const landed = since - (calm ? 0 : 0.9 + 0.75 * k)
        s.drops[k] = landed >= 0 ? landed : -1
        if (landed >= 0 && drops === k) { drops++; wall.ring(cam.x, cam.y, 240) }
      }
    }

    if (step.id === 'stir') {
      // a tap stirs it for you; let go of it and it runs on a little by itself
      if (stir.auto) stir.speed += (5.2 - stir.speed) * Math.min(1, dt * 3)
      else stir.speed *= Math.exp(-(ptr ? 6 : 1.7) * dt)
      if (stir.auto || !ptr) {
        stir.wound += stir.speed * dt
        stir.turned += Math.abs(stir.speed) * dt
      }
      if (stir.auto && stir.turned >= STIRRED) {
        stir.auto = false
        const my = token
        setTimeout(() => { if (my === token) go(cur + 1) }, 1300)
      }
      wheel += stir.wound - s.wind
      s.wind = stir.wound
      s.stir = clamp(stir.turned / STIRRED, 0, 1)
    }

    // the kiln: up to white heat, change the wall while nobody can see, cool down
    if (kiln) {
      kiln.t += dt
      s.kiln = kiln.t < 0.45 ? smooth(kiln.t / 0.45) : 1 - smooth((kiln.t - 0.65) / 1.3)
      if (!kiln.fired && kiln.t >= 0.45) { kiln.fired = true; show(cur, cam.x, cam.y, true) }
      if (kiln.t > 2) kiln = null
    } else if (s.kiln > 0) {
      s.kiln = Math.max(0, s.kiln - dt * 2.5)
    }

    wall.frame(dt, t)

    // a phone that cannot keep up draws fewer pixels rather than dropping frames
    slow.n++
    slow.sum += dt
    if (slow.n === 90) {
      if (slow.sum / slow.n > 1 / 42 && wall.quality > 0.4 && since > 2) wall.setQuality(wall.quality - 0.2)
      slow = { n: 0, sum: 0 }
    }
    requestAnimationFrame(tick)
  }

  // ---- start
  for (let i = FIRST; i < LAST; i++) bars.append(document.createElement('li'))
  layout()
  setupCard({ standalone, onAgain: () => go(FIRST) })
  go(standalone ? LAST : 0, cam.x, cam.y, { instant: true })
  requestAnimationFrame(tick)

  // the lettering needs its typefaces; the wall can be looked at meanwhile
  Promise.race([document.fonts.ready, wait(3)]).then(() => {
    fonts = true
    wall.setMural(muralFor(cur))
  })
  let resizing = 0
  addEventListener('resize', () => {
    cancelAnimationFrame(resizing)
    resizing = requestAnimationFrame(() => {
      layout()
      murals.clear()
      wall.setMural(muralFor(cur))
    })
  })
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {})
  // for looking at one step while working on it: ?step=gin
  if (url.searchParams.has('step')) go(STEPS.findIndex((st) => st.id === url.searchParams.get('step')), cam.x, cam.y, { instant: true })
}
