// قسم المخزون: المنتجات (مربوطة بـ Shopify) + الباتشات بسعر شرائها + الخروج بالأقدم الأول (FIFO)
const settings = require('../settings');
const { db, log, cairoDay, round2, ledgerAdd, ledgerDelete } = require('./db');

const NONE = 'لا يوجد';
const label = (v) => v || NONE;
// «أسود، أبيض\nبيج» ← ['أسود','أبيض','بيج'] — «لا يوجد» أو فاضي = []
function normList(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[\n,،]+/);
  const out = [];
  for (let x of arr) { x = String(x).trim().slice(0, 40); if (x && x !== NONE && !out.includes(x)) out.push(x); }
  return out;
}
const parse = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const prodView = (p) => (p ? { ...p, sizes: parse(p.sizes), colors: parse(p.colors) } : null);
const getProduct = (id) => prodView(db.prepare('SELECT * FROM op_products WHERE id=?').get(id));

// ───── المنتجات ─────
function saveProduct(body, id = null) {
  const name = String(body.name || '').trim().slice(0, 120);
  if (!name) throw new Error('اكتب اسم المنتج');
  const sizes = normList(body.sizes), colors = normList(body.colors);
  const price = Number(body.sale_price);
  if (!(price >= 0)) throw new Error('سعر البيع: رقم');
  if (id) {
    const cur = getProduct(id);
    if (!cur) throw new Error('المنتج مش موجود');
    // مينفعش نشيل لون/مقاس عليه بضاعة
    const keep = db.prepare('SELECT color, size, SUM(qty) q FROM op_moves WHERE product_id=? GROUP BY color, size HAVING q<>0').all(id);
    for (const k of keep) {
      if (k.color && !colors.includes(k.color)) throw new Error(`اللون «${k.color}» عليه ${k.q} قطعة في المخزون — مينفعش يتشال`);
      if (k.size && !sizes.includes(k.size)) throw new Error(`المقاس «${k.size}» عليه ${k.q} قطعة في المخزون — مينفعش يتشال`);
      if (!k.color && colors.length) throw new Error(`فيه ${k.q} قطعة متسجلة من غير لون — مينفعش تضيف ألوان قبل ما تتنقل`);
      if (!k.size && sizes.length) throw new Error(`فيه ${k.q} قطعة متسجلة من غير مقاس — مينفعش تضيف مقاسات قبل ما تتنقل`);
    }
    db.prepare("UPDATE op_products SET name=?, sizes=?, colors=?, sale_price=?, active=?, updated_at=datetime('now') WHERE id=?")
      .run(name, JSON.stringify(sizes), JSON.stringify(colors), price, body.active === undefined ? cur.active : body.active ? 1 : 0, id);
    return getProduct(id);
  }
  if (db.prepare('SELECT 1 FROM op_products WHERE name=?').get(name)) throw new Error('فيه منتج بنفس الاسم');
  const nid = db.prepare('INSERT INTO op_products (name, sizes, colors, sale_price) VALUES (?,?,?,?)').run(name, JSON.stringify(sizes), JSON.stringify(colors), price).lastInsertRowid;
  return getProduct(nid);
}
function checkVariant(p, color, size) {
  color = String(color || '').trim(); size = String(size || '').trim();
  if (color === NONE) color = ''; if (size === NONE) size = '';
  if (p.colors.length ? !p.colors.includes(color) : color) throw new Error(`«${p.name}»: اللون «${label(color)}» مش من ألوانه`);
  if (p.sizes.length ? !p.sizes.includes(size) : size) throw new Error(`«${p.name}»: المقاس «${label(size)}» مش من مقاساته`);
  return { color, size };
}

// ───── الأرصدة ─────
const qtyOf = (pid, color, size) => db.prepare('SELECT COALESCE(SUM(qty),0) n FROM op_moves WHERE product_id=? AND color=? AND size=?').get(pid, color, size).n;
function stockList({ q = '', product_id = null } = {}) {
  const prods = db.prepare(`SELECT * FROM op_products ${product_id ? 'WHERE id=@pid' : ''} ORDER BY active DESC, name`).all(product_id ? { pid: Number(product_id) } : {}).map(prodView);
  const qty = new Map(db.prepare('SELECT product_id, color, size, SUM(qty) n, SUM(pending) pend FROM op_moves GROUP BY product_id, color, size').all().map((r) => [`${r.product_id}|${r.color}|${r.size}`, r]));
  const lots = new Map();
  for (const l of db.prepare('SELECT l.*, b.batch_no FROM op_lots l JOIN op_batches b ON b.id=l.batch_id WHERE l.remaining>0 ORDER BY l.id').all()) {
    const k = `${l.product_id}|${l.color}|${l.size}`;
    (lots.get(k) || lots.set(k, []).get(k)).push({ batch_no: l.batch_no, remaining: l.remaining, unit_cost: l.unit_cost });
  }
  const low = Number(settings.get('op_low_stock')) || 0;
  const needle = String(q).trim().toLowerCase();
  const out = [];
  let T = { qty: 0, value: 0, negative: 0, low: 0 };
  for (const p of prods) {
    const vars = [];
    const colors = p.colors.length ? p.colors : [''], sizes = p.sizes.length ? p.sizes : [''];
    const seen = new Set();
    const push = (color, size) => {
      const k = `${p.id}|${color}|${size}`;
      if (seen.has(k)) return; seen.add(k);
      const r = qty.get(k);
      const ls = lots.get(k) || [];
      const n = r?.n || 0;
      const value = round2(ls.reduce((a, l) => a + l.remaining * l.unit_cost, 0));
      vars.push({ color, size, qty: n, value, lots: ls, negative: n < 0, low: n >= 0 && n <= low && !!r });
    };
    for (const c of colors) for (const s of sizes) push(c, s);
    // أي رصيد على لون/مقاس اتشال من المنتج
    for (const k of qty.keys()) { const [pid, c, s] = k.split('|'); if (Number(pid) === p.id) push(c, s); }
    if (needle && !`${p.name} ${p.colors.join(' ')} ${p.sizes.join(' ')}`.toLowerCase().includes(needle)) continue;
    const tq = vars.reduce((a, v) => a + v.qty, 0), tv = round2(vars.reduce((a, v) => a + v.value, 0));
    T.qty += tq; T.value += tv; T.negative += vars.filter((v) => v.negative).length; T.low += vars.filter((v) => v.low).length;
    out.push({ ...p, variants: vars, qty: tq, value: tv });
  }
  T.value = round2(T.value);
  return { products: out, totals: T, low_limit: low };
}
// قيمة البضاعة اللي عندي = الموجود من كل باتش × سعر شرائه
const stockValue = () => round2(db.prepare('SELECT COALESCE(SUM(remaining*unit_cost),0) v FROM op_lots WHERE remaining>0').get().v);

// ───── الباتشات (إضافة مخزون) ─────
function addBatch(editor, { batch_no, opening, day, note, lines }) {
  const no = String(batch_no || '').trim().slice(0, 40);
  if (!no) throw new Error('اكتب رقم الباتش');
  if (db.prepare('SELECT 1 FROM op_batches WHERE batch_no=?').get(no)) throw new Error(`الباتش «${no}» متسجل قبل كده`);
  if (!Array.isArray(lines) || !lines.length) throw new Error('ضيف صنف واحد على الأقل');
  const d = /^\d{4}-\d\d-\d\d$/.test(day || '') ? day : cairoDay();
  const clean = lines.map((l, i) => {
    const p = getProduct(Number(l.product_id));
    if (!p) throw new Error(`سطر ${i + 1}: اختار المنتج`);
    const { color, size } = checkVariant(p, l.color, l.size);
    const qty = Math.round(Number(l.qty));
    if (!(qty > 0)) throw new Error(`سطر ${i + 1}: الكمية لازم تبقى أكبر من صفر`);
    const cost = Number(l.unit_cost);
    if (!(cost >= 0) || l.unit_cost === '' || l.unit_cost == null) throw new Error(`سطر ${i + 1}: اكتب سعر الشراء`);
    return { p, color, size, qty, cost: round2(cost) };
  });
  const total = round2(clean.reduce((a, l) => a + l.qty * l.cost, 0));
  const tx = db.transaction(() => {
    const bid = db.prepare('INSERT INTO op_batches (batch_no, opening, total, day, note, created_by) VALUES (?,?,?,?,?,?)').run(no, opening ? 1 : 0, total, d, note || null, editor?.id ?? null).lastInsertRowid;
    for (const l of clean) {
      const lid = db.prepare('INSERT INTO op_lots (batch_id, product_id, color, size, qty_in, unit_cost, remaining) VALUES (?,?,?,?,?,?,?)').run(bid, l.p.id, l.color, l.size, l.qty, l.cost, l.qty).lastInsertRowid;
      db.prepare('INSERT INTO op_moves (product_id, color, size, qty, lot_id, unit_cost, reason, ref_type, ref_id, user_id) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(l.p.id, l.color, l.size, l.qty, lid, l.cost, opening ? 'opening' : 'batch', 'batch', String(bid), editor?.id ?? null);
      settlePending(lid);
    }
    // إضافة باتش ← صادر في الحسابات بقيمته (إلا الرصيد الافتتاحي)
    if (!opening && total > 0) {
      const lid = ledgerAdd({ dir: 'out', amount: total, category: 'بضاعة', title: `باتش ${no}`, day: d, note, ref_type: 'op_batch', ref_id: bid, created_by: editor?.id });
      db.prepare('UPDATE op_batches SET ledger_id=? WHERE id=?').run(lid, bid);
    }
    return bid;
  });
  const bid = tx();
  log('info', `الأوبريشن: باتش ${no} — ${clean.reduce((a, l) => a + l.qty, 0)} قطعة بـ ${total} ج${opening ? ' (رصيد افتتاحي)' : ''}`);
  return { id: bid, total };
}
// الخروج اللي حصل والمخزون صفر (pending) بياخد تكلفته من أول باتش يدخل بعده
function settlePending(lotId) {
  const lot = db.prepare('SELECT * FROM op_lots WHERE id=?').get(lotId);
  const pend = db.prepare('SELECT * FROM op_moves WHERE product_id=? AND color=? AND size=? AND pending=1 ORDER BY id').all(lot.product_id, lot.color, lot.size);
  let rem = lot.remaining;
  for (const m of pend) {
    if (rem <= 0) break;
    const need = -m.qty;
    const take = Math.min(need, rem);
    if (take === need) db.prepare('UPDATE op_moves SET lot_id=?, unit_cost=?, pending=0 WHERE id=?').run(lot.id, lot.unit_cost, m.id);
    else {
      db.prepare('UPDATE op_moves SET qty=? WHERE id=?').run(-(need - take), m.id);
      db.prepare('INSERT INTO op_moves (product_id, color, size, qty, lot_id, unit_cost, reason, ref_type, ref_id, user_id, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(m.product_id, m.color, m.size, -take, lot.id, lot.unit_cost, m.reason, m.ref_type, m.ref_id, m.user_id, m.note, m.created_at);
    }
    rem -= take;
  }
  db.prepare('UPDATE op_lots SET remaining=? WHERE id=?').run(rem, lot.id);
}
function deleteBatch(id) {
  const b = db.prepare('SELECT * FROM op_batches WHERE id=?').get(id);
  if (!b) throw new Error('الباتش مش موجود');
  const used = db.prepare('SELECT COUNT(*) n FROM op_lots WHERE batch_id=? AND remaining<>qty_in').get(id).n;
  if (used) throw new Error('الباتش ده خرج منه بضاعة — مينفعش يتمسح');
  db.transaction(() => {
    db.prepare("DELETE FROM op_moves WHERE ref_type='batch' AND ref_id=?").run(String(id));
    db.prepare('DELETE FROM op_lots WHERE batch_id=?').run(id);
    ledgerDelete(b.ledger_id);
    db.prepare('DELETE FROM op_batches WHERE id=?').run(id);
  })();
  return b;
}
function batchList({ limit = 100 } = {}) {
  const bs = db.prepare('SELECT * FROM op_batches ORDER BY id DESC LIMIT ?').all(limit);
  const lines = db.prepare('SELECT l.*, p.name product FROM op_lots l JOIN op_products p ON p.id=l.product_id WHERE l.batch_id=? ORDER BY l.id');
  return bs.map((b) => {
    const ls = lines.all(b.id);
    return { ...b, lines: ls, qty: ls.reduce((a, l) => a + l.qty_in, 0), remaining: ls.reduce((a, l) => a + l.remaining, 0) };
  });
}

// ───── الخروج (FIFO) ─────
// بيرجّع التكلفة والحركات. لو المخزون مش مكفي: الباقي بيخرج «بالسالب» (pending) + تنبيه
function consume({ product_id, color = '', size = '', qty, reason, ref_type, ref_id, user_id, note }) {
  const p = getProduct(Number(product_id));
  if (!p) throw new Error('المنتج مش موجود');
  const n = Math.round(Number(qty));
  if (!(n > 0)) throw new Error('الكمية غلط');
  const tx = db.transaction(() => {
    let left = n, cost = 0;
    const lots = db.prepare('SELECT * FROM op_lots WHERE product_id=? AND color=? AND size=? AND remaining>0 ORDER BY id').all(p.id, color, size);
    const ins = db.prepare('INSERT INTO op_moves (product_id, color, size, qty, lot_id, unit_cost, pending, reason, ref_type, ref_id, user_id, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const l of lots) {
      if (!left) break;
      const take = Math.min(left, l.remaining);
      db.prepare('UPDATE op_lots SET remaining=remaining-? WHERE id=?').run(take, l.id);
      ins.run(p.id, color, size, -take, l.id, l.unit_cost, 0, reason, ref_type || null, ref_id != null ? String(ref_id) : null, user_id ?? null, note || null);
      cost += take * l.unit_cost; left -= take;
    }
    if (left) {
      // مفيش بضاعة: بنكمل بالسالب، والتكلفة التقديرية = آخر سعر شراء (بتتظبط لما باتش يدخل)
      const last = db.prepare('SELECT unit_cost FROM op_lots WHERE product_id=? AND color=? AND size=? ORDER BY id DESC LIMIT 1').get(p.id, color, size);
      ins.run(p.id, color, size, -left, null, last?.unit_cost ?? null, 1, reason, ref_type || null, ref_id != null ? String(ref_id) : null, user_id ?? null, note || null);
      cost += left * (last?.unit_cost || 0);
    }
    return { cost: round2(cost), short: left };
  });
  const r = tx();
  const after = qtyOf(p.id, color, size);
  if (after < 0 || r.short) alertNegative(p, color, size, after);
  else lowAlert(p, color, size, after);
  return { ...r, after };
}
// المرتجع: بيرجع لنفس الباتش اللي خرج منه (بالحركات بتاعة نفس المرجع)
function restock({ product_id, color = '', size = '', qty, ref_type, ref_id, user_id, note }) {
  let left = Math.round(Number(qty));
  if (!(left > 0)) throw new Error('الكمية غلط');
  const tx = db.transaction(() => {
    const outs = db.prepare("SELECT * FROM op_moves WHERE product_id=? AND color=? AND size=? AND ref_type=? AND ref_id=? AND qty<0 ORDER BY id DESC").all(product_id, color, size, ref_type, String(ref_id));
    const back = db.prepare("SELECT lot_id, SUM(qty) n FROM op_moves WHERE product_id=? AND color=? AND size=? AND ref_type=? AND ref_id=? AND reason='return' GROUP BY lot_id").all(product_id, color, size, ref_type, String(ref_id));
    const touched = new Set();
    const returned = new Map(back.map((b) => [b.lot_id, b.n]));
    const ins = db.prepare("INSERT INTO op_moves (product_id, color, size, qty, lot_id, unit_cost, reason, ref_type, ref_id, user_id, note) VALUES (?,?,?,?,?,?,'return',?,?,?,?)");
    for (const m of outs) {
      if (!left) break;
      if (m.pending) {
        // خرجت بالسالب ولسه متغطتش: نلغي الجزء ده من الخروج
        const take = Math.min(left, -m.qty);
        if (take === -m.qty) db.prepare('DELETE FROM op_moves WHERE id=?').run(m.id); else db.prepare('UPDATE op_moves SET qty=qty+? WHERE id=?').run(take, m.id);
        left -= take; continue;
      }
      // اللي رجع قبل كده من نفس الباتش بيتخصم مرة واحدة (الأوردر ممكن يخرج ويرجع أكتر من مرة)
      const was = Math.min(-m.qty, returned.get(m.lot_id) || 0);
      if (was) returned.set(m.lot_id, returned.get(m.lot_id) - was);
      const avail = -m.qty - was;
      if (avail <= 0) continue;
      const take = Math.min(left, avail);
      ins.run(product_id, color, size, take, m.lot_id, m.unit_cost, ref_type, String(ref_id), user_id ?? null, note || null);
      db.prepare('UPDATE op_lots SET remaining=remaining+? WHERE id=?').run(take, m.lot_id);
      touched.add(m.lot_id);
      left -= take;
    }
    // لو فيه أوردر تاني كان خارج بالسالب، البضاعة الراجعة تغطيه
    for (const id of touched) settlePending(id);
    if (left) throw new Error(`مينفعش يرجع ${qty} — اللي خرج للمرجع ده أقل`);
  });
  tx();
}
function moves({ product_id, color = '', size = '', limit = 200 }) {
  return db.prepare(`SELECT m.*, b.batch_no FROM op_moves m LEFT JOIN op_lots l ON l.id=m.lot_id LEFT JOIN op_batches b ON b.id=l.batch_id
    WHERE m.product_id=? AND m.color=? AND m.size=? ORDER BY m.id DESC LIMIT ?`).all(Number(product_id), color, size, limit);
}

// ───── التنبيهات ─────
function tg(text) { try { require('../clients/telegram').send(text, { cat: 'ops_stock' }).catch(() => {}); } catch {} }
const stateKey = (p, c, s) => `op_alert_${p.id}_${c}_${s}`;
function alertOnce(key, text) {
  const { getState, setState } = require('../jobs/util');
  const today = cairoDay();
  if (getState(key) === today) return;
  setState(key, today);
  tg(text);
}
function alertNegative(p, color, size, after) {
  alertOnce(stateKey(p, color, size) + '_neg', `⚠️ مخزون بالسالب\n• ${p.name} — ${label(color)} / ${label(size)}\nالرصيد: ${after}\n👈 ضيف باتش من لوحة الأوبريشن ← المخزون`);
}
function lowAlert(p, color, size, after) {
  const low = Number(settings.get('op_low_stock')) || 0;
  if (after > low) return;
  alertOnce(stateKey(p, color, size) + '_low', `📦 صنف قرب يخلص\n• ${p.name} — ${label(color)} / ${label(size)}\nالباقي: ${after}`);
}

// ───── Shopify ─────
const COLOR_RE = /colou?r|لون|الوان|ألوان/i, SIZE_RE = /size|مقاس|مقاسات/i;
const digits = (gid) => String(gid || '').replace(/\D/g, '');
async function syncShopify() {
  const shopify = require('../clients/shopify');
  let after = null, made = 0, updated = 0, links = 0;
  for (let page = 0; page < 30; page++) {
    const d = await shopify.gql(`query($after: String) { products(first: 50, after: $after) { pageInfo { hasNextPage endCursor }
      nodes { id title status options { name values } variants(first: 100) { nodes { id price selectedOptions { name value } } } } } }`, { after });
    for (const sp of d.products.nodes) {
      if (sp.status === 'ARCHIVED') continue;
      const opts = (sp.options || []).filter((o) => !(o.name === 'Title' && o.values?.[0] === 'Default Title'));
      let cOpt = opts.find((o) => COLOR_RE.test(o.name)), sOpt = opts.find((o) => SIZE_RE.test(o.name));
      const rest = opts.filter((o) => o !== cOpt && o !== sOpt);
      if (!sOpt && rest.length) sOpt = rest.shift();
      if (!cOpt && rest.length) cOpt = rest.shift();
      const colors = normList(cOpt?.values || []), sizes = normList(sOpt?.values || []);
      const price = Math.max(0, ...sp.variants.nodes.map((v) => Number(v.price) || 0));
      let p = db.prepare('SELECT * FROM op_products WHERE shopify_id=?').get(sp.id) || db.prepare('SELECT * FROM op_products WHERE shopify_id IS NULL AND name=?').get(sp.title);
      if (!p) {
        const id = db.prepare('INSERT INTO op_products (name, sizes, colors, sale_price, shopify_id) VALUES (?,?,?,?,?)').run(sp.title, JSON.stringify(sizes), JSON.stringify(colors), price, sp.id).lastInsertRowid;
        p = db.prepare('SELECT * FROM op_products WHERE id=?').get(id); made++;
      } else {
        // منحدّثش الاسم والسعر لو اتعدلوا هنا — بنضيف الألوان/المقاسات الجديدة بس
        const pc = parse(p.colors), ps = parse(p.sizes);
        const nc = [...pc, ...colors.filter((c) => !pc.includes(c))], ns = [...ps, ...sizes.filter((s) => !ps.includes(s))];
        db.prepare("UPDATE op_products SET shopify_id=?, colors=?, sizes=?, sale_price=CASE WHEN sale_price>0 THEN sale_price ELSE ? END, updated_at=datetime('now') WHERE id=?")
          .run(sp.id, JSON.stringify(nc), JSON.stringify(ns), price, p.id);
        updated++;
      }
      for (const v of sp.variants.nodes) {
        const val = (o) => (o ? (v.selectedOptions.find((x) => x.name === o.name)?.value || '').trim() : '');
        db.prepare('INSERT INTO op_variant_links (shopify_variant, product_id, color, size) VALUES (?,?,?,?) ON CONFLICT(shopify_variant) DO UPDATE SET product_id=excluded.product_id, color=excluded.color, size=excluded.size')
          .run(digits(v.id), p.id, val(cOpt), val(sOpt));
        links++;
      }
    }
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  log('info', `الأوبريشن: سحب منتجات Shopify — ${made} جديد، ${updated} اتحدّث`);
  return { made, updated, links };
}
// سطر أوردر Shopify ← منتج/لون/مقاس عندنا (للأقسام الجاية)
function matchShopifyLine({ variant_id }) {
  const v = variant_id ? db.prepare('SELECT * FROM op_variant_links WHERE shopify_variant=?').get(digits(variant_id)) : null;
  return v ? { product_id: v.product_id, color: v.color, size: v.size } : null;
}

module.exports = { NONE, label, normList, getProduct, saveProduct, checkVariant, qtyOf, stockList, stockValue, addBatch, deleteBatch, batchList, consume, restock, moves, syncShopify, matchShopifyLine };
