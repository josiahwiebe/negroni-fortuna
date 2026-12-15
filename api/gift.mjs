// A person's own page. Everything that is not a file lands here: /k3x9… is looked
// up in Vercel Global Config, and the page goes out with that person's name and note written into
// it. A code nobody has goes to the front page, which is for anyone.
import { readFile } from 'node:fs/promises'

const CODE = /^[a-z0-9-]{6,40}$/
const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8')

/**
 * One gift from the store, or null. Edited in the Vercel dashboard: the Global Config
 * `negroni-fortuna` holds `{ "gifts": { "<code>": { "name": "…", "note": ["paragraph", …] } } }`.
 * A code is 6 to 40 small letters, digits or dashes. Edits show without a deploy.
 */
async function fromStore(code) {
  const store = new URL(process.env.GLOBAL_CONFIG)
  const res = await fetch(`${store.origin}${store.pathname}/item/gifts?version=1`, {
    headers: { authorization: `Bearer ${store.searchParams.get('token')}` },
    signal: AbortSignal.timeout(4000),
  })
  if (!res.ok) throw new Error(`store answered ${res.status}`)
  const gifts = await res.json()
  return Object.hasOwn(gifts, code) ? gifts[code] : null
}

/** Answer /<code> and /<code>.webmanifest. `find` turns a code into `{ name, note }` or null. */
export async function respond(request, find) {
  const url = new URL(request.url)
  const [code, ext] = (url.searchParams.get('path') ?? url.pathname.slice(1)).toLowerCase().split('.')
  const home = new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store' } })
  if (!CODE.test(code)) return home

  if (ext === 'webmanifest') {
    // the same app, except that its icon opens this person's page
    const start = `/${code}?home=1`
    const manifest = { ...JSON.parse(await read('site.webmanifest')), id: start, start_url: start }
    return Response.json(manifest, { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'private, no-cache' } })
  }

  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-cache', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' }
  let gift
  try {
    gift = await find(code)
  } catch (err) {
    // the store is down: still a drink, just without the name on it
    console.error('gift lookup failed:', err.message)
    return new Response(await read('index.html'), { status: 503, headers })
  }
  if (!gift) return home
  const data = JSON.stringify({ code, ...gift }).replaceAll('<', '\\u003c')
  const html = (await read('index.html')).replace('</head>', () => `  <script type="application/json" id="gift">${data}</script>\n</head>`)
  return new Response(html, { headers })
}

export const GET = (request) => respond(request, fromStore)
