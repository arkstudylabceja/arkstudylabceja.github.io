// ARK STUDY LAB 앱(홈 화면에 추가) 서비스 워커
// - 같은 사이트의 화면·스타일·스크립트만 다룬다. Supabase(로그인·기록) 요청은 절대 저장하지 않는다.
// - 화면은 항상 인터넷에서 새로 받고(network-first), 끊겼을 때만 마지막으로 받은 화면을 보여 준다.
const CACHE = 'ark-app-v1';
const SHELL = ['app-style.css', 'supabase-client.js', 'study-feedback.js', 'study-log-form.js', 'pwa.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'offline.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // 다른 사이트(Supabase, CDN)는 그대로
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('offline.html');
      throw err;
    }
  })());
});
