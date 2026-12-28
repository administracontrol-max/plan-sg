'use strict';
// Cuentas e invitaciones: los datos que ya había pasan al administrador y cada cuenta solo ve lo suyo.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const DEFAULTS = require('../server/defaults.json');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plansg-a-'));
process.env.APP_PASSWORD = 'secreto';
process.env.COOKIE_SECURE = '0';
process.env.ANTHROPIC_API_KEY = 'clave-de-prueba';
// Base de datos como la de antes de las cuentas, con dos personas.
{
  const old = new DatabaseSync(path.join(process.env.DATA_DIR, 'plan.db'));
  old.exec(`CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE profiles(id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE docs(profile TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(profile,col,id));
    CREATE TABLE shared(k TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
    INSERT INTO kv VALUES('secret','s3creto'),('quotes_v2','1');
    INSERT INTO profiles VALUES('p1','{"name":"Uno"}',1),('p2','{"name":"Dos"}',1);
    INSERT INTO docs VALUES('p1','weights','2026-12-01','{"date":"2026-12-01","kg":80}',1);
    INSERT INTO shared VALUES('quotes','["La mía"]',1);`);
  old.close();
}
const { server, db, tick, localNow } = require('../server/server.js');

let base;
const as = (cookie = '') => async (method, p, body, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const anon = as();
let admin, ana, luis;
test.before(() => new Promise(res => server.listen(0, () => { base = `http://localhost:${server.address().port}`; res(); })));
test.after(() => { server.close(); setTimeout(() => process.exit(0), 50); });

const invite = async label => (await admin('POST', '/api/admin/invites', { label })).json.invites.find(i => i.label === label).token;
const join = async (label, user, pass) => { const r = await anon('POST', '/api/invite/' + await invite(label), { user, pass }); assert.equal(r.status, 200); return as(r.cookie); };

test('la sesión y los datos de antes siguen valiendo y son del administrador', async () => {
  const exp = String(Date.now() + 864e5);
  const oldCookie = `sid=${exp}.${crypto.createHmac('sha256', 's3creto').update(exp).digest('base64url')}`;
  const s = (await as(oldCookie)('GET', '/api/state')).json;
  assert.deepEqual(s.profiles.map(p => p.name), ['Uno', 'Dos']);
  assert.equal(s.docs.p1.weights['2026-12-01'].kg, 80);
  assert.deepEqual(s.shared.quotes, ['La mía']);
  assert.equal(s.account.admin, true);
  assert.equal((await as(oldCookie.slice(0, -2) + 'xx')('GET', '/api/state')).status, 401);
  const r = await anon('POST', '/api/login', { user: 'casa', pass: 'secreto' });
  assert.equal(r.status, 200);
  admin = as(r.cookie);
});
test('invitación: valida los datos, sirve una sola vez y crea un panel vacío', async () => {
  const t = await invite('Ana');
  assert.deepEqual((await anon('GET', '/api/invite/' + t)).json, { kind: 'invite', label: 'Ana', user: '' });
  assert.equal((await anon('POST', '/api/invite/' + t, { user: 'ana', pass: 'corta' })).status, 400);
  assert.equal((await anon('POST', '/api/invite/' + t, { user: 'ana maría', pass: 'clave-de-ana' })).status, 400);
  assert.equal((await anon('POST', '/api/invite/' + t, { user: 'CASA', pass: 'clave-de-ana' })).status, 409);
  const r = await anon('POST', '/api/invite/' + t, { user: 'Ana', pass: 'clave-de-ana' });
  assert.equal(r.status, 200); ana = as(r.cookie);
  assert.equal((await anon('POST', '/api/invite/' + t, { user: 'otra', pass: 'clave-de-otra' })).status, 404);
  const s = (await ana('GET', '/api/state')).json;
  assert.deepEqual([s.profiles, s.docs, s.account.admin, s.account.user, s.ai], [[], {}, false, 'ana', false]);
  assert.deepEqual(s.shared.meals, DEFAULTS.meals);
  luis = await join('Luis', 'luis', 'clave-de-luis');
  assert.equal((await anon('POST', '/api/invite/' + await invite('Copia'), { user: 'ana', pass: 'clave-de-otra' })).status, 409);
  assert.equal((await anon('POST', '/api/login', { user: 'ANA ', pass: 'clave-de-ana' })).status, 200);
  assert.equal((await anon('POST', '/api/login', { user: 'ana', pass: 'secreto' })).status, 401);
});
test('invitación caducada o anulada', async () => {
  const t = await invite('Tarde');
  db.prepare('UPDATE invites SET expires=1 WHERE token=?').run(t);
  assert.equal((await anon('GET', '/api/invite/' + t)).status, 404);
  assert.equal((await anon('POST', '/api/invite/' + t, { user: 'tarde', pass: 'clave-tarde' })).status, 404);
  const u = await invite('Anulada');
  assert.equal((await admin('DELETE', '/api/admin/invites/' + u)).status, 200);
  assert.equal((await anon('POST', '/api/invite/' + u, { user: 'anulada', pass: 'clave-anulada' })).status, 404);
});
test('nadie lee ni cambia los datos de otra cuenta', async () => {
  assert.equal((await ana('PUT', '/api/profiles/pa', { name: 'Ana', account: 'admin' })).status, 200);
  assert.equal((await ana('PUT', '/api/docs/pa/weights/2026-12-02', { kg: 60 })).status, 200);
  for (const who of [ana, luis]) for (const id of ['p1', 'p2']) {
    assert.equal((await who('PUT', '/api/profiles/' + id, { name: 'X' })).status, 404);
    assert.equal((await who('DELETE', '/api/profiles/' + id)).status, 404);
    assert.equal((await who('PUT', `/api/docs/${id}/weights/2026-12-01`, { kg: 1 })).status, 404);
    assert.equal((await who('DELETE', `/api/docs/${id}/weights/2026-12-01`)).status, 404);
    assert.equal((await who('POST', '/api/push/test', { profile: id })).status, 404);
    assert.equal((await who('POST', '/api/push/subscribe', { profile: id, sub: { endpoint: 'https://x.test/1' } })).status, 404);
  }
  assert.equal((await admin('PUT', '/api/docs/pa/weights/2026-12-02', { kg: 1 })).status, 404);
  const before = (await luis('GET', '/api/rev')).json.rev;
  await ana('PUT', '/api/shared/shop', { checked: { pan: true }, manual: [] });
  await ana('PUT', '/api/shared/quotes', ['De Ana']);
  assert.equal((await luis('GET', '/api/rev')).json.rev, before);
  const sa = (await admin('GET', '/api/state')).json, sl = (await luis('GET', '/api/state')).json, sn = (await ana('GET', '/api/state')).json;
  assert.deepEqual(sa.profiles.map(p => p.name), ['Uno', 'Dos']);
  assert.equal(sa.docs.p1.weights['2026-12-01'].kg, 80); assert.equal(sa.docs.pa, undefined);
  assert.deepEqual([sa.shared.quotes, sa.shared.shop.checked], [['La mía'], {}]);
  assert.deepEqual([sl.profiles, sl.docs, sl.shared.shop.checked], [[], {}, {}]);
  assert.deepEqual([sn.profiles.map(p => p.name), sn.shared.quotes, sn.docs.pa.weights['2026-12-02'].kg], [['Ana'], ['De Ana'], 60]);
  await ana('POST', '/api/shared/quotes/reset');
  assert.deepEqual((await admin('GET', '/api/state')).json.shared.quotes, ['La mía']);
});
test('solo el administrador gestiona cuentas, actualiza y usa la IA', async () => {
  for (const [m, p] of [['GET', '/api/admin/accounts'], ['POST', '/api/admin/invites'], ['GET', '/api/update'], ['POST', '/api/update'], ['POST', '/api/merca/sync'], ['POST', '/api/merca/import'], ['POST', '/api/estimate']]) {
    assert.equal((await ana(m, p, m === 'POST' ? {} : undefined)).status, 403, p);
    assert.equal((await anon(m, p, m === 'POST' ? {} : undefined)).status, 401, p);
  }
  assert.ok(!fs.existsSync(path.join(process.env.DATA_DIR, 'update-request')));
  assert.equal((await admin('DELETE', '/api/admin/accounts/admin')).status, 404);
});
test('una pestaña de otra cuenta no escribe en esta', async () => {
  assert.equal((await ana('PUT', '/api/shared/quotes', ['Mal'], { 'X-Account': 'admin' })).status, 409);
});
test('un perfil con datos raros no deja sin avisos a los demás', async () => {
  const t = localNow();
  await luis('PUT', '/api/profiles/pl', { name: 'Luis', reminders: 5 });
  await ana('PUT', '/api/profiles/pz', { name: 'Z', reminders: [{ id: 'r1', type: 'agua', time: t.hm, on: true }, { id: 'r2', type: 'agua', time: localNow().hm, on: true }] });
  await tick();
  if (localNow().hm === t.hm) assert.equal(db.prepare("SELECT COUNT(*) n FROM sent_log WHERE k LIKE 'pz|%'").get().n, 2);
});
test('contraseñas: cada uno cambia la suya y el administrador puede dar un enlace nuevo', async () => {
  assert.equal((await ana('POST', '/api/password', { old: 'clave-de-ana', new: 'clave-nueva-ana' })).status, 200);
  assert.equal((await anon('POST', '/api/login', { user: 'casa', pass: 'secreto' })).status, 200);
  const acc = (await admin('GET', '/api/admin/accounts')).json.accounts.find(a => a.user === 'ana');
  assert.equal(acc.pass, undefined);
  const inv = (await admin('POST', `/api/admin/accounts/${acc.id}/reset`)).json.invites.find(i => i.account === acc.id);
  assert.equal((await ana('GET', '/api/state')).status, 200);
  const r = await anon('POST', '/api/invite/' + inv.token, { pass: 'clave-tercera' });
  assert.equal(r.status, 200);
  assert.equal((await ana('GET', '/api/state')).status, 401); // las sesiones anteriores se cierran
  ana = as(r.cookie);
  assert.equal((await ana('GET', '/api/state')).json.profiles.length, 2);
  assert.equal((await anon('POST', '/api/login', { user: 'ana', pass: 'clave-nueva-ana' })).status, 401);
});
test('dar de baja borra solo los datos de esa cuenta', async () => {
  const acc = (await admin('GET', '/api/admin/accounts')).json.accounts.find(a => a.user === 'ana');
  assert.equal((await admin('DELETE', '/api/admin/accounts/' + acc.id)).status, 200);
  assert.equal((await ana('GET', '/api/state')).status, 401);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM docs WHERE profile='pa'").get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM shared WHERE k LIKE ?').get(acc.id + '/%').n, 0);
  assert.equal((await admin('GET', '/api/state')).json.profiles.length, 2);
  assert.equal((await luis('GET', '/api/state')).json.profiles.length, 1);
});
