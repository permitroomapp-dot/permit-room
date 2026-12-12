// =====================================================================================
//  Permit Room — Pay Worker v1.0  (Cloudflare Workers, free plan సరిపోతుంది)
//  ఎందుకు సర్వర్? PhonePe "Salt Key" / PG "Client Secret" బ్రౌజర్‌లో ఉంచకూడదు. ఈ చిన్న Worker మాత్రమే వాటిని పట్టుకుంటుంది.
//
//  1) షాప్ బిల్ → PhonePe Dynamic QR (In-store / offline integration, బార్లకు అనుమతి ఉన్న ఆఫ్‌లైన్ మర్చంట్ పద్ధతి)
//       POST /v1/dq/creds   (ఓనర్)  షాప్ PhonePe Merchant ID / Salt Key … ఎన్‌క్రిప్ట్ చేసి KV లో
//       GET  /v1/dq/info    (ఓనర్/క్యాషియర్)  కనెక్ట్ అయిందా
//       POST /v1/dq/create  (ఓనర్/క్యాషియర్)  మొత్తంతో సంతకం చేసిన UPI QR (qrString = upi://pay?…) — ఏ UPI యాప్ అయినా
//       GET  /v1/dq/status  (ఓనర్/క్యాషియర్)  PAYMENT_SUCCESS వచ్చిందా (మొత్తం కూడా సరిపోల్చి)
//  2) యాప్ డెవలపర్ ఆదాయం: స్టాఫ్ స్లాట్ ₹49 → PhonePe PG Standard Checkout (సాఫ్ట్‌వేర్ సర్వీస్ — Razorpay అవసరం లేదు)
//       POST /v1/slot/pay   (ఓనర్)  PhonePe హోస్ట్ చేసిన పేమెంట్ పేజీ లింక్ (బ్రౌజర్‌లో UPI / కార్డ్)
//       POST /v1/slot/check (ఓనర్)  చెల్లింపు పూర్తయితే స్లాట్‌కు +30 రోజులు (ఆటోమేటిక్, అడ్మిన్ అప్రూవల్ అవసరం లేదు)
//       POST /v1/pg/webhook (PhonePe)  బ్రౌజర్ మూసేసినా స్లాట్ యాక్టివ్ అవుతుంది
//
//  భద్రత: ప్రతి అభ్యర్థనకు Firebase లాగిన్ టోకెన్ — ఆ వ్యక్తి ఆ షాప్ ఓనర్ / క్యాషియరా అని Firebase రూల్స్‌తోనే చెక్
//  (ఓనర్ = pr/s/<ID>/staff చదవగలిగేవారు, క్యాషియర్ = pr/s/<ID>/in చదవగలిగేవారు). JWT క్రిప్టో అవసరం లేదు.
//
//  Secrets (wrangler secret put …): MASTER_KEY (32 bytes base64), FB_DB, FB_API_KEY,
//    ROBOT_EMAIL, ROBOT_PASS (admins/<uid>=true ఉన్న ప్రత్యేక Firebase యూజర్ — స్లాట్ రోజులు పెంచడానికి),
//    PG_CLIENT_ID, PG_CLIENT_SECRET, PG_CLIENT_VERSION, PG_WH_USER, PG_WH_PASS
//  Vars: PG_ENV ('PROD'|'UAT'), SLOT_FEE (49), SLOT_DAYS (30), ORIGINS (ఐచ్ఛికం), FB_SHARDS (ఐచ్ఛికం, JSON array)
//  KV binding: PRK
// =====================================================================================
const VER = '1.0.0';
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const b64 = s => { let o = ''; enc.encode(s).forEach(c => { o += String.fromCharCode(c); }); return btoa(o); };
const b64u = u8 => { let o = ''; new Uint8Array(u8).forEach(c => { o += String.fromCharCode(c); }); return btoa(o).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const SID_RE = /^[A-Z]{2,3}-[A-Z0-9]{4,10}$/;
const MEM = { auth: new Map(), cr: new Map(), rl: new Map(), sh: new Map(), pg: null, rb: null, k: null };
class HE extends Error { constructor(s, c) { super(c); this.s = s; this.c = c; } }
const E = (s, c) => new HE(s, c);
const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
function trim(m, max) { if (m.size > max) { const n = m.size - max; let i = 0; for (const k of m.keys()) { m.delete(k); if (++i >= n) break; } } }

// ---------------------------------------------------------------- HTTP / CORS
function cors(env, req) {
  const o = req.headers.get('origin') || '', allow = String(env.ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': !allow.length ? '*' : allow.includes(o) ? o : allow[0],
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Max-Age': '600', 'Vary': 'Origin'
  };
}
const J = (env, req, obj, st) => new Response(JSON.stringify(obj), { status: st || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors(env, req)) });
async function body(req) { try { const t = await req.text(); return t.length > 20000 ? {} : JSON.parse(t || '{}'); } catch (e) { return {}; } }
function limit(key, max, winMs) {                 // ఐసోలేట్‌కు సాధారణ రేట్ లిమిట్ (దుర్వినియోగం ఆపడానికి; Cloudflare WAF రూల్స్ కూడా పెట్టొచ్చు)
  const now = Date.now(), r = MEM.rl.get(key);
  if (!r || now - r[1] > winMs) { MEM.rl.set(key, [1, now]); trim(MEM.rl, 20000); return; }
  if (++r[0] > max) throw E(429, 'RATE_LIMIT');
}

// ---------------------------------------------------------------- Firebase REST (షార్డ్‌లు సపోర్ట్)
const fbu = (base, path, q) => { const u = new URL(String(base).replace(/\/+$/, '') + '/' + path + '.json'); Object.entries(q || {}).forEach(([k, v]) => u.searchParams.set(k, v)); return u.toString(); };
async function fb(base, path, method, data, q) {
  const r = await fetch(fbu(base, path, q), { method: method || 'GET', headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, j };
}
function shards(env) { try { const a = JSON.parse(env.FB_SHARDS || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
async function dbFor(env, sid) {
  const sh = shards(env); if (!sh.length) return env.FB_DB;
  const c = MEM.sh.get(sid); if (c && c[1] > Date.now()) return c[0];
  const r = await fb(env.FB_DB, 'pr/shops/' + sid + '/d'); const d = Math.floor(num(r.j));
  const base = d > 0 && sh[d - 1] ? sh[d - 1] : env.FB_DB; MEM.sh.set(sid, [base, Date.now() + 3600e3]); trim(MEM.sh, 50000);
  return base;
}
// ఓనర్ / క్యాషియర్ చెక్ — ఆ వ్యక్తి టోకెన్‌తో రూల్స్ అనుమతించే చిన్న shallow రీడ్
async function authz(env, req, sid, need) {
  if (!SID_RE.test(sid || '')) throw E(400, 'BAD_SID');
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || ''); if (!m) throw E(401, 'NO_TOKEN');
  const tok = m[1].trim(), key = need + '|' + sid + '|' + (await sha256(tok)).slice(0, 32), c = MEM.auth.get(key);
  if (c && c > Date.now()) return tok;
  const r = await fb(await dbFor(env, sid), 'pr/s/' + sid + '/' + (need === 'own' ? 'staff' : 'in'), 'GET', undefined, { shallow: 'true', auth: tok });
  if (!r.ok) throw E(403, 'FORBIDDEN');
  MEM.auth.set(key, Date.now() + 5 * 60e3); trim(MEM.auth, 20000);
  return tok;
}
// అడ్మిన్ "రోబో" (admins/<uid>=true) — స్లాట్ రోజులు పెంచడానికి మాత్రమే
async function robot(env) {
  if (MEM.rb && MEM.rb.exp > Date.now() + 60e3) return MEM.rb.tok;
  if (!env.ROBOT_EMAIL || !env.ROBOT_PASS || !env.FB_API_KEY) throw E(500, 'NO_ROBOT');
  const au = env.FB_AUTH_URL || 'https://identitytoolkit.googleapis.com/v1';
  const r = await fetch(au + '/accounts:signInWithPassword?key=' + encodeURIComponent(env.FB_API_KEY), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.ROBOT_EMAIL, password: env.ROBOT_PASS, returnSecureToken: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.idToken) throw E(500, 'ROBOT_LOGIN');
  MEM.rb = { tok: j.idToken, exp: Date.now() + num(j.expiresIn || 3600) * 1000 };
  return MEM.rb.tok;
}

// ---------------------------------------------------------------- షాప్ PhonePe ఆధారాలు (AES-GCM, MASTER_KEY తో)
async function mk(env) {
  if (MEM.k) return MEM.k;
  let raw; try { raw = Uint8Array.from(atob(String(env.MASTER_KEY || '')), c => c.charCodeAt(0)); } catch (e) { raw = new Uint8Array(0); }
  if (raw.length !== 32) throw E(500, 'MASTER_KEY');
  MEM.k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return MEM.k;
}
async function seal(env, obj) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await mk(env), enc.encode(JSON.stringify(obj))); return b64u(iv) + '.' + b64u(ct); }
async function unseal(env, s) { const [a, b] = String(s || '').split('.'); const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(a) }, await mk(env), unb64u(b)); return JSON.parse(dec.decode(pt)); }
async function creds(env, sid) {
  const c = MEM.cr.get(sid); if (c && c[1] > Date.now()) return c[0];
  if (!env.PRK) throw E(500, 'NO_KV');
  const s = await env.PRK.get('dq:' + sid); const v = s ? await unseal(env, s) : null;
  MEM.cr.set(sid, [v, Date.now() + 10 * 60e3]); trim(MEM.cr, 20000);
  return v;
}
const ppBase = (env, cr) => env.PP_BASE || (cr.env === 'UAT' ? 'https://mercury-uat.phonepe.com/enterprise-sandbox' : 'https://mercury-t2.phonepe.com');
const ppHead = (cr, xv) => Object.assign({ 'Content-Type': 'application/json', 'X-VERIFY': xv }, cr.prov ? { 'X-PROVIDER-ID': cr.prov } : {});
const ID_RE = /^[A-Za-z0-9_-]{1,37}$/;

async function dqCreds(env, req, b) {
  const sid = String(b.sid || ''); await authz(env, req, sid, 'own');
  limit('cr|' + sid, 20, 3600e3);
  if (b.off) { await env.PRK.delete('dq:' + sid); MEM.cr.delete(sid); return { ok: true, on: false }; }
  const cr = { mid: String(b.mid || '').trim(), salt: String(b.salt || '').trim(), idx: String(b.idx || '1').trim(), store: String(b.store || '').trim(), term: String(b.term || '').trim(), prov: String(b.prov || '').trim(), env: b.env === 'UAT' ? 'UAT' : 'PROD' };
  if (!ID_RE.test(cr.mid) || !/^[A-Za-z0-9-]{8,80}$/.test(cr.salt) || !/^\d{1,3}$/.test(cr.idx) || !ID_RE.test(cr.store) || (cr.term && !ID_RE.test(cr.term)) || (cr.prov && !ID_RE.test(cr.prov))) throw E(400, 'BAD_CREDS');
  await env.PRK.put('dq:' + sid, await seal(env, cr)); MEM.cr.set(sid, [cr, Date.now() + 10 * 60e3]);
  return { ok: true, on: true, mid: cr.mid.slice(0, 3) + '…' + cr.mid.slice(-3), env: cr.env };
}
async function dqInfo(env, req, sid) {
  await authz(env, req, sid, 'cash');
  const cr = await creds(env, sid);
  return { ok: true, on: !!cr, mid: cr ? cr.mid.slice(0, 3) + '…' + cr.mid.slice(-3) : '', env: cr ? cr.env : '', store: cr ? cr.store : '' };
}
async function dqCreate(env, req, b) {
  const sid = String(b.sid || ''); await authz(env, req, sid, 'cash');
  limit('dq|' + sid, 90, 60e3);
  const cr = await creds(env, sid); if (!cr) throw E(409, 'NOT_CONNECTED');
  const paise = Math.round(num(b.amt) * 100); if (!(paise >= 100 && paise <= 10000000)) throw E(400, 'BAD_AMOUNT');
  const ref = String(b.ref || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'B';
  const tx = (sid.replace('-', '') + '_' + ref + '_' + rnd(6)).slice(0, 34), exp = Math.max(60, Math.min(900, Math.floor(num(b.exp) || 300)));
  const pl = { merchantId: cr.mid, storeId: cr.store, transactionId: tx, merchantOrderId: tx, amount: paise, expiresIn: exp, message: String(b.msg || 'Bill ' + ref).replace(/[^\w .#-]/g, ' ').slice(0, 40) };
  if (cr.term) pl.terminalId = cr.term;
  const enc64 = b64(JSON.stringify(pl)), path = '/v3/qr/init';
  const r = await fetch(ppBase(env, cr) + path, { method: 'POST', headers: ppHead(cr, (await sha256(enc64 + path + cr.salt)) + '###' + cr.idx), body: JSON.stringify({ request: enc64 }) });
  const j = await r.json().catch(() => ({}));
  const q = j && j.data && j.data.qrString;
  if (!j.success || typeof q !== 'string' || !/^upi:\/\/pay\?/i.test(q)) throw E(502, 'PP_' + String((j && j.code) || r.status).slice(0, 40));
  return { ok: true, tx, q, a: paise, x: Date.now() + exp * 1000 };
}
const DQ_PEND = ['PAYMENT_PENDING', 'PAYMENT_INITIATED', 'TRANSACTION_NOT_FOUND', 'INTERNAL_SERVER_ERROR'];
async function dqStatus(env, req, sid, tx) {
  await authz(env, req, sid, 'cash');
  limit('ds|' + sid, 900, 60e3);
  if (!ID_RE.test(tx || '') || !tx.startsWith(sid.replace('-', '') + '_')) throw E(400, 'BAD_TX');
  const cr = await creds(env, sid); if (!cr) throw E(409, 'NOT_CONNECTED');
  const path = '/v3/transaction/' + cr.mid + '/' + tx + '/status';
  const r = await fetch(ppBase(env, cr) + path, { headers: ppHead(cr, (await sha256(path + cr.salt)) + '###' + cr.idx) });
  const j = await r.json().catch(() => ({})), d = (j && j.data) || j || {}, code = String((j && j.code) || '');
  const st = code === 'PAYMENT_SUCCESS' ? 'SUCCESS' : DQ_PEND.includes(code) || !code ? 'PENDING' : 'FAILED';
  return { ok: true, st, code, ref: String(d.providerReferenceId || '').slice(0, 40), amt: num(d.amount), mode: String(((d.paymentModes || [])[0] || {}).type || '') };
}

// ---------------------------------------------------------------- PhonePe PG (డెవలపర్ ఆదాయం — స్లాట్ ₹49)
const pgAuthUrl = env => env.PG_AUTH_URL || (env.PG_ENV === 'UAT' ? 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token' : 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token');
const pgBase = env => env.PG_BASE || (env.PG_ENV === 'UAT' ? 'https://api-preprod.phonepe.com/apis/pg-sandbox' : 'https://api.phonepe.com/apis/pg');
async function pgToken(env) {
  if (MEM.pg && MEM.pg.exp > Date.now() + 60e3) return MEM.pg.tok;
  if (!env.PG_CLIENT_ID || !env.PG_CLIENT_SECRET) throw E(501, 'NO_PG');
  const r = await fetch(pgAuthUrl(env), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.PG_CLIENT_ID, client_version: String(env.PG_CLIENT_VERSION || '1'), client_secret: env.PG_CLIENT_SECRET, grant_type: 'client_credentials' }).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw E(502, 'PG_AUTH');
  const ea = num(j.expires_at); MEM.pg = { tok: j.access_token, exp: ea > 1e12 ? ea : ea > 0 ? ea * 1000 : Date.now() + 30 * 60e3 };
  return MEM.pg.tok;
}
const fee = env => Math.round((num(env.SLOT_FEE) || 49) * 100);
const MOID_RE = /^SL_([A-Z]{2,3}-[A-Z0-9]{4,10})_(new|T|\d{1,3})_([A-Z0-9]{6,10})$/;
async function slotPay(env, req, b) {
  const sid = String(b.sid || ''); await authz(env, req, sid, 'own');
  limit('sp|' + sid, 12, 3600e3);
  const slot = String(b.slot || ''); if (!/^(new|T|\d{1,3})$/.test(slot)) throw E(400, 'BAD_SLOT');
  let back = ''; try { const u = new URL(String(b.back || '')); if (u.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) back = u.origin + u.pathname; } catch (e) {}
  if (!back) throw E(400, 'BAD_BACK');
  const moid = 'SL_' + sid + '_' + slot + '_' + rnd(8), tok = await pgToken(env);
  const r = await fetch(pgBase(env) + '/checkout/v2/pay', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'O-Bearer ' + tok },
    body: JSON.stringify({ merchantOrderId: moid, amount: fee(env), expireAfter: 1200, metaInfo: { udf1: sid, udf2: slot }, paymentFlow: { type: 'PG_CHECKOUT', message: 'Staff slot ' + slot, merchantUrls: { redirectUrl: back + '#slotpay=' + moid } } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.redirectUrl) throw E(502, 'PG_' + String(j.code || r.status).slice(0, 40));
  return { ok: true, moid, url: j.redirectUrl, a: fee(env) / 100 };
}
async function pgOrder(env, moid) {
  const r = await fetch(pgBase(env) + '/checkout/v2/order/' + encodeURIComponent(moid) + '/status', { headers: { 'Content-Type': 'application/json', Authorization: 'O-Bearer ' + await pgToken(env) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw E(502, 'PG_STATUS');
  return j;
}
// చెల్లింపు పూర్తయింది → ఒక్కసారి మాత్రమే (pr/pay/<moid> రూల్: !data.exists()) → స్లాట్ +30 రోజులు
async function slotApply(env, moid, amt) {
  const m = MOID_RE.exec(moid || ''); if (!m) throw E(400, 'BAD_MOID');
  if (num(amt) < fee(env)) throw E(402, 'AMOUNT_MISMATCH');
  const sid = m[1], tok = await robot(env), base = await dbFor(env, sid), days = num(env.SLOT_DAYS) || 30;
  let k = m[2];
  if (k === 'new') { const s = await fb(base, 'pr/s/' + sid + '/slots', 'GET', undefined, { shallow: 'true', auth: tok }); k = String(Math.max(0, ...Object.keys((s.j && typeof s.j === 'object') ? s.j : {}).map(Number).filter(Number.isFinite)) + 1); }
  const mark = await fb(env.FB_DB, 'pr/pay/' + moid, 'PUT', { sid, sl: k, a: num(amt) / 100, by: 'pg', t: { '.sv': 'timestamp' } }, { auth: tok });
  if (!mark.ok) { const ex = await fb(env.FB_DB, 'pr/pay/' + moid, 'GET', undefined, { auth: tok }); if (ex.ok && ex.j) return { dup: true, slot: String(ex.j.sl || k) }; throw E(500, 'MARK_FAIL'); }
  const cur = await fb(base, 'pr/s/' + sid + '/slots/' + k, 'GET', undefined, { auth: tok });
  const till = Math.max(Date.now(), num(cur.j && cur.j.till)) + days * 864e5;
  const w = await fb(base, 'pr/s/' + sid + '/slots/' + k, 'PUT', { till, by: 'pg', t: { '.sv': 'timestamp' } }, { auth: tok });
  if (!w.ok) throw E(500, 'SLOT_WRITE');
  return { dup: false, slot: k, till };
}
async function slotCheck(env, req, b) {
  const moid = String(b.moid || ''), m = MOID_RE.exec(moid); if (!m) throw E(400, 'BAD_MOID');
  await authz(env, req, m[1], 'own');
  limit('sc|' + m[1], 120, 60e3);
  const j = await pgOrder(env, moid), st = String(j.state || '');
  if (st !== 'COMPLETED') return { ok: true, st: st || 'PENDING' };
  const a = await slotApply(env, moid, j.amount);
  return { ok: true, st, slot: a.slot, till: a.till || 0, dup: a.dup };
}
async function pgWebhook(env, req, ctx) {
  const want = String(env.PG_WH_USER || '') && await sha256(env.PG_WH_USER + ':' + env.PG_WH_PASS);
  const got = String(req.headers.get('authorization') || '').replace(/^SHA256\s+/i, '').trim().toLowerCase();
  if (!want || got !== want) throw E(401, 'BAD_WEBHOOK_AUTH');
  const b = await body(req), p = (b && b.payload) || {}, moid = String(p.merchantOrderId || '');
  if (b.event === 'checkout.order.completed' && MOID_RE.test(moid)) {
    // వెబ్‌హుక్ మాటను నేరుగా నమ్మకుండా Order Status API తో మళ్లీ నిర్ధారణ (PhonePe సూచన: root-level state మాత్రమే)
    ctx.waitUntil((async () => { try { const j = await pgOrder(env, moid); if (j.state === 'COMPLETED') await slotApply(env, moid, j.amount); } catch (e) {} })());
  }
  return { ok: true };
}

// ---------------------------------------------------------------- రూటర్
export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    const u = new URL(req.url), p = u.pathname.replace(/\/+$/, '');
    try {
      let out;
      if (p === '/v1/health' || p === '') out = { ok: true, v: VER, dq: !!(env.MASTER_KEY && env.PRK), pg: !!(env.PG_CLIENT_ID && env.ROBOT_EMAIL), fee: fee(env) / 100 };
      else if (p === '/v1/dq/creds' && req.method === 'POST') out = await dqCreds(env, req, await body(req));
      else if (p === '/v1/dq/info' && req.method === 'GET') out = await dqInfo(env, req, u.searchParams.get('sid') || '');
      else if (p === '/v1/dq/create' && req.method === 'POST') out = await dqCreate(env, req, await body(req));
      else if (p === '/v1/dq/status' && req.method === 'GET') out = await dqStatus(env, req, u.searchParams.get('sid') || '', u.searchParams.get('tx') || '');
      else if (p === '/v1/slot/pay' && req.method === 'POST') out = await slotPay(env, req, await body(req));
      else if (p === '/v1/slot/check' && req.method === 'POST') out = await slotCheck(env, req, await body(req));
      else if (p === '/v1/pg/webhook' && req.method === 'POST') out = await pgWebhook(env, req, ctx);
      else throw E(404, 'NOT_FOUND');
      return J(env, req, out);
    } catch (e) {
      const s = e instanceof HE ? e.s : 500;
      return J(env, req, { ok: false, err: e instanceof HE ? e.c : 'SERVER' }, s);
    }
  }
};
