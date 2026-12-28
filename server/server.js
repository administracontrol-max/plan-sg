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
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, user TEXT UNIQUE, label TEXT NOT NULL DEFAULT '', pass TEXT, admin INTEGER NOT NULL DEFAULT 0, sv INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', account TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL);
`);
// Cuentas: la de siempre (usuario del .env) es «admin» y conserva todos los datos que ya había.
const ADMIN = 'admin';
if (!db.prepare('PRAGMA table_info(profiles)').all().some(c => c.name === 'account')) db.exec(`ALTER TABLE profiles ADD COLUMN account TEXT NOT NULL DEFAULT '${ADMIN}'`);
db.prepare('INSERT OR IGNORE INTO accounts(id,user,label,pass,admin,created) VALUES(?,NULL,?,NULL,1,?)').run(ADMIN, 'Administrador', Date.now());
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
// Platos, picoteo, compra…: cada cuenta tiene los suyos. Los del administrador usan la clave tal cual («meals»); los demás, «cuenta/meals».
const sharedKey = (acc, k) => (acc === ADMIN ? k : `${acc}/${k}`);
function seedShared(acc) {
  for (const k of SHARED_KEYS) {
    const v = k === 'shop' ? { checked: {}, manual: [] } : k === 'mercamap' ? {} : DEFAULTS[k];
    db.prepare('INSERT OR IGNORE INTO shared(k,data,updated) VALUES(?,?,?)').run(sharedKey(acc, k), JSON.stringify(v), now());
  }
}
seedShared(ADMIN);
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
const revKey = acc => (acc === ADMIN ? 'rev' : 'rev/' + acc);
const bump = acc => kvSet(revKey(acc), String(now()));
const MERCA = mercadona.setup(db, kvGet, kvSet);
const rev = acc => kvGet(revKey(acc)) || '0';

// ---------- Sesión ----------
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeCookie(acc) {
  const v = `${acc.id}.${acc.sv}.${now() + 365 * 864e5}`;
  return `sid=${v}.${sign(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 86400}${SECURE_COOKIE ? '; Secure' : ''}`;
}
const accountById = id => db.prepare('SELECT * FROM accounts WHERE id=?').get(id) || null;
// Devuelve la cuenta de la sesión, o null. Las sesiones anteriores a las cuentas («caducidad.firma») son del administrador.
function authed(req) {
  const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const parts = m[1].split('.'), sig = parts.pop();
  if (parts.length !== 1 && parts.length !== 3) return null;
  const good = Buffer.from(sign(parts.join('.'))), got = Buffer.from(sig);
  if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return null;
  const [id, sv, exp] = parts.length === 1 ? [ADMIN, '0', parts[0]] : parts;
  if (!(Number(exp) > now())) return null;
  const acc = accountById(id);
  return acc && String(acc.sv) === sv ? acc : null;
}
const safeEq = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};
// Contraseña: la del .env hasta que se cambie desde la app; entonces se guarda cifrada (scrypt) en la base de datos.
function hashPassword(pw) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); }
function matchHash(pw, stored) {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32), Buffer.from(h, 'hex'));
}
function checkPassword(acc, pw) {
  const stored = acc.id === ADMIN ? kvGet('password') : acc.pass;
  if (stored) return matchHash(pw, stored);
  return acc.id === ADMIN && !!APP_PASSWORD && safeEq(pw, APP_PASSWORD);
}
const NOBODY = hashPassword(crypto.randomBytes(16).toString('hex')); // si el usuario no existe, se tarda lo mismo en contestar
function login(user, pw) {
  user = String(user || '').trim().toLowerCase();
  const acc = safeEq(user, APP_USER.toLowerCase()) ? accountById(ADMIN) : db.prepare('SELECT * FROM accounts WHERE user=?').get(user);
  if (!acc) { matchHash(pw, NOBODY); return null; }
  return checkPassword(acc, pw) ? acc : null;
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
const profilesOf = acc => db.prepare('SELECT id,data FROM profiles WHERE account=?').all(acc).map(r => ({ ...JSON.parse(r.data), id: r.id }));
const ownsProfile = (acc, id) => !!db.prepare('SELECT 1 FROM profiles WHERE id=? AND account=?').get(String(id), acc);
function sharedGet(acc, k) { return sharedGet0(sharedKey(acc, k)); }
function fullState(acc) {
  const shared = {}; for (const k of SHARED_KEYS) shared[k] = sharedGet(acc.id, k);
  const docs = Object.create(null);
  for (const r of db.prepare('SELECT d.profile,d.col,d.id,d.data FROM docs d JOIN profiles p ON p.id=d.profile WHERE p.account=?').all(acc.id)) {
    ((docs[r.profile] ||= {})[r.col] ||= {})[r.id] = JSON.parse(r.data);
  }
  return { rev: rev(acc.id), account: { id: acc.id, user: acc.user || APP_USER, admin: !!acc.admin }, profiles: profilesOf(acc.id), shared, docs, vapid: vapid.publicKey, tz: TZ, ai: !!(acc.admin && process.env.ANTHROPIC_API_KEY) };
}
function tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
function deleteProfile(id) {
  db.prepare('DELETE FROM profiles WHERE id=?').run(id);
  db.prepare('DELETE FROM docs WHERE profile=?').run(id);
  db.prepare('DELETE FROM push_subs WHERE profile=?').run(id);
}

// ---------- Invitaciones y cuentas ----------
const INVITE_DAYS = 7, RESET_DAYS = 2;
const USER_RE = /^[a-z0-9._-]{3,30}$/;
const newId = () => crypto.randomBytes(24).toString('base64url');
function createInvite(kind, label, account) {
  const token = newId();
  db.prepare('INSERT INTO invites(token,kind,label,account,created,expires) VALUES(?,?,?,?,?,?)').run(token, kind, label, account, now(), now() + (kind === 'reset' ? RESET_DAYS : INVITE_DAYS) * 864e5);
}
const getInvite = token => db.prepare('SELECT * FROM invites WHERE token=? AND expires>?').get(token, now()) || null;
// Usa el enlace una sola vez: crea la cuenta (o cambia la contraseña) y lo borra. Devuelve { acc } o { code, error }.
function acceptInvite(token, b) {
  const inv = getInvite(token);
  if (!inv) return { code: 404, error: 'Este enlace ya se ha usado o ha caducado. Pide uno nuevo.' };
  const pw = String(b.pass || '');
  if (pw.length < 8 || pw.length > 200) return { code: 400, error: 'La contraseña debe tener al menos 8 caracteres' };
  if (inv.kind === 'reset') return tx(() => {
    db.prepare('UPDATE accounts SET pass=?,sv=sv+1 WHERE id=?').run(hashPassword(pw), inv.account);
    db.prepare('DELETE FROM invites WHERE token=?').run(token);
    return { acc: accountById(inv.account) };
  });
  const user = String(b.user || '').trim().toLowerCase();
  if (!USER_RE.test(user)) return { code: 400, error: 'El usuario debe tener de 3 a 30 letras o números, sin espacios, eñes ni tildes' };
  if (user === APP_USER.toLowerCase() || db.prepare('SELECT 1 FROM accounts WHERE user=?').get(user)) return { code: 409, error: 'Ese usuario ya está cogido. Prueba con otro.' };
  return tx(() => {
    const id = 'a' + crypto.randomBytes(9).toString('hex');
    db.prepare('INSERT INTO accounts(id,user,label,pass,admin,created) VALUES(?,?,?,?,0,?)').run(id, user, inv.label, hashPassword(pw), now());
    seedShared(id);
    db.prepare('DELETE FROM invites WHERE token=?').run(token);
    return { acc: accountById(id) };
  });
}
function adminInfo() {
  db.prepare('DELETE FROM invites WHERE expires<=?').run(now());
  return { accounts: db.prepare('SELECT id,user,label,created FROM accounts WHERE admin=0 ORDER BY created').all(), invites: db.prepare('SELECT token,kind,label,account,expires FROM invites ORDER BY created DESC').all() };
}
async function adminApi(req, res, p, m) {
  let mm;
  if (p === '/api/admin/accounts' && m === 'GET') return send(res, 200, adminInfo());
  if (p === '/api/admin/invites' && m === 'POST') {
    const b = await readJson(req);
    if (db.prepare("SELECT COUNT(*) n FROM invites WHERE kind='invite' AND expires>?").get(now()).n >= 50) return send(res, 400, { error: 'Hay demasiadas invitaciones sin usar. Anula alguna.' });
    createInvite('invite', String(b.label || '').trim().slice(0, 40), null);
    return send(res, 200, adminInfo());
  }
  if ((mm = /^\/api\/admin\/invites\/([\w-]{1,64})$/.exec(p)) && m === 'DELETE') {
    db.prepare('DELETE FROM invites WHERE token=?').run(mm[1]);
    return send(res, 200, adminInfo());
  }
  if ((mm = /^\/api\/admin\/accounts\/(\w{1,40})(\/reset)?$/.exec(p))) {
    const acc = accountById(mm[1]);
    if (!acc || acc.admin) return send(res, 404, { error: 'No existe esa cuenta' });
    if (mm[2] && m === 'POST') {
      db.prepare('DELETE FROM invites WHERE account=?').run(acc.id);
      createInvite('reset', acc.label, acc.id);
      return send(res, 200, adminInfo());
    }
    if (!mm[2] && m === 'DELETE') {
      tx(() => {
        for (const x of profilesOf(acc.id)) deleteProfile(x.id);
        for (const k of SHARED_KEYS) db.prepare('DELETE FROM shared WHERE k=?').run(sharedKey(acc.id, k));
        db.prepare('DELETE FROM kv WHERE k=?').run(revKey(acc.id));
        db.prepare('DELETE FROM invites WHERE account=?').run(acc.id);
        db.prepare('DELETE FROM accounts WHERE id=?').run(acc.id);
      });
      return send(res, 200, adminInfo());
    }
  }
  return send(res, 404, { error: 'not_found' });
}

// ---------- Rutas ----------
async function api(req, res, p) {
  const m = req.method;
  if (p === '/api/login' && m === 'POST') {
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    if (tooMany(ip)) return send(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
    const b = await readJson(req);
    const acc = login(b.user, String(b.pass || ''));
    if (acc) {
      attempts.delete(ip);
      return send(res, 200, { ok: true }, { 'Set-Cookie': makeCookie(acc) });
    }
    attempts.get(ip).push(now());
    return send(res, 401, { error: 'Usuario o contraseña incorrectos' });
  }
  if (p === '/api/logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  if (p === '/api/health') return send(res, 200, { ok: true });
  let mm;
  if ((mm = /^\/api\/invite\/([\w-]{1,64})$/.exec(p))) {
    if (m === 'GET') {
      const inv = getInvite(mm[1]);
      if (!inv) return send(res, 404, { error: 'Este enlace ya se ha usado o ha caducado. Pide uno nuevo.' });
      return send(res, 200, { kind: inv.kind, label: inv.label, user: inv.account ? accountById(inv.account).user : '' });
    }
    if (m === 'POST') {
      const x = acceptInvite(mm[1], await readJson(req));
      return x.acc ? send(res, 200, { ok: true }, { 'Set-Cookie': makeCookie(x.acc) }) : send(res, x.code, { error: x.error });
    }
  }
  const acc = authed(req);
  if (!acc) return send(res, 401, { error: 'login' });
  // Una pestaña abierta con otra cuenta no debe leer ni escribir en esta.
  if (req.headers['x-account'] && req.headers['x-account'] !== acc.id) return send(res, 409, { error: 'account' });
  // Solo el administrador: cuentas, actualizar la app, cambiar el catálogo común y la IA (la paga él).
  if (!acc.admin && (/^\/api\/(admin\/|update$|merca\/(sync|import)$|estimate$)/.test(p))) return send(res, 403, { error: 'Solo el administrador puede hacer esto' });
  if (p.startsWith('/api/admin/')) return adminApi(req, res, p, m);

  if (p === '/api/state' && m === 'GET') return send(res, 200, fullState(acc));
  if (p === '/api/password' && m === 'POST') {
    const b = await readJson(req);
    if (!checkPassword(acc, String(b.old || ''))) return send(res, 403, { error: 'La contraseña actual no es correcta' });
    const nw = String(b.new || '');
    if (nw.length < 8) return send(res, 400, { error: 'La nueva contraseña debe tener al menos 8 caracteres' });
    if (acc.id === ADMIN) kvSet('password', hashPassword(nw)); else db.prepare('UPDATE accounts SET pass=? WHERE id=?').run(hashPassword(nw), acc.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/merca/status' && m === 'GET') return send(res, 200, { ...MERCA.status(), news: MERCA.news() });
  if (p === '/api/merca/sync' && m === 'POST') { MERCA.sync(); return send(res, 200, MERCA.status()); }
  if (p === '/api/merca/search' && m === 'GET') return send(res, 200, { items: MERCA.search(new URL(req.url, 'http://x').searchParams.get('q') || '') });
  if (p === '/api/merca/match' && m === 'POST') { const b = await readJson(req); return send(res, 200, MERCA.match(Array.isArray(b.items) ? b.items : [], sharedGet(acc.id, 'mercamap') || {}, b.mode === 'lowcost' ? 'lowcost' : 'normal', Number(b.budget) || 0)); }
  if (p === '/api/merca/import' && m === 'POST') {
    const text = await readText(req, 20e6);
    try { return send(res, 200, MERCA.importCsv(text)); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/update' && m === 'GET') return send(res, 200, await updateInfo());
  if (p === '/api/update' && m === 'POST') {
    fs.writeFileSync(path.join(DATA_DIR, 'update-request'), String(now()));
    return send(res, 200, await updateInfo());
  }
  if (p === '/api/rev' && m === 'GET') return send(res, 200, { rev: rev(acc.id) });

  if ((mm = /^\/api\/profiles\/([\w-]{1,40})$/.exec(p))) {
    const id = mm[1], mine = ownsProfile(acc.id, id);
    if (!mine && (m !== 'PUT' || db.prepare('SELECT 1 FROM profiles WHERE id=?').get(id))) return send(res, 404, { error: 'not_found' });
    if (m === 'PUT') {
      const b = await readJson(req); delete b.id;
      db.prepare('INSERT INTO profiles(id,data,updated,account) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').run(id, JSON.stringify(b), now(), acc.id);
      bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
    }
    if (m === 'DELETE') {
      deleteProfile(id);
      bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
    }
  }
  if ((mm = /^\/api\/docs\/([\w-]{1,40})\/(\w+)\/([^/]+)$/.exec(p))) {
    const [, prof, col, id] = mm;
    if (!COLS.has(col) || !ID_RE.test(id)) return send(res, 400, { error: 'bad' });
    if (!ownsProfile(acc.id, prof)) return send(res, 404, { error: 'not_found' });
    if (m === 'PUT') {
      const b = await readJson(req);
      db.prepare('INSERT INTO docs(profile,col,id,data,updated) VALUES(?,?,?,?,?) ON CONFLICT(profile,col,id) DO UPDATE SET data=excluded.data,updated=excluded.updated').run(prof, col, id, JSON.stringify(b), now());
      bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
    }
    if (m === 'DELETE') {
      db.prepare('DELETE FROM docs WHERE profile=? AND col=? AND id=?').run(prof, col, id);
      bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
    }
  }
  if ((mm = /^\/api\/shared\/(\w+)$/.exec(p)) && m === 'PUT') {
    const k = mm[1]; if (!SHARED_KEYS.includes(k)) return send(res, 400, { error: 'bad' });
    const b = await readJson(req);
    db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(b), now(), sharedKey(acc.id, k));
    bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
  }
  if ((mm = /^\/api\/shared\/(\w+)\/reset$/.exec(p)) && m === 'POST') {
    const k = mm[1]; if (!DEFAULTS[k]) return send(res, 400, { error: 'bad' });
    db.prepare('UPDATE shared SET data=?,updated=? WHERE k=?').run(JSON.stringify(DEFAULTS[k]), now(), sharedKey(acc.id, k));
    bump(acc.id); return send(res, 200, { ok: true, rev: rev(acc.id) });
  }
  if (p === '/api/push/subscribe' && m === 'POST') {
    const b = await readJson(req);
    if (!b.sub || !/^https:\/\//.test(b.sub.endpoint) || !b.profile) return send(res, 400, { error: 'bad' });
    if (!ownsProfile(acc.id, b.profile)) return send(res, 404, { error: 'not_found' });
    db.prepare('INSERT INTO push_subs(endpoint,profile,data) VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET profile=excluded.profile,data=excluded.data').run(b.sub.endpoint, b.profile, JSON.stringify(b.sub));
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/unsubscribe' && m === 'POST') {
    const b = await readJson(req);
    db.prepare('DELETE FROM push_subs WHERE endpoint=? AND profile IN (SELECT id FROM profiles WHERE account=?)').run(String(b.endpoint || ''), acc.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/test' && m === 'POST') {
    const b = await readJson(req);
    if (!ownsProfile(acc.id, b.profile)) return send(res, 404, { error: 'not_found' });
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
function buildReminder(p, r, t, acc = ADMIN) {
  const sched = Array.isArray(p.schedule) && p.schedule.length === 7 ? p.schedule : DEF_SCHED[p.days || 4];
  const today = sched[t.dow];
  const routines = sharedGet(acc, 'routines') || {};
  const quotes = sharedGet(acc, 'quotes') || [];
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
      const meals = sharedGet(acc, 'meals') || [];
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
async function remind(p, t, acc) {
  for (const r of p.reminders || []) {
    if (!r.on || r.time !== t.hm) continue;
    if (Array.isArray(r.days) && r.days.length && !r.days.includes(t.dow)) continue;
    const key = `${p.id}|${r.id}|${t.date}|${t.hm}`;
    if (db.prepare('SELECT 1 FROM sent_log WHERE k=?').get(key)) continue;
    db.prepare('INSERT INTO sent_log(k,at) VALUES(?,?)').run(key, now());
    const payload = buildReminder(p, r, t, acc);
    if (payload) await pushTo(p.id, { ...payload, tag: r.id });
  }
}
async function tick() {
  const t = localNow();
  for (const row of db.prepare('SELECT id,data,account FROM profiles').all()) {
    // Un perfil con datos raros no debe dejar sin avisos a los demás.
    try { await remind({ ...JSON.parse(row.data), id: row.id }, t, row.account); } catch (e) { console.error('[plan-sg] aviso', row.id, e.message); }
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
