// Permit Room POS — షాప్ పేరుతో యాప్ మేనిఫెస్ట్ (Vercel ఫంక్షన్: /api/manifest?n=షాప్ పేరు)
// హోమ్ స్క్రీన్‌లో యాప్ ఐకాన్ కింద మీ షాప్ పేరు వస్తుంది. ఈ ఫైల్‌ను GitHub లో api/manifest.js గా పెట్టండి.
const BASE = {"name": "Permit Room POS", "short_name": "Permit Room", "description": "2046 Edition · Offline billing · table-side UPI QR · Bluetooth thermal print · parcel tokens · desktop split-screen", "id": "./", "start_url": "./", "scope": "./", "display": "standalone", "display_override": ["standalone", "minimal-ui"], "orientation": "any", "background_color": "#030712", "theme_color": "#030712", "lang": "te", "dir": "auto", "categories": ["business", "finance", "productivity"], "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"}, {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"}, {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}], "shortcuts": [{"name": "టోకెన్ బోర్డ్ / Token board", "short_name": "Board", "url": "./#board", "icons": [{"src": "icon-192.png", "sizes": "192x192"}]}]};
module.exports = (req, res) => {
  let n = '';
  try { n = String((req.query && req.query.n) || new URL(req.url, 'http://x').searchParams.get('n') || ''); } catch (e) {}
  n = n.replace(/[\u0000-\u001f<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const m = Object.assign({}, BASE, { id: '/', start_url: '/', scope: '/' });
  m.icons = (BASE.icons || []).map(i => Object.assign({}, i, { src: '/' + String(i.src).replace(/^\.?\//, '') }));
  if (n) { m.name = n; m.short_name = n; }
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify(m));
};
