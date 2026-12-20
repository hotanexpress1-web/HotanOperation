// ───── Service Worker: اللوحة بتتحفظ على الجهاز ─────
// - الأرقام والبيانات (/api) مبتتحفظش خالص: دايمًا جديدة من السيرفر.
// - الصفحة نفسها: من السيرفر الأول (علشان أي تحديث يظهر على طول)، ولو النت قاطع أو بطيء أوي بتفتح من النسخة المحفوظة.
// - ملفات JS / CSS اللي عليها ?v= والصور (المنتجات، الكريتفات، بنك المنتجات): من الجهاز علطول، ومبتتحملش تاني.
// - الفيديوهات مش بتتحفظ هنا (المتصفح بيحفظها لوحده 7 أيام).
const V = '__VERSION__';
const STATIC = 'hx-static-' + V;
const MEDIA = 'hx-media-1';
const MEDIA_MAX = 800;          // أقصى عدد صور محفوظة — الأقدم بيتمسح
const PAGE_TIMEOUT = 4000;      // لو السيرفر مردش على الصفحة في 4 ثواني ← النسخة المحفوظة

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('hx-static-') && k !== STATIC) await caches.delete(k);
  await self.clients.claim();
})()));

const IMG = /\.(jpe?g|png|webp|gif|avif)$/i;
const ICON = /\/(favicon\.(svg|ico)|favicon-32\.png|apple-touch-icon\.png|icon-192\.png)$/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p.includes('/api/') || p.endsWith('/sw.js')) return;
  if (req.mode === 'navigate') return e.respondWith(pageFirst(req));
  if (url.searchParams.has('v') && /\.(js|css)$/.test(p)) return e.respondWith(cacheFirst(req, STATIC));
  if (p.includes('/media/') && IMG.test(p)) return e.respondWith(cacheFirst(req, MEDIA, true));
  if (ICON.test(p)) return e.respondWith(cacheFirst(req, STATIC));
});

async function cacheFirst(req, name, trim) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    await c.put(req, res.clone()).catch(() => {});
    if (trim && Math.random() < 0.05) trimCache(c);
  }
  return res;
}

async function pageFirst(req) {
  const c = await caches.open(STATIC);
  const net = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') c.put(req, res.clone()).catch(() => {});
    return res;
  });
  try {
    return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), PAGE_TIMEOUT))]);
  } catch {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return net; // مفيش نسخة محفوظة — نستنى السيرفر
  }
}

async function trimCache(c) {
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MEDIA_MAX; i++) await c.delete(keys[i]);
}
