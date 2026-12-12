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
  for (const [c, t] of [['brand', 'TEXT'], ['url', 'TEXT'], ['ingr', 'TEXT'], ['health', 'INTEGER'], ['hnote', 'TEXT'], ['food', 'INTEGER']]) {
    try { db.exec(`ALTER TABLE merca ADD COLUMN ${c} ${t}`); } catch (e) { /* ya existe */ }
  }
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

  const row = r => r && ({ id: r.id, n: r.name, brand: r.brand || '', cat: r.cat, pack: r.pack, price: r.price, bulk: r.bulk, ref: r.ref, thumb: r.thumb, url: r.url || ('https://tienda.mercadona.es/product/' + r.id),
    prev: r.prev_price, size: r.size, fmt: r.fmt, units: r.units, approx: !!r.approx, health: r.health ?? healthOf(r).score, hnote: r.hnote ?? healthOf(r).notes.join(', '), ingr: r.ingr || '' });
  function search(qs, limit = 30) {
    const toks = tokens(qs); if (!toks.length) return [];
    const where = toks.map(() => 'norm LIKE ?').join(' AND ');
    return db.prepare(`SELECT * FROM merca WHERE ${where} ORDER BY length(name) LIMIT ?`).all(...toks.map(t => '%' + stem(t) + '%'), limit).map(row);
  }
  function news(limit = 80) {
    const s = JSON.parse(kvGet('merca_last') || 'null'); if (!s || !s.at) return [];
    return db.prepare('SELECT * FROM merca WHERE first_seen=? ORDER BY cat,name LIMIT ?').all(s.at, limit).map(row);
  }
  // Candidatos de un ingrediente: productos de alimentación cuyo nombre contiene todas sus palabras.
  let foodCache = null, foodAt = 0;
  function foods() {
    const rev = (JSON.parse(kvGet('merca_last') || 'null') || {}).at || 0;
    if (!foodCache || foodAt !== rev) { foodCache = db.prepare('SELECT * FROM merca WHERE COALESCE(food,1)=1').all().map(r => ({ r, words: r.norm.replace(/[%+]/g, ' ').split(' ').filter(Boolean) })); foodAt = rev; }
    return foodCache;
  }
  function candidates(name, limit = 12) {
    const h = HINTS[name] || {};
    const toks = tokens(h.q || name).map(stem); if (!toks.length) return [];
    const cat = h.cat ? new RegExp(h.cat, 'i') : null, not = h.not ? new RegExp(h.not, 'i') : null, pref = h.pref ? new RegExp(h.pref, 'i') : null;
    const out = [];
    for (const { r, words } of foods()) {
      if (!r.price) continue;
      if (cat && !cat.test(r.cat || '')) continue;
      if (not && not.test(r.name)) continue;
      let hit = 0; for (const t of toks) if (words.some(w => w.startsWith(t))) hit++;
      if (hit < toks.length) continue;
      const first = words[0].startsWith(toks[0]) ? 0.3 : 0;
      const brandW = r.brand ? norm(r.brand).split(' ').length : 0;
      out.push({ r, sc: first + (pref && pref.test(r.name) ? 0.5 : 0) - Math.max(0, words.length - brandW - toks.length) * 0.04 });
    }
    out.sort((a, b) => b.sc - a.sc || (a.r.bulk || 1e9) - (b.r.bulk || 1e9));
    return out.slice(0, limit);
  }
  function cost(p, q, u, gu) {
    if (!p || !p.price) return null;
    let need = null; const fmt = (p.fmt || '').toLowerCase();
    if (u === 'g' || u === 'ml') need = q / 1000;
    else if (u === 'ud' && fmt === 'ud' && p.size > 0) { const packs = Math.max(1, Math.ceil(q / p.size - 0.05)); return { packs, eur: round2(packs * p.price) }; }
    else if (u === 'ud' && gu > 0) need = q * gu / 1000;
    if (need != null && (fmt === 'kg' || fmt === 'l') && p.size > 0) {
      const packs = Math.max(1, Math.ceil(need / p.size - 0.05));
      return { packs, eur: round2(packs * p.price) };
    }
    if (u === 'ud') { const packs = Math.max(1, Math.ceil(q / (p.units > 0 ? p.units : 1))); return { packs, eur: round2(packs * p.price) }; }
    return { packs: 1, eur: round2(p.price) };
  }
  // mode: 'normal' (lo más sano a buen precio) o 'lowcost' (lo más barato que no sea «mejor evitar»).
  function pick(cands, it, mode) {
    const scored = cands.map(({ r, sc }) => ({ r, sc, c: cost(r, Number(it.q) || 0, it.u, Number(it.gu) || 0), h: r.health ?? healthOf(r).score })).filter(x => x.c);
    if (!scored.length) return { best: null, cheap: null };
    const ok = scored.filter(x => x.h >= 50); const pool = ok.length ? ok : scored;
    const top = Math.max(...pool.map(x => x.sc));
    const cheap = pool.filter(x => x.sc >= top - 0.35).sort((a, b) => a.c.eur - b.c.eur || b.sc - a.sc)[0];
    const healthy = pool.filter(x => x.sc >= top - 0.25).sort((a, b) => (b.h >= 75) - (a.h >= 75) || b.h - a.h || a.c.eur - b.c.eur)[0];
    return { best: mode === 'lowcost' ? cheap : healthy, cheap };
  }
  function match(items, map, mode = 'normal', budget = 0) {
    const res = items.slice(0, 300).map(it => {
      const id = map && map[it.n];
      if (id === 'none') return { n: it.n, u: it.u, q: it.q, manual: true, prod: null, cost: null };
      if (id) { const r = db.prepare('SELECT * FROM merca WHERE id=?').get(String(id)); return { n: it.n, u: it.u, q: it.q, manual: true, prod: row(r), cost: r ? cost(r, Number(it.q) || 0, it.u, Number(it.gu) || 0) : null }; }
      const { best, cheap } = pick(candidates(it.n), it, mode);
      return { n: it.n, u: it.u, q: it.q, manual: false, prod: best ? row(best.r) : null, cost: best ? best.c : null, review: !best || best.h < 50 || !!(HINTS[it.n] || {}).review || (!HINTS[it.n] && best.sc < 0.3), alt: cheap && best && cheap.r.id !== best.r.id ? { prod: row(cheap.r), cost: cheap.c } : null };
    });
    let total = round2(res.reduce((a, x) => a + (x.cost ? x.cost.eur : 0), 0));
    let swapped = 0;
    if (budget > 0 && total > budget) { // ajusta al presupuesto: cambia primero lo que más ahorra
      const opts = res.filter(x => x.alt).sort((a, b) => (b.cost.eur - b.alt.cost.eur) - (a.cost.eur - a.alt.cost.eur));
      for (const x of opts) { if (total <= budget) break; total = round2(total - x.cost.eur + x.alt.cost.eur); x.prod = x.alt.prod; x.cost = x.alt.cost; x.swapped = true; x.alt = null; swapped++; }
    }
    return { items: res, total, budget, swapped, fits: !budget || total <= budget };
  }
  // Importa el CSV del catálogo (separado por «;»): reemplaza el catálogo guardado.
  function importCsv(text) {
    const rows = parseCsv(text.replace(/^﻿/, ''));
    const head = rows.shift().map(h => h.trim());
    const ix = k => head.indexOf(k);
    const need = ['id', 'nombre', 'precio_unidad']; for (const k of need) if (ix(k) < 0) throw new Error('Falta la columna ' + k);
    const started = Date.now();
    const prev = new Map(db.prepare('SELECT id,first_seen,price FROM merca').all().map(r => [r.id, r]));
    const firstLoad = prev.size === 0;
    const ins = db.prepare(`INSERT OR REPLACE INTO merca(id,name,norm,cat,pack,price,bulk,ref,size,fmt,units,approx,thumb,first_seen,last_seen,prev_price,brand,url,ingr,health,hnote,food)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM merca');
      for (const c of rows) {
        const g = k => (ix(k) >= 0 ? (c[ix(k)] || '').trim() : '');
        const id = g('id'), name = g('nombre'); if (!id || !name) continue;
        const cat = [g('categoria'), g('subcategoria')].filter(Boolean).join(' · ');
        const price = num(g('precio_unidad'));
        const p0 = prev.get(id);
        const r = { name, cat, ingr: g('ingredientes') };
        const h = healthOf(r);
        ins.run(id, name, norm(name + ' ' + g('marca')), cat, g('formato'), price, num(g('precio_referencia')), g('unidad_referencia'), num(g('tamano')), (g('unidad_tamano') || '').toLowerCase(),
          null, g('venta_granel') ? 1 : 0, g('foto'), p0 ? p0.first_seen : (firstLoad ? 0 : started), started, p0 && p0.price !== price ? p0.price : num(g('precio_anterior')),
          g('marca'), g('url'), r.ingr, h.score, h.notes.join(', '), NONFOOD.test(g('categoria')) ? 0 : 1);
        n++;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    kvSet('merca_last', JSON.stringify({ at: started, ok: true, seen: n, news: firstLoad ? 0 : db.prepare('SELECT COUNT(*) n FROM merca WHERE first_seen=?').get(started).n, source: 'csv' }));
    foodCache = null;
    return status();
  }
  return { sync, status, schedule, search, news, match, candidates: (n) => candidates(n).map(x => row(x.r)), importCsv };
}
let HINTS = {}; try { HINTS = require('./merca-hints.json'); } catch (e) { }
const NONFOOD = /cuidado|limpieza|maquillaje|cabello|mascotas|fitoterapia|parafarmacia|beb[eé]/i;
// Nota de salud orientativa (0-100) según ingredientes y tipo de producto.
const BAD = [
  [/E-?25[0-2]\b|nitrito|nitrato/i, 'nitritos', 30], [/E-?62[1-5]\b|glutamato/i, 'potenciador del sabor', 10],
  [/aspartamo|E-?95[0-5]\b|acesulfamo|sucralosa|sacarina|ciclamato/i, 'edulcorantes artificiales', 15],
  [/palma|palmiste/i, 'aceite de palma', 20], [/hidrogenad/i, 'grasas hidrogenadas', 30],
  [/jarabe de (glucosa|fructosa|maiz|maíz)|glucosa-fructosa|dextrosa/i, 'jarabes de azúcar', 10],
  [/E-?1[0-8]\d\b|colorante/i, 'colorantes', 10], [/E-?32[01]\b/i, 'antioxidantes BHA/BHT', 15],
  [/E-?2[0-4]\d\b|conservador|conservante/i, 'conservantes', 8], [/E-?4[0-9]{2}\b|espesante|estabilizante|emulgente/i, 'espesantes', 4],
  [/(^|[,(:]\s*)az[uú]car/i, 'azúcar añadido', 10], [/aroma/i, 'aromas', 3],
];
const CATPEN = [[/caramelos|chocolate|bolleria|bollería|pasteler|galletas|bañad|relleno/i, 'dulce / bollería', 25], [/aperitivos/i, 'aperitivo', 20],
  [/pizzas|platos preparados/i, 'plato preparado', 15], [/bodega|cerveza|vino/i, 'alcohol', 25], [/refrescos/i, 'refresco', 15],
  [/embutido|fiambre|salchich|chorizo|salchich[oó]n|fuet/i, 'embutido', 15], [/helados/i, 'helado', 20]];
function healthOf(r) {
  const notes = []; let s = 100; const ing = r.ingr || '';
  if (ing) for (const [re, n, p] of BAD) if (re.test(ing)) { s -= p; notes.push(n); }
  for (const [re, n, p] of CATPEN) { if (re.test(r.name || '')) { s -= p; notes.push(n); } else if (re.test(r.cat || '') && !/100%|natural|sin az[uú]car/i.test(r.name || '')) { s -= Math.round(p / 2); notes.push(n); } }
  if (/light|0%|sin az[uú]car|zero/i.test(r.name || '') && !ing) s -= 5;
  const nE = (ing.match(/E-?\d{3}/gi) || []).length; if (nE > 3) { s -= (nE - 3) * 3; notes.push(nE + ' aditivos'); }
  return { score: Math.max(0, Math.min(100, s)), notes: [...new Set(notes)] };
}
function parseCsv(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"' && f === '') q = true; else if (ch === ';') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0]) rows.push(row); row = []; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const stem = t => (t.length > 4 && /es$/.test(t) && !/[aeiou]es$/.test(t) ? t.slice(0, -2) : t.length > 3 && /s$/.test(t) ? t.slice(0, -1) : t);
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const round2 = n => Math.round(n * 100) / 100;
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%+ ]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'en', 'y', 'tipo', 'al', 'a', 'sin', 'para', 'o', 'u', 'ud', 'uds']);
const tokens = s => norm(s).replace(/[%+]/g, ' ').split(' ').filter(t => t.length >= 2 && !STOP.has(t) && !/^\d+$/.test(t));
module.exports = { setup, norm, tokens, healthOf, parseCsv };
