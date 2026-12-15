// Lettering for the wall. The words live in the page as ordinary text; this reads
// where the browser laid each letter out and paints the same letters into a
// canvas, which the wall then fires onto its tiles as glaze.
//
// The canvas uses its colour channels as stencils rather than colours:
// red is the first ink, green the second, blue marks a plaque of plain tiles.

/** Draw every letter of an element exactly where the page put it. */
function letters(ctx, el, stencil) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  ctx.fillStyle = stencil
  ctx.textBaseline = 'alphabetic'
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const cs = getComputedStyle(node.parentElement)
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const m = ctx.measureText('Hg')
    const rise = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)
    const text = node.data
    for (let i = 0; i < text.length; i++) {
      if (text[i].trim() === '') continue
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const r = range.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      ctx.fillText(text[i], r.left, r.top + r.height * rise)
    }
  }
}

/** The painted border of a plaque: a heavy line with notched corners, a fine one inside it, a pearl in each notch. */
function frame(ctx, r, tile) {
  const edge = tile * 0.085
  const notch = tile * 0.1
  const x = r.left + edge
  const y = r.top + edge
  const w = r.width - edge * 2
  const h = r.height - edge * 2
  ctx.strokeStyle = '#f00'
  ctx.fillStyle = '#f00'
  ctx.lineJoin = 'miter'
  ctx.lineWidth = tile * 0.026
  ctx.beginPath()
  ctx.moveTo(x + notch, y)
  ctx.lineTo(x + w - notch, y)
  ctx.lineTo(x + w - notch, y + notch)
  ctx.lineTo(x + w, y + notch)
  ctx.lineTo(x + w, y + h - notch)
  ctx.lineTo(x + w - notch, y + h - notch)
  ctx.lineTo(x + w - notch, y + h)
  ctx.lineTo(x + notch, y + h)
  ctx.lineTo(x + notch, y + h - notch)
  ctx.lineTo(x, y + h - notch)
  ctx.lineTo(x, y + notch)
  ctx.lineTo(x + notch, y + notch)
  ctx.closePath()
  ctx.stroke()
  const inner = tile * 0.05
  ctx.lineWidth = tile * 0.008
  ctx.strokeRect(x + notch + inner, y + inner, w - (notch + inner) * 2, h - inner * 2)
  ctx.strokeRect(x + inner, y + notch + inner, w - inner * 2, h - (notch + inner) * 2)
  for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    ctx.beginPath()
    ctx.arc(px + Math.sign(x + w / 2 - px) * notch * 0.42, py + Math.sign(y + h / 2 - py) * notch * 0.42, tile * 0.021, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * Paint everything inside `root` that is marked for the wall: `[data-plaque]`
 * boxes become plain tiles with a frame, `[data-ink="1"]` and `[data-ink="2"]`
 * text becomes lettering in the look's two inks.
 *
 * `cam` is the wall's camera the page was laid out for ({ x, y, tile } in CSS px),
 * `scale` how many canvas px to paint per CSS px, `scrolled` how far the content
 * has been scrolled when it is measured. Returns null when there is nothing to paint.
 */
export function paintMural(root, cam, scale, maxSize = 4096, scrolled = 0) {
  const plaques = [...root.querySelectorAll('[data-plaque]')].map((el) => el.getBoundingClientRect())
  const inks = [...root.querySelectorAll('[data-ink]')]
  const boxes = [...plaques, ...inks.map((el) => el.getBoundingClientRect())].filter((r) => r.width > 0 && r.height > 0)
  if (!boxes.length) return null

  const pad = 6
  let x0 = Math.min(...boxes.map((r) => r.left)) - pad
  let y0 = Math.min(...boxes.map((r) => r.top)) - pad
  const x1 = Math.max(...boxes.map((r) => r.right)) + pad
  const y1 = Math.max(...boxes.map((r) => r.bottom)) + pad
  scale = Math.min(scale, maxSize / (x1 - x0), maxSize / (y1 - y0))
  // start on a whole canvas pixel so the lettering is sampled without blur
  x0 = Math.floor(x0 * scale) / scale
  y0 = Math.floor(y0 * scale) / scale

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil((x1 - x0) * scale)
  canvas.height = Math.ceil((y1 - y0) * scale)
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale)
  // adding, not covering: each stencil keeps to its own channel
  ctx.globalCompositeOperation = 'lighter'
  for (const r of plaques) {
    ctx.fillStyle = '#00f'
    ctx.fillRect(r.left, r.top, r.width, r.height)
    frame(ctx, r, cam.tile)
  }
  for (const el of inks) letters(ctx, el, el.dataset.ink === '2' ? '#0f0' : '#f00')

  return {
    canvas,
    // where the wall's origin and one tile fall, in this canvas's own pixels
    ox: (cam.x - x0) * scale,
    oy: (cam.y - scrolled - y0) * scale,
    tile: cam.tile * scale,
  }
}
