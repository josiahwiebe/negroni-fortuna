// The recipe card: amounts for any number of drinks, in ounces or millilitres.

const LINES = [
  { oz: 1, name: 'Gunpowder Irish gin', detail: 'bright citrus, warm spice, green tea' },
  { oz: 0.75, name: 'Campari', detail: 'You already have it in your cupboard' },
  { oz: 0.75, name: 'Bristol Cream', detail: 'Harveys solera sherry' },
  { oz: 0.25, name: 'St-Germain', detail: 'elderflower liqueur' },
  { drops: 2, name: 'Saline', detail: 'or a pinch of sea salt per drink' },
  { sprigs: 1, name: 'Rosemary', detail: 'to garnish' },
]
const COUNTS = [1, 2, 3, 4, 6, 8, 12]
const ML_PER_OZ = 30 // a bar ounce
const FRACTION = { 0.25: '¼', 0.5: '½', 0.75: '¾' }

/** 2.25 -> "2¼ oz" */
function ounces(oz) {
  const whole = Math.floor(oz + 1e-9)
  const part = FRACTION[Math.round((oz - whole) * 100) / 100] ?? ''
  return `${whole || !part ? whole : ''}${part} oz`
}
const millilitres = (oz) => `${Math.round(oz * ML_PER_OZ * 2) / 2} ml`

const stored = (key, fallback) => {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
const store = (key, value) => {
  try { localStorage.setItem(key, value) } catch { /* private mode: it just is not remembered */ }
}

/**
 * Wire up the card. `standalone` is true when the page was opened from the
 * home screen, where there is nothing left to install. `onAgain` replays the story.
 */
export function setupCard({ standalone, onAgain }) {
  const $ = (id) => document.getElementById(id)
  let count = Number(stored('fortuna.count', 1))
  if (!COUNTS.includes(count)) count = 1
  let unit = stored('fortuna.unit', 'oz') === 'ml' ? 'ml' : 'oz'

  const draw = () => {
    $('count').textContent = `${count} ${count === 1 ? 'drink' : 'drinks'}`
    $('fewer').disabled = count === COUNTS[0]
    $('more').disabled = count === COUNTS.at(-1)
    for (const b of document.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', String(b.dataset.unit === unit))
    $('lines').replaceChildren(...LINES.map((line) => {
      const tr = document.createElement('tr')
      const qty = document.createElement('td')
      qty.className = 'qty'
      qty.textContent = line.sprigs ? `${count} ${count === 1 ? 'sprig' : 'sprigs'}` : line.drops ? `${line.drops * count} drops` : unit === 'ml' ? millilitres(line.oz * count) : ounces(line.oz * count)
      const what = document.createElement('td')
      what.textContent = line.name
      if (line.detail) what.append(Object.assign(document.createElement('small'), { textContent: line.detail }))
      tr.append(qty, what)
      return tr
    }))
  }
  const step = (by) => {
    count = COUNTS[Math.max(0, Math.min(COUNTS.length - 1, COUNTS.indexOf(count) + by))]
    store('fortuna.count', count)
    draw()
  }
  $('fewer').addEventListener('click', () => step(-1))
  $('more').addEventListener('click', () => step(1))
  for (const b of document.querySelectorAll('[data-unit]')) {
    b.addEventListener('click', () => { unit = b.dataset.unit; store('fortuna.unit', unit); draw() })
  }
  if (onAgain) $('again').addEventListener('click', onAgain)
  else $('again').hidden = true
  draw()

  // How to keep it. Chrome and Android offer a real install; iOS has to be told where the button is.
  if (standalone) return
  const hint = $('install')
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  hint.textContent = ios
    ? 'To keep it: tap Share, then Add to Home Screen. It opens straight to this card.'
    : 'To keep it: add this page to your home screen. It opens straight to this card.'
  hint.hidden = false
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    hint.hidden = true
    const button = $('install-button')
    button.hidden = false
    button.addEventListener('click', async () => {
      e.prompt()
      await e.userChoice
      button.hidden = true
    }, { once: true })
  })
}
