/* 🐔 Chicken Center POS — సర్వీస్ వర్కర్ (scope: …/chicken/)
   • యాప్ ఫైళ్లు ఫోన్‌లోనే కాష్ — ఇంటర్నెట్ లేకపోయినా వెంటనే ఓపెన్; బిల్లులు/స్టాక్ IndexedDB లో (ఈ కాష్‌తో సంబంధం లేదు)
   • కొత్త వెర్షన్ నేపథ్యంలో చెక్ → యాప్ "అప్‌డేట్" బటన్ చూపిస్తుంది (బిల్ మధ్యలో ఆటో రీలోడ్ లేదు)
   • 🍺 Permit Room సర్వీస్ వర్కర్ (scope …/) తో కలవదు. పాత PR వర్కర్ పొరపాటున PR పేజీని ఇక్కడ చూపిస్తే → సరిచేస్తుంది (self-heal) */
const VER = 'cc-1.0.0';
const CORE = ['./', 'index.html', 'menu.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'photos.jpg'];
const SCOPE = new URL(self.registration.scope).pathname;               // ఉదా: /chicken/  లేదా  /repo/chicken/
self.addEventListener('install', e => {
  e.waitUntil((async () => { const c = await caches.open(VER); await Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))); })());
});
const HEAL = new Map();
async function heal() {                                                // "నువ్వు చికెన్ యాప్‌వేనా?" — జవాబు రాని పేజీ = తప్పు యాప్ → సరైన పేజీకి
  const cs = (await self.clients.matchAll({ type: 'window' })).filter(c => { const p = new URL(c.url).pathname; return p.startsWith(SCOPE) && !/menu\.html$/.test(p); });
  if (!cs.length) return;
  cs.forEach(c => { HEAL.set(c.id, 1); try { c.postMessage({ t: 'who' }); } catch (x) {} });
  await new Promise(r => setTimeout(r, 4500));
  for (const c of await self.clients.matchAll({ type: 'window' })) if (HEAL.has(c.id)) { HEAL.delete(c.id); try { await c.navigate(c.url); } catch (x) {} }
}
self.addEventListener('activate', e => {
  const p = (async () => {
    for (const k of await caches.keys()) if (k !== VER && k.startsWith('cc-')) await caches.delete(k);
    await self.clients.claim();
  })();
  e.waitUntil(p);
  p.then(heal).catch(() => {});
});
async function refresh() {                                             // నెట్ నుంచి index.html — మారితే కాష్ అప్‌డేట్ + యాప్‌కు సందేశం
  const c = await caches.open(VER);
  try {
    const res = await fetch('index.html', { cache: 'no-cache' }); if (!res.ok) return;
    const txt = await res.clone().text(), old = await c.match('index.html'), oldTxt = old ? await old.text() : '';
    if (txt !== oldTxt) { await c.put('index.html', res); if (oldTxt) (await self.clients.matchAll({ type: 'window' })).forEach(cl => cl.postMessage({ t: 'html-updated' })); }
  } catch (e) {}
}
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.t === 'me' && e.source) HEAL.delete(e.source.id);
  else if (d.t === 'skip') self.skipWaiting();
  else if (d.t === 'check') e.waitUntil(refresh());
});
async function netFirst(r, key) {
  const c = await caches.open(VER);
  try { const res = await fetch(r.url, { cache: 'no-cache', credentials: 'same-origin' }); if (res.ok) await c.put(key, res.clone()); return res; }
  catch (x) { return (await c.match(key)) || Response.error(); }
}
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return;      // Firebase / Google / Pay Worker — నేరుగా నెట్
  if (/\/(platform|apps)\.json$/.test(u.pathname) || /\/menu\.html$/.test(u.pathname)) { e.respondWith(netFirst(r, u.pathname)); return; }
  if (!u.pathname.startsWith(SCOPE)) return;                                         // Permit Room / హబ్ ఫైళ్లు — మనవి కావు
  if (r.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(VER), hit = await c.match('index.html');
      if (hit) { e.waitUntil(refresh()); return hit; }
      try { const res = await fetch(r); if (res.ok && /\/(index\.html)?$/.test(u.pathname)) c.put('index.html', res.clone()); return res; } catch (x) { return Response.error(); }
    })());
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(VER), hit = await c.match(r, { ignoreSearch: true });
    if (hit) return hit;
    try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; } catch (x) { return Response.error(); }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const cs = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) { const p = new URL(c.url).pathname; if (!p.startsWith(SCOPE) || /menu\.html$/.test(p)) continue; try { c.postMessage({ t: 'go', v: 'ord' }); return await c.focus(); } catch (x) { return; } }
    return clients.openWindow(new URL('./#ord', self.registration.scope).href);
  })());
});
