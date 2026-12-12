'use strict';
// Plan SG: servidor único (API + archivos estáticos + recordatorios push).
// Sin frameworks: Node 22 (http + node:sqlite) y web-push.
process.removeAllListeners('warning');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');
const DEFAULTS = require('./defaults.json');
const mercadona = require('./mercadona.js');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const APP_USER = process.env.APP_USER || 'casa';
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const TZ = process.env.TZ_APP || process.env.TZ || 'Europe/Madrid';
const CONTACT = process.env.PUSH_CONTACT || 'mailto:admin@example.com';
const SECURE_COOKIE = process.env.COOKIE_SECURE !== '0';

if (!APP_PASSWORD) console.warn('[plan-sg] AVISO: APP_PASSWORD vacío. Configúralo en el .env antes de publicar.');

// ---------- Base de datos ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'plan.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs(profile TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(profile,col,id));
CREATE TABLE IF NOT EXISTS shared(k TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, profile TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sent_log(k TEXT PRIMARY KEY, at INTEGER NOT NULL);
`);
const kvGet = k => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? r.v : null; };
const kvSet = (k, v) => db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);

let SECRET = kvGet('secret');
if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); kvSet('secret', SECRET); }
let vapid = kvGet('vapid');
if (!vapid) { vapid = JSON.stringify(webpush.generateVAPIDKeys()); kvSet('vapid', vapid); }
vapid = JSON.parse(vapid);
webpush.setVapidDetails(CONTACT, vapid.publicKey, vapid.privateKey);

const now = () => Date.now();
const SHARED_KEYS = ['routines', 'meals', 'quick', 'quotes', 'shop', 'mercamap'];
for (const k of SHARED_KEYS) {
  if (!db.prepare('SELECT 1 FROM shared WHERE k=?').get(k)) {
    const v = k === 'shop' ? { checked: {}, manual: [] } : k === 'mercamap' ? {} : DEFAULTS[k];
    db.prepare('INSERT INTO shared(k,data,updated) VALUES(?,?,?)').run(k, JSON.stringify(v), now());
  }
}
// Migración: la lista de picoteo antigua no tenía emojis; si nadie la ha personalizado, se renueva.
{ const q = sharedGet0('quick'); if (Array.isArray(q) && q.length && !q.some(x => x.e)) db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(DEFAULTS.quick), now(), 'quick'); }
// Migración: platos antiguos sin tiempo ni macros -> nuevos por defecto (mismos ids para los platos que ya existían).
{ const ml = sharedGet0('meals'); if (Array.isArray(ml) && ml.length && !ml.some(sl => sl.opts.some(o => o.t !== undefined))) db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(DEFAULTS.meals), now(), 'meals'); }
// Migración: «Natación o bici» pasa a llamarse «Cardio» (bici, natación o running a elegir).
{ const r = sharedGet0('routines'); if (r && r.swim && r.swim.short !== 'Cardio') { r.swim.name = 'Cardio'; r.swim.short = 'Cardio'; db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(r), now(), 'routines'); } }
// Migración: cenas para día de entreno (más saciantes) o de descanso (más ligeras).
{ const ml = sharedGet0('meals'); const cs = Array.isArray(ml) && ml.find(sl => sl.k === 'cen'); const dc = DEFAULTS.meals.find(sl => sl.k === 'cen');
  if (cs && dc && !cs.opts.some(o => o.dia)) { const tag = Object.fromEntries(dc.opts.map(o => [o.id, o.dia]));
    cs.opts.forEach(o => { if (tag[o.id]) o.dia = tag[o.id]; }); const have = new Set(cs.opts.map(o => o.id));
    cs.opts.push(...dc.opts.filter(o => /^cen(9|1[01])$/.test(o.id) && !have.has(o.id)));
    db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(ml), now(), 'meals'); } }
// Migración: frases antiguas -> crecimiento personal y emprendimiento (si no se personalizaron).
if (!kvGet('quotes_v2')) { const q = sharedGet0('quotes'); if (Array.isArray(q) && q.includes('La constancia gana a la motivación. Hoy, solo cumple.')) db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(DEFAULTS.quotes), now(), 'quotes'); kvSet('quotes_v2', '1'); }
{ const ml = sharedGet0('meals'); const ds = Array.isArray(ml) && ml.find(sl => sl.k === 'des'); const dd = DEFAULTS.meals.find(sl => sl.k === 'des');
  if (ds && dd) { const have = new Set(ds.opts.map(o => o.id)); const add = dd.opts.filter(o => /^des1[0-4]$/.test(o.id) && !have.has(o.id));
    if (add.length && !have.has('des10')) { ds.opts.push(...add); db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(ml), now(), 'meals'); } } }
function sharedGet0(k) { const r = db.prepare('SELECT data FROM shared WHERE k=?').get(k); return r ? JSON.parse(r.data) : null; }
const bump = () => kvSet('rev', String(now()));
const MERCA = mercadona.setup(db, kvGet, kvSet);
const rev = () => kvGet('rev') || '0';

// ---------- Sesión ----------
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeCookie() {
  const exp = String(now() + 365 * 864e5);
  return `${exp}.${sign(exp)}`;
}
function authed(req) {
  const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < now()) return false;
  const good = sign(exp);
  return good.length === sig.length && crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig));
}
const safeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};
// Contraseña: la del .env hasta que se cambie desde la app; entonces se guarda cifrada (scrypt) en la base de datos.
function hashPassword(pw) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); }
function checkPassword(pw) {
  const stored = kvGet('password');
  if (stored) {
    const [salt, h] = stored.split(':');
    const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32);
    return crypto.timingSafeEqual(got, Buffer.from(h, 'hex'));
  }
  return !!APP_PASSWORD && safeEq(pw, APP_PASSWORD);
}
const attempts = new Map();
function tooMany(ip) {
  const t = now(), list = (attempts.get(ip) || []).filter(x => t - x < 15 * 60e3);
  attempts.set(ip, list);
  return list.length >= 10;
}

// ---------- Utilidades HTTP ----------
function send(res, code, body, headers = {}) {
  const isObj = body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readText(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > max) { reject(new Error('too_big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject);
  });
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 2e6) { reject(new Error('too_big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, p) {
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(p)));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 404, 'No encontrado');
  fs.readFile(file, (err, buf) => {
    if (err) {
      // SPA: cualquier ruta desconocida sin extensión devuelve la app
      if (!path.extname(p)) return serveStatic(req, res, '/index.html');
      return send(res, 404, 'No encontrado');
    }
    const ext = path.extname(file);
    const noCache = ext === '.html' || p === '/sw.js' || p === '/app.js' || p === '/styles.css';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400' });
    res.end(buf);
  });
}
const ID_RE = /^[\w.-]{1,80}$/;
const COLS = new Set(['weights', 'days', 'sessions']);

// ---------- Estado ----------
function profilesAll() {
  return db.prepare('SELECT id,data FROM profiles').all().map(r => ({ id: r.id, ...JSON.parse(r.data) }));
}
function sharedGet(k) { const r = db.prepare('SELECT data FROM shared WHERE k=?').get(k); return r ? JSON.parse(r.data) : null; }
function fullState() {
  const shared = {}; for (const k of SHARED_KEYS) shared[k] = sharedGet(k);
  const docs = {};
  for (const r of db.prepare('SELECT profile,col,id,data FROM docs').all()) {
    ((docs[r.profile] ||= {})[r.col] ||= {})[r.id] = JSON.parse(r.data);
  }
  return { rev: rev(), profiles: profilesAll(), shared, docs, vapid: vapid.publicKey, tz: TZ, ai: !!process.env.ANTHROPIC_API_KEY };
}

// ---------- Rutas ----------
async function api(req, res, p) {
  const m = req.method;
  if (p === '/api/login' && m === 'POST') {
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    if (tooMany(ip)) return send(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
    const b = await readJson(req);
    if (safeEq(String(b.user || '').trim().toLowerCase(), APP_USER.toLowerCase()) && checkPassword(b.pass || '')) {
      attempts.delete(ip);
      return send(res, 200, { ok: true }, { 'Set-Cookie': `sid=${makeCookie()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}${SECURE_COOKIE ? '; Secure' : ''}` });
    }
    attempts.get(ip).push(now());
    return send(res, 401, { error: 'Usuario o contraseña incorrectos' });
  }
  if (p === '/api/logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  if (p === '/api/health') return send(res, 200, { ok: true });
  if (!authed(req)) return send(res, 401, { error: 'login' });

  if (p === '/api/state' && m === 'GET') return send(res, 200, fullState());
  if (p === '/api/password' && m === 'POST') {
    const b = await readJson(req);
    if (!checkPassword(b.old || '')) return send(res, 403, { error: 'La contraseña actual no es correcta' });
    const nw = String(b.new || '');
    if (nw.length < 8) return send(res, 400, { error: 'La nueva contraseña debe tener al menos 8 caracteres' });
    kvSet('password', hashPassword(nw));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/merca/status' && m === 'GET') return send(res, 200, { ...MERCA.status(), news: MERCA.news() });
  if (p === '/api/merca/sync' && m === 'POST') { MERCA.sync(); return send(res, 200, MERCA.status()); }
  if (p === '/api/merca/search' && m === 'GET') return send(res, 200, { items: MERCA.search(new URL(req.url, 'http://x').searchParams.get('q') || '') });
  if (p === '/api/merca/match' && m === 'POST') { const b = await readJson(req); return send(res, 200, MERCA.match(Array.isArray(b.items) ? b.items : [], sharedGet('mercamap') || {}, b.mode === 'lowcost' ? 'lowcost' : 'normal', Number(b.budget) || 0)); }
  if (p === '/api/merca/import' && m === 'POST') {
    const text = await readText(req, 20e6);
    try { return send(res, 200, MERCA.importCsv(text)); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/update' && m === 'GET') return send(res, 200, await updateInfo());
  if (p === '/api/update' && m === 'POST') {
    fs.writeFileSync(path.join(DATA_DIR, 'update-request'), String(now()));
    return send(res, 200, await updateInfo());
  }
  if (p === '/api/rev' && m === 'GET') return send(res, 200, { rev: rev() });

  let mm;
  if ((mm = /^\/api\/profiles\/([\w-]{1,40})$/.exec(p))) {
    const id = mm[1];
    if (m === 'PUT') {
      const b = await readJson(req); delete b.id;
      db.prepare('INSERT INTO profiles(id,data,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').run(id, JSON.stringify(b), now());
      bump(); return send(res, 200, { ok: true, rev: rev() });
    }
    if (m === 'DELETE') {
      db.prepare('DELETE FROM profiles WHERE id=?').run(id);
      db.prepare('DELETE FROM docs WHERE profile=?').run(id);
      db.prepare('DELETE FROM push_subs WHERE profile=?').run(id);
      bump(); return send(res, 200, { ok: true, rev: rev() });
    }
  }
  if ((mm = /^\/api\/docs\/([\w-]{1,40})\/(\w+)\/([^/]+)$/.exec(p))) {
    const [, prof, col, id] = mm;
    if (!COLS.has(col) || !ID_RE.test(id)) return send(res, 400, { error: 'bad' });
    if (m === 'PUT') {
      const b = await readJson(req);
      db.prepare('INSERT INTO docs(profile,col,id,data,updated) VALUES(?,?,?,?,?) ON CONFLICT(profile,col,id) DO UPDATE SET data=excluded.data,updated=excluded.updated').run(prof, col, id, JSON.stringify(b), now());
      bump(); return send(res, 200, { ok: true, rev: rev() });
    }
    if (m === 'DELETE') {
      db.prepare('DELETE FROM docs WHERE profile=? AND col=? AND id=?').run(prof, col, id);
      bump(); return send(res, 200, { ok: true, rev: rev() });
    }
  }
  if ((mm = /^\/api\/shared\/(\w+)$/.exec(p)) && m === 'PUT') {
    const k = mm[1]; if (!SHARED_KEYS.includes(k)) return send(res, 400, { error: 'bad' });
    const b = await readJson(req);
    db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(b), now(), k);
    bump(); return send(res, 200, { ok: true, rev: rev() });
  }
  if ((mm = /^\/api\/shared\/(\w+)\/reset$/.exec(p)) && m === 'POST') {
    const k = mm[1]; if (!DEFAULTS[k]) return send(res, 400, { error: 'bad' });
    db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(DEFAULTS[k]), now(), k);
    bump(); return send(res, 200, { ok: true, rev: rev() });
  }
  if (p === '/api/push/subscribe' && m === 'POST') {
    const b = await readJson(req);
    if (!b.sub || !b.sub.endpoint || !b.profile) return send(res, 400, { error: 'bad' });
    db.prepare('INSERT INTO push_subs(endpoint,profile,data) VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET profile=excluded.profile,data=excluded.data').run(b.sub.endpoint, b.profile, JSON.stringify(b.sub));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/unsubscribe' && m === 'POST') {
    const b = await readJson(req);
    db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(String(b.endpoint || ''));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/test' && m === 'POST') {
    const b = await readJson(req);
    const n = await pushTo(b.profile, { title: 'Plan SG', body: '¡Las notificaciones funcionan! 💪', url: '/' });
    return send(res, 200, { ok: true, sent: n });
  }
  if (p === '/api/estimate' && m === 'POST') {
    const b = await readJson(req);
    return send(res, 200, await estimate(String(b.text || '').slice(0, 500)));
  }
  return send(res, 404, { error: 'not_found' });
}

// ---------- Estimación con IA (opcional) ----------
let anthropic = null;
// ---------- Botón «Actualizar la app» ----------
// La app solo deja un aviso en DATA_DIR; un pequeño script de la VPS (deploy/update-watch.sh) hace la actualización.
const REPO = process.env.GITHUB_REPO || 'administracontrol-max/plan-sg';
let latestCache = { at: 0, v: null };
async function latestCommit() {
  if (Date.now() - latestCache.at < 10 * 60e3) return latestCache.v;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { 'User-Agent': 'plan-sg', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (r.ok) { const j = await r.json(); latestCache = { at: Date.now(), v: { commit: j.sha, date: j.commit.committer.date, msg: j.commit.message.split('\n')[0] } }; }
    else latestCache.at = Date.now() - 8 * 60e3;
  } catch (e) { latestCache.at = Date.now() - 8 * 60e3; }
  return latestCache.v;
}
async function updateInfo() {
  const rd = f => { try { return fs.readFileSync(path.join(DATA_DIR, f), 'utf8'); } catch (e) { return null; } };
  let status = null; try { status = JSON.parse(rd('update-status.json')); } catch (e) { }
  let alive = false; try { alive = Date.now() - fs.statSync(path.join(DATA_DIR, 'update-watch.alive')).mtimeMs < 3 * 60e3; } catch (e) { }
  const latest = await latestCommit();
  return { status, watcher: alive, requested: rd('update-request') != null, latest,
    available: !!(latest && status && status.commit && latest.commit !== status.commit) };
}

async function estimate(text) {
  if (!process.env.ANTHROPIC_API_KEY) return { error: 'no_ai' };
  if (!text.trim()) return { items: [] };
  try {
    if (!anthropic) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); anthropic = new Anthropic(); }
    const msg = await anthropic.beta.messages.create({
      model: process.env.AI_MODEL || 'claude-opus-5-5',
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      max_tokens: 2000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: {
        type: 'object', additionalProperties: false, required: ['items'],
        properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'kcal', 'p'],
          properties: { n: { type: 'string' }, kcal: { type: 'integer' }, p: { type: 'integer' } } } } } } } },
      system: 'Eres un nutricionista. Estima las calorías y la proteína de lo que una persona en España dice que ha tomado fuera de su dieta. Si no indica cantidad, usa la ración típica de bar en España (lata 330 ml, caña 200 ml, puñado 30 g...). Separa cada cosa en un elemento con un nombre corto que incluya la cantidad. Si el texto no describe comida ni bebida, devuelve items vacío.',
      messages: [{ role: 'user', content: text }],
    });
    if (msg.stop_reason === 'refusal') return { items: [] };
    const t = msg.content.find(c => c.type === 'text');
    return JSON.parse(t ? t.text : '{"items":[]}');
  } catch (e) {
    console.error('[plan-sg] estimate', e.status || '', e.message);
    return { error: 'ai_failed' };
  }
}

// ---------- Push y recordatorios ----------
async function pushTo(profile, payload) {
  const subs = db.prepare('SELECT endpoint,data FROM push_subs WHERE profile=?').all(profile);
  let ok = 0;
  for (const s of subs) {
    try { await webpush.sendNotification(JSON.parse(s.data), JSON.stringify(payload), { TTL: 3600 }); ok++; }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(s.endpoint);
      else console.error('[plan-sg] push', e.statusCode || '', e.message);
    }
  }
  return ok;
}
function localNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hm: `${parts.hour}:${parts.minute}`, dow };
}
const DEF_SCHED = { 4: ['d1', 'd2', 'rest', 'd3', 'd4', 'swim', 'rest'], 3: ['d1', 'rest', 'd2', 'rest', 'd3', 'swim', 'rest'] };
function docGet(profile, col, id) { const r = db.prepare('SELECT data FROM docs WHERE profile=? AND col=? AND id=?').get(profile, col, id); return r ? JSON.parse(r.data) : null; }
function buildReminder(p, r, t) {
  const sched = Array.isArray(p.schedule) && p.schedule.length === 7 ? p.schedule : DEF_SCHED[p.days || 4];
  const today = sched[t.dow];
  const routines = sharedGet('routines') || {};
  const quotes = sharedGet('quotes') || [];
  const name = p.name ? `${p.name}, ` : '';
  switch (r.type) {
    case 'entreno': {
      if (!today || today === 'rest') return null;
      if (docGet(p.id, 'sessions', `${t.date}_${today}`)) return null;
      const rt = routines[today];
      return { title: '🏋️ Hoy toca entrenar', body: `${name}hoy toca ${rt ? rt.short : 'entreno'}. ¡A por ello!`, url: '/#entreno' };
    }
    case 'peso':
      if (docGet(p.id, 'weights', t.date)) return null;
      return { title: '⚖️ Toca pesarse', body: 'En ayunas y antes de desayunar. Apúntalo en la app.', url: '/#progreso' };
    case 'agua': return { title: '💧 Agua', body: r.text || 'Bebe un buen vaso de agua.', url: '/' };
    case 'comida': {
      const meals = sharedGet('meals') || [];
      const slot = meals.find(s => s.k === r.slot);
      const day = docGet(p.id, 'days', t.date);
      if (day && day.eaten && day.eaten[r.slot]) return null;
      let dish = '';
      if (slot) {
        const id = day && day.meals && day.meals[slot.k];
        const opt = slot.opts.find(o => o.id === id) || slot.opts[(t.dow + meals.indexOf(slot)) % slot.opts.length];
        dish = opt ? opt.n : '';
      }
      return { title: `🍽️ ${slot ? slot.label : 'Comida'}`, body: dish ? `Toca: ${dish}` : 'Hora de comer según el plan.', url: '/#dieta' };
    }
    case 'motivacion': return { title: '🔥 Frase del día', body: quotes.length ? quotes[Math.floor(Math.random() * quotes.length)] : '¡Tú puedes!', url: '/' };
    default: return r.text ? { title: '🔔 Recordatorio', body: r.text, url: '/' } : null;
  }
}
async function tick() {
  const t = localNow();
  for (const p of profilesAll()) {
    for (const r of p.reminders || []) {
      if (!r.on || r.time !== t.hm) continue;
      if (Array.isArray(r.days) && r.days.length && !r.days.includes(t.dow)) continue;
      const key = `${p.id}|${r.id}|${t.date}|${t.hm}`;
      if (db.prepare('SELECT 1 FROM sent_log WHERE k=?').get(key)) continue;
      db.prepare('INSERT INTO sent_log(k,at) VALUES(?,?)').run(key, now());
      const payload = buildReminder(p, r, t);
      if (payload) await pushTo(p.id, { ...payload, tag: r.id });
    }
  }
  db.prepare('DELETE FROM sent_log WHERE at<?').run(now() - 3 * 864e5);
}
setInterval(() => tick().catch(e => console.error('[plan-sg] tick', e)), 20e3);

// ---------- Servidor ----------
const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p.startsWith('/api/')) return await api(req, res, p);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido');
    return serveStatic(req, res, p);
  } catch (e) {
    console.error('[plan-sg]', e);
    if (!res.headersSent) send(res, 500, { error: 'server' });
  }
});
if (require.main === module) { server.listen(PORT, () => console.log(`[plan-sg] escuchando en :${PORT} (zona ${TZ})`)); MERCA.schedule(); }
module.exports = { server, tick, buildReminder, localNow, db, MERCA };
