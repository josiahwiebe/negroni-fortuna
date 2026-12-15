// Keeps the page working from the home screen with no signal. The page itself
// is fetched fresh when there is a connection and from the cache when there is
// not; fonts and icons never change, so those come from the cache first.
const CACHE = 'fortuna-1'
const SHELL = ['/', '/site.css', '/js/story.js', '/js/wall.js', '/js/shaders.js', '/js/looks.js', '/js/mural.js', '/js/bar.js', '/js/people.js', '/js/recipe.js', '/fonts/girassol.woff2', '/fonts/ibarra-roman.woff2', '/fonts/ibarra-italic.woff2', '/icons/icon-192.png']

// the page that started the worker was loaded before there was a cache to put it in
const keepOpenPages = async () => {
  const open = await self.clients.matchAll({ type: 'window' })
  const cache = await caches.open(CACHE)
  await Promise.allSettled(open.map((c) => cache.add(new URL(c.url).pathname)))
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()).then(keepOpenPages))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const keep = (res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
    return res
  }
  const fixed = /^\/(fonts|icons)\//.test(url.pathname)
  const saved = (instead) => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? instead)
  e.respondWith(
    fixed
      ? caches.match(e.request).then((hit) => hit ?? fetch(e.request).then(keep))
      : fetch(e.request).then((res) => (res.status >= 500 ? saved(res) : keep(res)), () => saved(Response.error())),
  )
})
