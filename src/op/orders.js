// قسم تسجيل الأوردر: العملاء + الفواتير (H-0001) + فاتورة لوحدها لكل أوردر Shopify
// المخزون مبيتلمسش هنا — الخصم لما الأوردر «يتأكد» (القسم الجاي)
const { db, log, nowUtc, cairoToUtc, round2 } = require('./db');
const stock = require('./stock');
const { normPhone } = require('../ops/core');
const { getState, setState } = require('../jobs/util');

const GOVS = [...require('../geo').GOVS.map((g) => g.ar), 'الساحل الشمالي'];
const code = (no) => 'H-' + String(no).padStart(4, '0');
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const PHONE = /^01[0125]\d{8}$/;

// اسم محافظة (عربي بأي إملاء أو إنجليزي من Shopify) ← اسمها في القايمة
function govOf(name) {
  if (!name) return '';
  const { key, enKey, PROVINCES } = require('../jobs/empire');
  const want = key(PROVINCES[enKey(name)] || name);
  return GOVS.find((g) => key(g) === want) || '';
}
function event(orderId, userId, text) {
  db.prepare('INSERT INTO op_order_events (order_id, user_id, text) VALUES (?,?,?)').run(orderId, userId ?? null, text);
}

// ───── العملاء ─────
function cleanCustomer(b) {
  const name = str(b.name, 120), phone = normPhone(b.phone), phone2 = b.phone2 ? normPhone(b.phone2) : null;
  const gov = govOf(b.gov), address = str(b.address, 500);
  if (!name) throw new Error('اكتب اسم العميل');
  if (!phone || !PHONE.test(phone)) throw new Error('رقم الموبايل غلط — لازم 11 رقم ويبدأ بـ 010 / 011 / 012 / 015');
  if (str(b.phone2, 30) && !phone2) throw new Error('الرقم التاني غلط');
  if (!gov) throw new Error('اختار المحافظة');
  if (!address) throw new Error('اكتب العنوان');
  return { name, phone, phone2, gov, address };
}
function saveCustomer(user, body, id = null) {
  const c = cleanCustomer(body);
  const same = db.prepare('SELECT * FROM op_customers WHERE phone=?').get(c.phone);
  if (same && same.id !== id) throw new Error(`الرقم ده متسجل للعميل «${same.name}» — اختاره من البحث`);
  if (id) {
    if (!db.prepare('UPDATE op_customers SET name=@name, phone=@phone, phone2=@phone2, gov=@gov, address=@address WHERE id=@id').run({ ...c, id }).changes) throw new Error('العميل مش موجود');
  } else id = db.prepare('INSERT INTO op_customers (name, phone, phone2, gov, address, created_by) VALUES (?,?,?,?,?,?)').run(c.name, c.phone, c.phone2, c.gov, c.address, user?.id ?? null).lastInsertRowid;
  return db.prepare('SELECT * FROM op_customers WHERE id=?').get(id);
}
const like = (s) => '%' + String(s).replace(/[\\%_]/g, '\\$&') + '%';
// رقم مكتوب بأي شكل (+20… أو أرقام عربي) ← اللي بندوّر بيه
function phoneNeedle(q) {
  const d = String(q).replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[\s+()-]/g, '');
  return /^\d{3,}$/.test(d) ? d.replace(/^(0020|20)(?=1)/, '0') : null;
}
function customers({ q = '', limit = 50 } = {}) {
  q = str(q, 80);
  const p = phoneNeedle(q);
  return db.prepare(`SELECT c.*, COUNT(o.id) orders, COALESCE(SUM(o.status='new'),0) open, MAX(CASE WHEN o.status='new' THEN o.no END) open_no
    FROM op_customers c LEFT JOIN op_orders o ON o.customer_id=c.id
    ${q ? "WHERE c.name LIKE @l ESCAPE '\\' OR (@p IS NOT NULL AND (c.phone LIKE @p OR c.phone2 LIKE @p))" : ''}
    GROUP BY c.id ORDER BY c.id DESC LIMIT @n`).all({ n: Math.min(200, Math.max(1, limit)), ...(q ? { l: like(q), p: p && `%${p}%` } : {}) })
    .map((c) => ({ ...c, open_code: c.open_no ? code(c.open_no) : null }));
}

// ───── الفواتير ─────
function cleanItems(items, old = []) {
  if (!Array.isArray(items) || !items.length) throw new Error('ضيف صنف واحد على الأقل');
  return items.map((l, i) => {
    const qty = Number(l.qty), price = Number(l.price);
    if (!Number.isInteger(qty) || qty < 1) throw new Error(`سطر ${i + 1}: الكمية لازم رقم صحيح أكبر من صفر`);
    if (l.price === '' || l.price == null || !(price >= 0)) throw new Error(`سطر ${i + 1}: اكتب السعر`);
    // صنف Shopify مش مربوط بالمخزون: بيفضل زي ما هو في الفاتورة بتاعته
    if (!l.product_id) {
      const o = old.find((x) => !x.product_id && x.id === Number(l.keep));
      if (!o) throw new Error(`سطر ${i + 1}: اختار المنتج`);
      return { product_id: null, title: o.title, color: o.color, size: o.size, qty, price: round2(price) };
    }
    const p = stock.getProduct(Number(l.product_id));
    if (!p) throw new Error(`سطر ${i + 1}: المنتج مش موجود`);
    return { product_id: p.id, title: p.name, ...stock.checkVariant(p, l.color, l.size), qty, price: round2(price) };
  });
}
function sums(items, b) {
  const n = (v, t) => { const x = Number(v || 0); if (!(x >= 0) || !Number.isFinite(x)) throw new Error(`${t}: رقم`); return round2(x); };
  const subtotal = round2(items.reduce((a, l) => a + l.qty * l.price, 0));
  const shipping = n(b.shipping, 'مصاريف الشحن'), discount = n(b.discount, 'الخصم'), extra = n(b.extra, 'المصاريف الإضافية');
  const total = round2(subtotal + shipping + extra - discount);
  if (total < 0) throw new Error('الخصم أكبر من إجمالي الفاتورة');
  return { subtotal, shipping, discount, extra, total };
}
function putItems(id, items) {
  db.prepare('DELETE FROM op_order_items WHERE order_id=?').run(id);
  const ins = db.prepare('INSERT INTO op_order_items (order_id, product_id, title, color, size, qty, price) VALUES (?,?,?,?,?,?,?)');
  for (const l of items) ins.run(id, l.product_id, l.title, l.color, l.size, l.qty, l.price);
}
function insertOrder(o, items) {
  const no = db.prepare('SELECT COALESCE(MAX(no),0)+1 n FROM op_orders').get().n;
  const id = db.prepare(`INSERT INTO op_orders (no, customer_id, name, phone, phone2, gov, address, subtotal, shipping, discount, extra, total, prepaid, note, source, shopify_id, shopify_name, shopify_sig, created_by)
    VALUES (@no, @customer_id, @name, @phone, @phone2, @gov, @address, @subtotal, @shipping, @discount, @extra, @total, @prepaid, @note, @source, @shopify_id, @shopify_name, @shopify_sig, @created_by)`)
    .run({ prepaid: 0, note: null, source: 'manual', shopify_id: null, shopify_name: null, shopify_sig: null, ...o, no }).lastInsertRowid;
  putItems(id, items);
  return Number(id);
}
// بيانات العميل في الفاتورة بتتحفظ عنده كمان: اختاره من البحث (id) ← تحديث، غير كده ← عميل جديد
const upsertCustomer = (user, body) => saveCustomer(user, body, Number(body.id) || null);
function create(user, b) {
  const items = cleanItems(b.items), s = sums(items, b);
  const id = db.transaction(() => {
    const c = upsertCustomer(user, b.customer || {});
    const oid = insertOrder({ customer_id: c.id, name: c.name, phone: c.phone, phone2: c.phone2, gov: c.gov, address: c.address, ...s, note: str(b.note, 500) || null, created_by: user.id }, items);
    event(oid, user.id, 'سجّل الفاتورة');
    return oid;
  })();
  return get(id);
}
function update(user, id, b) {
  const cur = get(id);
  if (!cur) throw new Error('الفاتورة مش موجودة');
  if (cur.status !== 'new') throw new Error('الفاتورة دي مينفعش تتعدل دلوقتي');
  const items = cleanItems(b.items, cur.items), s = sums(items, b);
  db.transaction(() => {
    const c = upsertCustomer(user, b.customer || {});
    db.prepare(`UPDATE op_orders SET customer_id=@cid, name=@name, phone=@phone, phone2=@phone2, gov=@gov, address=@address,
      subtotal=@subtotal, shipping=@shipping, discount=@discount, extra=@extra, total=@total, note=@note, updated_by=@uid, updated_at=@now WHERE id=@id`)
      .run({ cid: c.id, name: c.name, phone: c.phone, phone2: c.phone2, gov: c.gov, address: c.address, ...s, note: str(b.note, 500) || null, uid: user.id, now: nowUtc(), id });
    putItems(id, items);
    event(id, user.id, `عدّل الفاتورة${s.total !== cur.total ? ` — الإجمالي من ${cur.total} لـ ${s.total}` : ''}`);
  })();
  return get(id);
}
const canCancel = (user, o) => o.status === 'new' && (!!user.is_admin || (o.created_by != null && o.created_by === user.id));
function cancel(user, id, reason) {
  const o = get(id);
  if (!o) throw new Error('الفاتورة مش موجودة');
  if (!canCancel(user, o)) throw new Error('الإلغاء للأدمن أو اللي سجّل الفاتورة، وقبل التأكيد بس');
  reason = str(reason, 300);
  if (!reason) throw new Error('اكتب سبب الإلغاء');
  db.transaction(() => {
    db.prepare("UPDATE op_orders SET status='cancelled', updated_by=?, updated_at=? WHERE id=?").run(user.id, nowUtc(), id);
    event(id, user.id, `لغى الفاتورة — ${reason}`);
  })();
  return o;
}
const itemsOf = (id) => db.prepare('SELECT * FROM op_order_items WHERE order_id=? ORDER BY id').all(id);
const view = (o) => (o ? { ...o, code: code(o.no), items: itemsOf(o.id) } : null);
const get = (id) => view(db.prepare('SELECT * FROM op_orders WHERE id=?').get(id));
const events = (id) => db.prepare('SELECT * FROM op_order_events WHERE order_id=? ORDER BY id DESC').all(id);

function list({ q = '', source = '', status = '', from = '', to = '', offset = 0 } = {}) {
  const where = [], a = {};
  q = str(q, 80);
  if (q) {
    const m = q.match(/^h-?0*(\d+)$/i), p = phoneNeedle(q);
    if (m) { where.push('no=@no'); a.no = Number(m[1]); }
    else { where.push("(name LIKE @l ESCAPE '\\' OR shopify_name LIKE @l ESCAPE '\\' OR (@p IS NOT NULL AND (phone LIKE @p OR phone2 LIKE @p)))"); a.l = like(q); a.p = p && `%${p}%`; }
  }
  if (['manual', 'shopify'].includes(source)) { where.push('source=@source'); a.source = source; }
  if (['new', 'cancelled'].includes(status)) { where.push('status=@status'); a.status = status; }
  // الأيام بتوقيت القاهرة
  const f = cairoToUtc(from, '00:00'), t = cairoToUtc(to, '23:59');
  if (f) { where.push('created_at>=@f'); a.f = f; }
  if (t) { where.push('created_at<=@t'); a.t = t.slice(0, 17) + '59'; }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const T = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(status<>'cancelled'),0) ok, COALESCE(SUM(CASE WHEN status<>'cancelled' THEN total END),0) total, COALESCE(SUM(source='shopify'),0) shopify, COALESCE(SUM(status='cancelled'),0) cancelled FROM op_orders ${w}`).get(a);
  const rows = db.prepare(`SELECT * FROM op_orders ${w} ORDER BY id DESC LIMIT 60 OFFSET @off`).all({ ...a, off: Math.max(0, Math.floor(Number(offset)) || 0) }).map(view);
  return { rows, totals: T };
}
// المنتجات للفاتورة: السعر والمتاح (من غير تكلفة)
function productsForInvoice() {
  const qty = {};
  for (const m of db.prepare('SELECT product_id, color, size, SUM(qty) n FROM op_moves GROUP BY product_id, color, size').all()) (qty[m.product_id] ||= {})[`${m.color}|${m.size}`] = m.n;
  return db.prepare('SELECT id, name, sizes, colors, sale_price, active FROM op_products ORDER BY name').all()
    .map((p) => ({ ...p, sizes: JSON.parse(p.sizes), colors: JSON.parse(p.colors), stock: qty[p.id] || {} }));
}

// ───── Shopify ← فاتورة لوحدها ─────
const sigOf = (row, d) => JSON.stringify([row.amount, d.shipping || 0, (d.items || []).map((i) => [i.variant_id || i.title, i.variant || '', i.qty, i.price])]);
const lineOf = (i) => {
  const m = stock.matchShopifyLine(i);
  const p = m && stock.getProduct(m.product_id);
  const variant = /default title/i.test(i.variant || '') ? '' : String(i.variant || '').trim();
  return p ? { product_id: p.id, title: p.name, color: m.color, size: m.size, qty: i.qty, price: round2(i.price) }
    : { product_id: null, title: [i.title || 'صنف', variant].filter(Boolean).join(' — '), color: '', size: '', qty: i.qty, price: round2(i.price) };
};
// شحن + خصم/إضافي علشان الإجمالي = Shopify بالظبط
function shopifySums(items, row, d) {
  const subtotal = round2(items.reduce((a, l) => a + l.qty * l.price, 0)), shipping = round2(d.shipping), total = round2(row.amount);
  const diff = round2(subtotal + shipping - total);
  return { subtotal, shipping, discount: Math.max(0, diff), extra: Math.max(0, -diff), total };
}
const itemsFrom = (d) => (d.items || []).filter((i) => i.qty > 0).map(lineOf);

async function addShopify(row) {
  const d = JSON.parse(row.details || '{}');
  const items = itemsFrom(d);
  if (!items.length) return false;
  const chosen = d.province || row.province || '';
  const fix = await require('../jobs/empire').checkGovernorate(chosen, d.city, d.address);
  const gov = govOf(fix.gov) || govOf(chosen) || govOf(d.city);
  const phone = normPhone(d.phone), name = str(d.customer, 120) || 'عميل Shopify';
  const address = [d.city, d.address].filter(Boolean).join(' — ').slice(0, 500);
  const weights = [...new Set((d.items || []).map((i) => i.weight).filter(Boolean))].map((w) => `الوزن ${String(w).replace(/\s*(كجم|كيلو|kg)\s*$/i, '')} كجم`);
  const note = [...weights, d.note].filter(Boolean).join(' — ').slice(0, 500) || null;
  const id = db.transaction(() => {
    if (db.prepare('SELECT 1 FROM op_orders WHERE shopify_id=?').get(row.order_id)) return null;
    let c = phone ? db.prepare('SELECT id FROM op_customers WHERE phone=?').get(phone) : null;
    if (!c) c = { id: db.prepare('INSERT INTO op_customers (name, phone, gov, address) VALUES (?,?,?,?)').run(name, phone, gov, address).lastInsertRowid };
    const oid = insertOrder({ customer_id: c.id, name, phone, phone2: null, gov, address, ...shopifySums(items, row, d), prepaid: String(d.financial || '').toUpperCase() === 'PAID' ? 1 : 0,
      note, source: 'shopify', shopify_id: row.order_id, shopify_name: row.name, shopify_sig: sigOf(row, d), created_by: null }, items);
    event(oid, null, `أوردر Shopify ${row.name} اتسجل فاتورة لوحده`);
    if (fix.changed) event(oid, null, `المحافظة اتصلحت من العنوان: العميل اختار «${govOf(chosen) || chosen || '—'}» والعنوان في «${gov}» (${fix.reason})`);
    return oid;
  })();
  return !!id;
}
// أوردر اتعدل أو اتلغى على Shopify — طول ما الفاتورة لسه متأكدتش
function refreshShopify() {
  const rows = db.prepare(`SELECT o.id, o.total, o.updated_by, o.shopify_sig, s.* FROM op_orders o JOIN shopify_orders s ON s.order_id=o.shopify_id WHERE o.status='new'`).all();
  let n = 0;
  for (const r of rows) {
    if (r.cancelled) {
      db.prepare("UPDATE op_orders SET status='cancelled', updated_at=? WHERE id=?").run(nowUtc(), r.id);
      event(r.id, null, 'اتلغى على Shopify'); n++; continue;
    }
    const d = JSON.parse(r.details || '{}'), sig = sigOf(r, d);
    if (sig === r.shopify_sig) continue;
    const items = itemsFrom(d);
    db.transaction(() => {
      db.prepare('UPDATE op_orders SET shopify_sig=? WHERE id=?').run(sig, r.id);
      // موظف عدّل الفاتورة هنا: منمسحش شغله، بنكتب له تنبيه بس
      if (r.updated_by != null || !items.length) { event(r.id, null, `⚠️ الأوردر اتعدل على Shopify (الإجمالي هناك ${round2(r.amount)}) — راجع الفاتورة`); return; }
      const s = shopifySums(items, r, d);
      db.prepare('UPDATE op_orders SET subtotal=@subtotal, shipping=@shipping, discount=@discount, extra=@extra, total=@total, updated_at=@now WHERE id=@id').run({ ...s, now: nowUtc(), id: r.id });
      putItems(r.id, items);
      event(r.id, null, `اتحدثت من Shopify — الإجمالي ${s.total}`);
    })();
    n++;
  }
  return n;
}

let running = null;
function importShopify() {
  if (running) return running;
  running = (async () => {
    // من وقت تشغيل القسم بس — القديم متسجل في Stores Empire
    let start = getState('op_inv_start_at');
    if (!start) { start = new Date().toISOString(); setState('op_inv_start_at', start); }
    const changed = refreshShopify();
    const rows = db.prepare(`SELECT s.* FROM shopify_orders s LEFT JOIN op_orders o ON o.shopify_id=s.order_id
      WHERE s.cancelled=0 AND o.id IS NULL AND datetime(s.created_at) >= datetime(?) ORDER BY s.created_at LIMIT 50`).all(start);
    if (!rows.length) return { added: 0, changed };
    // صنف مش مربوط ← نسحب منتجات Shopify الأول (مرة كل ساعة بالكتير)
    const unknown = rows.some((r) => (JSON.parse(r.details || '{}').items || []).some((i) => i.variant_id && !stock.matchShopifyLine(i)));
    if (unknown && Date.now() - Number(getState('op_inv_sync_at') || 0) > 3600000) {
      setState('op_inv_sync_at', String(Date.now()));
      await stock.syncShopify().catch((e) => log('warn', 'فواتير Shopify — سحب المنتجات: ' + e.message));
    }
    let added = 0;
    for (const r of rows) {
      try { if (await addShopify(r)) added++; } catch (e) { log('warn', `فاتورة Shopify ${r.name}: ${e.message}`); }
    }
    if (added) log('info', `الأوبريشن: ${added} فاتورة من Shopify`);
    return { added, changed };
  })().finally(() => { running = null; });
  return running;
}

module.exports = { GOVS, code, customers, saveCustomer, create, update, cancel, canCancel, get, events, list, productsForInvoice, importShopify };
