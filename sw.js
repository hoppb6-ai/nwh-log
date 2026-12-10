// Offline support. Network first (so updates arrive as soon as you're online), cached copy when offline.
const CACHE = 'nwh4-v43';
const FILES = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'css/app.css',
  'js/app.js', 'js/ui.js', 'js/util.js', 'js/store.js', 'js/pin.js', 'js/theme.js', 'js/fields.js', 'js/meters.js',
  'js/today.js', 'js/history.js', 'js/boiler.js', 'js/procs.js', 'js/exports.js', 'js/settings.js', 'js/chem.js', 'js/cards.js', 'js/reference.js', 'js/species.js', 'js/silo.js', 'js/woodfeed.js', 'js/week.js', 'js/scrubber.js', 'js/ci.js', 'js/plant.js', 'js/chemmap.js', 'js/b1manual.js', 'js/speak.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('nwh4-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch(r, { cache: 'no-cache', signal: ctl.signal }); clearTimeout(t);
      if (res.ok) cache.put(r.mode === 'navigate' ? 'index.html' : r, res.clone());
      return res;
    } catch (err) {
      return (await cache.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: true })) || (await cache.match('index.html')) || Response.error();
    }
  })());
});
