// Dev only: serves this folder with caching off, and answers each person's page
// with index.html the way vercel.json does in production.
const root = import.meta.dir
const port = Number(process.env.PORT ?? 4747)

Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname)
    if (path === '/' || /^\/[a-z]+$/.test(path)) path = '/index.html'
    if (path.includes('..')) return new Response('no', { status: 400 })
    const file = Bun.file(root + path)
    if (!(await file.exists())) return new Response('not found', { status: 404 })
    return new Response(file, { headers: { 'cache-control': 'no-store' } })
  },
})
console.log(`negroni → http://127.0.0.1:${port}`)
