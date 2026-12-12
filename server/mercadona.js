'use strict';
// Catálogo de Mercadona: una vez al mes se descargan los productos y precios de la tienda online
// (código postal configurable) y se guardan en la base de datos local. Peticiones de una en una y con pausa.
const BASE = process.env.MERCA_BASE || 'https://tienda.mercadona.es';
const CP = process.env.MERCADONA_CP || '37001';
const PAUSE = Number(process.env.MERCA_PAUSE_MS || 400);
const EVERY = 30 * 864e5;
const UA = 'Mozilla/5.0 (compatible; plan-sg/1.0)';

function setup(db, kvGet, kvSet) {
  db.exec(`CREATE TABLE IF NOT EXISTS merca(id TEXT PRIMARY KEY, name TEXT NOT NULL, norm TEXT NOT NULL, cat TEXT, pack TEXT,
    price REAL, bulk REAL, ref TEXT, size REAL, fmt TEXT, units REAL, approx INTEGER, thumb TEXT, first_seen INTEGER, last_seen INTEGER, prev_price REAL);`);
  let running = false;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const status = () => { const s = JSON.parse(kvGet('merca_last') || 'null') || {}; s.running = running; s.total = db.prepare('SELECT COUNT(*) n FROM merca').get().n; s.cp = CP; return s; };

  async function getJson(url) {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
        if (r.status === 404) return null;
        if (r.ok) return await r.json();
      } catch (e) { /* reintento */ }
      await sleep(2000 * (i + 1));
    }
    throw new Error('No se pudo leer ' + url.replace(BASE, ''));
  }
  async function warehouse() {
    for (const method of ['PUT', 'POST']) {
      try {
        const r = await fetch(BASE + '/api/postal-codes/actions/change-pc/', { method, headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ new_postal_code: CP }) });
        const wh = r.headers.get('x-customer-wh');
        if (wh) return wh;
      } catch (e) { /* sin almacén: precios generales */ }
    }
    return '';
  }

  async function sync() {
    if (running) return status();
    running = true;
    const started = Date.now();
    try {
      const wh = await warehouse();
      const q = '?lang=es' + (wh ? '&wh=' + encodeURIComponent(wh) : '');
      const root = await getJson(BASE + '/api/categories/' + q);
      const subs = [];
      for (const c of (root && root.results) || []) for (const s of c.categories || []) subs.push(s.id);
      if (!subs.length) throw new Error('Mercadona no devolvió categorías');
      const firstSync = db.prepare('SELECT COUNT(*) n FROM merca').get().n === 0;
      const up = db.prepare(`INSERT INTO merca(id,name,norm,cat,pack,price,bulk,ref,size,fmt,units,approx,thumb,first_seen,last_seen,prev_price)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,norm=excluded.norm,cat=excluded.cat,pack=excluded.pack,
          prev_price=CASE WHEN merca.price<>excluded.price THEN merca.price ELSE merca.prev_price END,
          price=excluded.price,bulk=excluded.bulk,ref=excluded.ref,size=excluded.size,fmt=excluded.fmt,units=excluded.units,approx=excluded.approx,thumb=excluded.thumb,last_seen=excluded.last_seen`);
      let seen = 0;
      for (const id of subs) {
        await sleep(PAUSE);
        const d = await getJson(BASE + '/api/categories/' + id + '/' + q);
        if (!d) continue;
        for (const g of d.categories || []) for (const p of g.products || []) {
          const pi = p.price_instructions || {};
          const name = String(p.display_name || '').trim(); if (!p.id || !name) continue;
          up.run(String(p.id), name, norm(name), d.name + (g.name && g.name !== d.name ? ' · ' + g.name : ''), p.packaging || '',
            num(pi.unit_price), num(pi.bulk_price), pi.reference_format || '', num(pi.unit_size), (pi.size_format || '').toLowerCase(), num(pi.total_units),
            pi.approx_size ? 1 : 0, p.thumbnail || '', firstSync ? 0 : started, started);
          seen++;
        }
      }
      const gone = db.prepare('SELECT COUNT(*) n FROM merca WHERE last_seen<?').get(started).n;
      db.prepare('DELETE FROM merca WHERE last_seen<?').run(started);
      const news = db.prepare('SELECT COUNT(*) n FROM merca WHERE first_seen=?').get(started).n;
      const changed = db.prepare('SELECT COUNT(*) n FROM merca WHERE prev_price IS NOT NULL AND last_seen=?').get(started).n;
      kvSet('merca_last', JSON.stringify({ at: started, ok: true, seen, news, gone, changed, wh }));
      console.log(`[plan-sg] Mercadona: ${seen} productos, ${news} nuevos, ${gone} retirados (almacén ${wh || '-'})`);
    } catch (e) {
      const prev = JSON.parse(kvGet('merca_last') || 'null') || {};
      kvSet('merca_last', JSON.stringify({ ...prev, tried: started, ok: false, err: e.message }));
      console.error('[plan-sg] Mercadona', e.message);
    } finally { running = false; }
    return status();
  }

  function due() {
    const s = JSON.parse(kvGet('merca_last') || 'null');
    if (!s) return true;
    if (s.ok === false && s.tried && Date.now() - s.tried < 864e5) return false; // si falla, reintenta al día siguiente
    return !s.at || Date.now() - s.at > EVERY;
  }
  function schedule() {
    if (process.env.MERCADONA === '0') return;
    const check = () => { if (due()) sync(); };
    setTimeout(check, 3 * 60e3);
    setInterval(check, 6 * 3600e3);
  }

  const row = r => r && ({ id: r.id, n: r.name, cat: r.cat, pack: r.pack, price: r.price, bulk: r.bulk, ref: r.ref, thumb: r.thumb, prev: r.prev_price, size: r.size, fmt: r.fmt, units: r.units, approx: !!r.approx });
  function search(qs, limit = 30) {
    const toks = tokens(qs); if (!toks.length) return [];
    const where = toks.map(() => 'norm LIKE ?').join(' AND ');
    return db.prepare(`SELECT * FROM merca WHERE ${where} ORDER BY length(name) LIMIT ?`).all(...toks.map(t => '%' + t + '%'), limit).map(row);
  }
  function news(limit = 80) {
    const s = JSON.parse(kvGet('merca_last') || 'null'); if (!s || !s.at) return [];
    return db.prepare('SELECT * FROM merca WHERE first_seen=? ORDER BY cat,name LIMIT ?').all(s.at, limit).map(row);
  }
  function best(name) {
    const toks = tokens(name); if (!toks.length) return null;
    const key = toks.slice().sort((a, b) => b.length - a.length)[0];
    const cands = db.prepare('SELECT * FROM merca WHERE norm LIKE ? LIMIT 800').all('%' + key.slice(0, Math.max(3, Math.min(6, key.length - 1))) + '%');
    let top = null, ts = 0;
    for (const c of cands) {
      const words = c.norm.split(' ');
      const hit = toks.filter(t => words.some(w => w.startsWith(t.slice(0, Math.max(4, t.length - 1))))).length;
      const sc = hit / toks.length - words.length * 0.01;
      if (hit && sc > ts) { ts = sc; top = c; }
    }
    return ts >= 0.45 ? top : null;
  }
  function cost(p, q, u) {
    if (!p || !p.price) return null;
    let need = null;
    if (u === 'g' || u === 'ml') need = q / 1000;
    else if (u === 'ud' && p.approx && (p.fmt === 'kg')) need = q * 0.18;
    if (need != null && (p.fmt === 'kg' || p.fmt === 'l') && p.size > 0) {
      const packs = Math.max(1, Math.ceil(need / p.size - 0.05));
      return { packs, eur: round2(packs * p.price) };
    }
    if (u === 'ud') { const packs = Math.max(1, Math.ceil(q / (p.units > 0 ? p.units : 1))); return { packs, eur: round2(packs * p.price) }; }
    return { packs: 1, eur: round2(p.price) };
  }
  function match(items, map) {
    return items.slice(0, 300).map(it => {
      const id = map && map[it.n];
      const p = id === 'none' ? null : id ? db.prepare('SELECT * FROM merca WHERE id=?').get(String(id)) : best(it.n);
      const r = row(p);
      return { n: it.n, u: it.u, q: it.q, manual: !!id, prod: r || null, cost: r ? cost(r, Number(it.q) || 0, it.u) : null };
    });
  }
  return { sync, status, schedule, search, news, match };
}
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const round2 = n => Math.round(n * 100) / 100;
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%+ ]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'en', 'y', 'tipo', 'al', 'a', 'sin', 'para', 'o', 'u', 'ud', 'uds']);
const tokens = s => norm(s).replace(/[%+]/g, ' ').split(' ').filter(t => t.length >= 2 && !STOP.has(t) && !/^\d+$/.test(t));
module.exports = { setup, norm, tokens };
