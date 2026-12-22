/* Permit Room — సర్వీస్ వర్కర్: యాప్ పూర్తిగా ఆఫ్‌లైన్‌లో తెరుచుకుంటుంది.
   • యాప్ ఫైల్స్ ఫోన్‌లోనే కాష్ — ఇంటర్నెట్ లేకపోయినా వెంటనే ఓపెన్
   • ఇంటర్నెట్ ఉన్నప్పుడు నేపథ్యంలో కొత్త వెర్షన్ చెక్ — యాప్ "అప్‌డేట్" బటన్ చూపిస్తుంది (బిల్ మధ్యలో ఆటో రీలోడ్ అవ్వదు)
   • మీ డేటా (బిల్లులు, స్టాక్) IndexedDB లో ఉంటుంది — ఈ కాష్ తో సంబంధం లేదు */
const VER = 'pr-6.2.0';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
const EXT = 'ext-cdn-v1';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VER);
    await Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VER && k !== EXT && k.startsWith('pr-')) await caches.delete(k);
    await self.clients.claim();
  })());
});
async function shell() {
  const c = await caches.open(VER);
  return (await c.match('index.html')) || (await c.match('./'));
}
// నెట్ నుంచి index.html తెచ్చి కాష్‌తో పోల్చుతుంది; మారితే కాష్ అప్‌డేట్ చేసి యాప్‌కు చెబుతుంది
async function refresh(notify) {
  const c = await caches.open(VER);
  try {
    const res = await fetch('index.html', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const txt = await res.clone().text();
    const old = await c.match('index.html');
    const oldTxt = old ? await old.text() : '';
    if (txt !== oldTxt) {
      await c.put('index.html', res);
      if (oldTxt) (await self.clients.matchAll({ type: 'window' })).forEach(cl => cl.postMessage({ t: 'html-updated' }));
      return 'updated';
    }
    if (notify) notify.postMessage({ t: 'html-same' });
    return 'same';
  } catch (e) {
    if (notify) notify.postMessage({ t: 'html-fail' });
    return 'fail';
  }
}
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.t === 'skip') self.skipWaiting();
  else if (d.t === 'check') e.waitUntil(refresh(e.source));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // v5.0: కస్టమర్ మెనూ పేజీ (menu.html) & platform.json — ఎప్పుడూ నెట్ నుంచి ముందు (POS యాప్ షెల్ ఎప్పుడూ ఇవ్వదు); నెట్ లేకపోతే చివరి కాపీ
  if (u.origin === location.origin && /\/(menu\.html|platform\.json)$/.test(u.pathname)) {
    const key = u.pathname.endsWith('platform.json') ? 'platform.json' : 'menu.html';
    // navigate Request + init ఇస్తే TypeError — అందుకే r.url తో
    e.respondWith((async () => {
      const c = await caches.open(VER);
      try { const res = await fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }); if (res.ok) await c.put(key, res.clone()); return res; }
      catch (x) { return (await c.match(key)) || Response.error(); }
    })());
    return;
  }
  // v6.0: /api/… (మేనిఫెస్ట్ / ఐకాన్లు) — కాష్ చేయం (?icon=192 / ?icon=512 / ?n= అన్నీ ఒకటిగా కలిసిపోకుండా)
  if (u.origin === location.origin && u.pathname.startsWith('/api/')) return;
  if (r.mode === 'navigate' && u.origin === location.origin) {
    e.respondWith((async () => {
      const cached = await shell();
      if (cached) { e.waitUntil(refresh()); return cached; }
      try {
        const res = await fetch(r);
        if (res.ok && /\/(index\.html)?$/.test(u.pathname)) (await caches.open(VER)).put('index.html', res.clone());
        return res;
      } catch (x) { return (await shell()) || Response.error(); }
    })());
    return;
  }
  if (u.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(VER), hit = await c.match(r, { ignoreSearch: true });
      if (hit) return hit;
      try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; } catch (x) { return Response.error(); }
    })());
    return;
  }
  // OCR వంటి ఐచ్ఛిక లైబ్రరీలు: ఒక్కసారి దిగితే తర్వాత ఆఫ్‌లైన్‌లోనూ
  if (/(^|\.)(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com|tessdata\.projectnaptha\.com)$/.test(u.hostname)) {
    e.respondWith((async () => {
      const c = await caches.open(EXT), hit = await c.match(r);
      if (hit) return hit;
      try { const res = await fetch(r); if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res; } catch (x) { return hit || Response.error(); }
    })());
  }
});
// v5.9 🛒 రోజువారీ సప్లయర్ ఆర్డర్ నోటిఫికేషన్ నొక్కితే → యాప్ ముందుకు + ఆ ఆర్డర్ తెరుచుకుంటుంది
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const so = (e.notification.data && e.notification.data.so) || '';
  e.waitUntil((async () => {
    const cs = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) {
      if (!c.url.startsWith(self.registration.scope) || /menu\.html/.test(c.url)) continue;      // కస్టమర్ మెనూ పేజీ కాదు, POS యాప్
      try { if (so) c.postMessage({ t: 'so', id: so }); } catch (x) {}
      try { return await c.focus(); } catch (x) { return; }
    }
    return clients.openWindow(new URL('./' + (so ? '#so=' + encodeURIComponent(so) : ''), self.registration.scope).href);
  })());
});
