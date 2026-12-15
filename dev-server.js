// Dev only: serves this folder with caching off. People's own pages come from the
// same code as in production; the store is read with your own Vercel login.
import { respond } from './api/gift.mjs'

const root = import.meta.dir
const port = Number(process.env.PORT ?? 4747)

Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname)
    if (path === '/') path = '/index.html'
    if (path.includes('..')) return new Response('no', { status: 400 })
    // no offline cache while developing: a worker that removes itself
    if (path === '/sw.js') return new Response('self.addEventListener("install", () => self.skipWaiting()); self.addEventListener("activate", () => self.registration.unregister())', { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } })
    const file = Bun.file(root + path)
    if (!(await file.exists())) {
      if (path.indexOf('/', 1) > 0 || /\.(?!webmanifest$)/.test(path)) return new Response('not found', { status: 404 })
      return respond(req, async (code) => (await Bun.$`vercel global-config items negroni-fortuna --key gifts --json --scope countback`.quiet().json()).value[code] ?? null)
    }
    return new Response(file, { headers: { 'cache-control': 'no-store' } })
  },
})
console.log(`negroni → http://127.0.0.1:${port}`)
