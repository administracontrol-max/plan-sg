'use strict';
// Pruebas de la API: login, perfiles, datos, compartidos y recordatorios.
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plansg-'));
process.env.APP_PASSWORD = 'secreto';
process.env.COOKIE_SECURE = '0';
const { server, buildReminder } = require('../server/server.js');

let base, cookie = '';
const call = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
};
test.before(() => new Promise(res => server.listen(0, () => { base = `http://localhost:${server.address().port}`; res(); })));
test.after(() => { server.close(); setTimeout(() => process.exit(0), 50); });

test('sin sesión no hay datos', async () => {
  assert.equal((await call('GET', '/api/state')).status, 401);
});
test('login incorrecto y correcto', async () => {
  assert.equal((await call('POST', '/api/login', { user: 'casa', pass: 'no' })).status, 401);
  const r = await call('POST', '/api/login', { user: 'Casa', pass: 'secreto' });
  assert.equal(r.status, 200);
  cookie = r.headers.get('set-cookie').split(';')[0];
});
test('perfil, documentos y estado', async () => {
  assert.equal((await call('PUT', '/api/profiles/p1', { name: 'Sergio', start: 85, goal: 78, schedule: ['d1','d2','rest','d3','d4','swim','rest'] })).status, 200);
  assert.equal((await call('PUT', '/api/docs/p1/weights/2026-12-07', { date: '2026-12-07', kg: 84.5 })).status, 200);
  assert.equal((await call('PUT', '/api/docs/p1/hack/x', {})).status, 400);
  const s = (await call('GET', '/api/state')).json;
  assert.equal(s.profiles[0].name, 'Sergio');
  assert.equal(s.docs.p1.weights['2026-12-07'].kg, 84.5);
  assert.ok(s.shared.routines.d1 && s.shared.meals.length === 5 && s.vapid);
  assert.equal((await call('DELETE', '/api/docs/p1/weights/2026-12-07')).status, 200);
  assert.deepEqual((await call('GET', '/api/state')).json.docs, {});
});
test('compartidos: guardar y restaurar', async () => {
  await call('PUT', '/api/shared/quotes', ['Hola']);
  assert.deepEqual((await call('GET', '/api/state')).json.shared.quotes, ['Hola']);
  await call('POST', '/api/shared/quotes/reset');
  assert.ok((await call('GET', '/api/state')).json.shared.quotes.length > 5);
});
test('cambiar contraseña', async () => {
  assert.equal((await call('POST', '/api/password', { old: 'mal', new: 'nuevaclave1' })).status, 403);
  assert.equal((await call('POST', '/api/password', { old: 'secreto', new: 'corta' })).status, 400);
  assert.equal((await call('POST', '/api/password', { old: 'secreto', new: 'nuevaclave1' })).status, 200);
  assert.equal((await call('POST', '/api/login', { user: 'casa', pass: 'secreto' })).status, 401);
  assert.equal((await call('POST', '/api/login', { user: 'casa', pass: 'nuevaclave1' })).status, 200);
});
test('recordatorios', () => {
  const p = { id: 'p1', name: 'Sergio', schedule: ['d1','d2','rest','d3','d4','swim','rest'] };
  const lunes = { date: '2026-12-07', hm: '17:30', dow: 0 };
  assert.match(buildReminder(p, { type: 'entreno' }, lunes).body, /Pecho/);
  assert.equal(buildReminder(p, { type: 'entreno' }, { ...lunes, dow: 2 }), null);
  assert.match(buildReminder(p, { type: 'comida', slot: 'com' }, lunes).title, /Comida/);
  assert.ok(buildReminder(p, { type: 'motivacion' }, lunes).body.length > 5);
});
test('botón de actualizar: deja el aviso para la VPS', async () => {
  let r = (await call('GET', '/api/update')).json;
  assert.equal(r.requested, false); assert.equal(r.watcher, false);
  r = (await call('POST', '/api/update')).json;
  assert.equal(r.requested, true);
  assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'update-request')));
});
