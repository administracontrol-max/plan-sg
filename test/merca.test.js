'use strict';
// Catálogo de Mercadona con un servidor falso: descarga, novedades, búsqueda y precio de la lista.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

let catalog = [
  { id: '1', display_name: 'Pan de molde integral', packaging: 'Paquete', price_instructions: { unit_price: '1.35', bulk_price: '2.70', reference_format: 'kg', unit_size: 0.5, size_format: 'kg' } },
  { id: '2', display_name: 'Pechuga de pollo fileteada', packaging: 'Bandeja', price_instructions: { unit_price: '4.10', bulk_price: '6.83', reference_format: 'kg', unit_size: 0.6, size_format: 'kg' } },
  { id: '3', display_name: 'Plátano de Canarias', packaging: 'Pieza', price_instructions: { unit_price: '0.45', bulk_price: '2.25', reference_format: 'kg', unit_size: 0.2, size_format: 'kg', approx_size: true } },
  { id: '4', display_name: 'Postre lácteo natural +Proteínas', packaging: 'Pack-4', price_instructions: { unit_price: '2.20', bulk_price: '4.58', reference_format: 'kg', unit_size: 0.48, size_format: 'kg', total_units: 4 } },
];
const fake = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/postal-codes/actions/change-pc/') { res.writeHead(200, { 'x-customer-wh': 'svq1' }); return res.end('{}'); }
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname === '/api/categories/') return res.end(JSON.stringify({ results: [{ id: 1, name: 'Todo', categories: [{ id: 10, name: 'Sub' }] }] }));
  if (u.pathname === '/api/categories/10/') { assert.equal(u.searchParams.get('wh'), 'svq1'); return res.end(JSON.stringify({ id: 10, name: 'Panadería Carne Fruta Postres', categories: [{ id: 100, name: 'Grupo', products: catalog }] })); }
  res.writeHead(404); res.end('{}');
});
let base, cookie = '', M;
const call = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: typeof body === 'string' ? body : body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
};
test.before(() => new Promise(res => fake.listen(0, () => {
  process.env.MERCA_BASE = `http://localhost:${fake.address().port}`;
  process.env.MERCA_PAUSE_MS = '0';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'plansg-m-'));
  process.env.APP_PASSWORD = 'secreto'; process.env.COOKIE_SECURE = '0';
  const { server, MERCA } = require('../server/server.js'); M = MERCA;
  server.listen(0, async () => {
    base = `http://localhost:${server.address().port}`;
    const r = await call('POST', '/api/login', { user: 'casa', pass: 'secreto' }); cookie = r.headers.get('set-cookie').split(';')[0]; res();
  });
})));
test.after(() => setTimeout(() => process.exit(0), 50));

test('descarga el catálogo y calcula la compra', async () => {
  let s = await M.sync();
  assert.equal(s.ok, true); assert.equal(s.total, 4); assert.equal(s.news, 0);
  const found = (await call('GET', '/api/merca/search?q=platano')).json.items;
  assert.equal(found[0].n, 'Plátano de Canarias');
  const m = (await call('POST', '/api/merca/match', { items: [{ n: 'Pan integral', u: 'g', q: 700 }, { n: 'Pechuga de pollo', u: 'g', q: 1000 }, { n: 'Plátano', u: 'ud', q: 5 }, { n: 'Yogur +Proteínas', u: 'ud', q: 6 }, { n: 'Unicornio', u: 'g', q: 5 }] })).json.items;
  assert.equal(m[0].prod.id, '1'); assert.deepEqual(m[0].cost, { packs: 2, eur: 2.7 });
  assert.equal(m[1].prod.id, '2'); assert.equal(m[1].cost.packs, 2);
  assert.equal(m[2].prod.id, '3'); assert.equal(m[2].cost.packs, 5);
  assert.equal(m[3].prod.id, '4'); assert.equal(m[3].cost.packs, 2);
  assert.equal(m[4].prod, null);
  // el mes siguiente: un producto nuevo, uno retirado y un cambio de precio
  catalog = catalog.slice(1).concat([{ id: '5', display_name: 'Kéfir natural', packaging: 'Botella', price_instructions: { unit_price: '1.60', bulk_price: '3.20', reference_format: 'L', unit_size: 0.5, size_format: 'l' } }]);
  catalog[0] = { ...catalog[0], price_instructions: { ...catalog[0].price_instructions, unit_price: '4.30' } };
  s = await M.sync();
  assert.equal(s.total, 4); assert.equal(s.news, 1); assert.equal(s.gone, 1); assert.equal(s.changed, 1);
  const st = (await call('GET', '/api/merca/status')).json;
  assert.equal(st.news[0].n, 'Kéfir natural');
  assert.equal((await call('PUT', '/api/shared/mercamap', { 'Pan integral': 'none' })).status, 200);
  const m2 = (await call('POST', '/api/merca/match', { items: [{ n: 'Pan integral', u: 'g', q: 100 }] })).json.items;
  assert.equal(m2[0].prod, null); assert.equal(m2[0].manual, true);
});
test('importa el CSV, puntúa la salud y ajusta al presupuesto', async () => {
  const csv = '﻿id;nombre;marca;categoria;subcategoria;seccion;formato;precio_unidad;precio_referencia;unidad_referencia;tamano;unidad_tamano;iva_pct;venta_granel;precio_bajado;precio_anterior;ean;origen;descripcion;ingredientes;alergenos;conservacion;modo_uso;foto;fotos_ficha;url\n' +
    '10;Leche semidesnatada Hacendado;Hacendado;Huevos, leche y mantequilla;Leche;Leche;Brick;0.95;0.95;L;1;l;4;;;;;;;"Leche semidesnatada";;;;f.jpg;;https://tienda.mercadona.es/product/10\n' +
    '11;Leche semidesnatada Premium;Otra;Huevos, leche y mantequilla;Leche;Leche;Brick;1.60;1.60;L;1;l;4;;;;;;;"Leche, azúcar, aroma, E-407";;;;f.jpg;;u\n' +
    '12;Chorizo extra;;Charcutería y quesos;Embutido;Embutido;Paquete;2;10;kg;0.2;kg;10;;;;;;;"Cerdo, sal, E-250, E-252, dextrosa";;;;;;u\n' +
    '13;Champú suave;;Cuidado del cabello;Champú;;Bote;2;2;L;1;l;21;;;;;;;;;;;;;u\n';
  const r = await call('POST', '/api/merca/import', csv);
  assert.equal(r.status, 200); assert.equal(r.json.total, 4);
  const s = (await call('GET', '/api/merca/search?q=chorizo')).json.items[0];
  assert.ok(s.health < 50 && /nitritos/.test(s.hnote));
  const items = [{ n: 'Leche semidesnatada', u: 'ml', q: 3000 }];
  const n = (await call('POST', '/api/merca/match', { items, mode: 'normal' })).json;
  assert.equal(n.items[0].prod.id, '10'); assert.equal(n.total, 2.85);
  const champ = (await call('POST', '/api/merca/match', { items: [{ n: 'Champú', u: 'ud', q: 1 }] })).json;
  assert.equal(champ.items[0].prod, null);
});
