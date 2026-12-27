// قسم تسجيل الأوردر: العملاء + الفواتير (H-0001) + فاتورة لوحدها لكل أوردر Shopify
// المخزون مبيتلمسش هنا — الخصم لما الأوردر «يتأكد» (القسم الجاي)
const settings = require('../settings');
const { db, log, nowUtc, cairoToUtc, round2, WA_USER } = require('./db');
const stock = require('./stock');
const { normPhone } = require('../ops/core');
const { getState, setState } = require('../jobs/util');

const GOVS = [...require('../geo').GOVS.map((g) => g.ar), 'الساحل الشمالي'];
const STATUS = { new: 'لم يتم التأكيد', no_answer: 'لا يرد', closed: 'مغلق', cancelled: 'لاغي', confirmed: 'تم التأكيد', handed: 'اتسلم لمكتب' };
// لسه متأكدتش: ينفع تتعدل ويتغير موقفها
const OPEN = ['new', 'no_answer', 'closed'];
const OPEN_SQL = "('new','no_answer','closed')";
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
  return db.prepare(`SELECT c.*, COUNT(o.id) orders, COALESCE(SUM(o.status IN ${OPEN_SQL}),0) open, MAX(CASE WHEN o.status IN ${OPEN_SQL} THEN o.no END) open_no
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
  require('./whatsapp').onNewOrder(id);
  return get(id);
}
function update(user, id, b) {
  const cur = get(id);
  if (!cur) throw new Error('الفاتورة مش موجودة');
  if (!OPEN.includes(cur.status)) throw new Error('الفاتورة دي مينفعش تتعدل دلوقتي');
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
const canCancel = (user, o) => OPEN.includes(o.status) && (!!user.is_admin || (o.created_by != null && o.created_by === user.id));
function cancel(user, id, reason) {
  const o = get(id);
  if (!o) throw new Error('الفاتورة مش موجودة');
  if (!canCancel(user, o)) throw new Error('الإلغاء للأدمن أو اللي سجّل الفاتورة، وقبل التأكيد بس');
  reason = str(reason, 300);
  if (!reason) throw new Error('اكتب سبب الإلغاء');
  db.transaction(() => {
    db.prepare("UPDATE op_orders SET status='cancelled', status_by=?, status_at=? WHERE id=?").run(user.id, nowUtc(), id);
    event(id, user.id, `لغى الفاتورة — ${reason}`);
  })();
  return o;
}
const itemsOf = (id) => db.prepare('SELECT * FROM op_order_items WHERE order_id=? ORDER BY id').all(id);
// فرع الأوردر = فرع منتجاته في لوحة الإعلانات (ممكن أكتر من فرع لو الأصناف مختلفة)
const BRANCHES = ['products', 'furniture', 'clothes'];
const BR_SQL = `FROM op_order_items i JOIN op_products op ON op.id=i.product_id JOIN products p ON p.shopify_product_id=op.shopify_id WHERE p.hotan_branch IS NOT NULL AND p.order_system='hotan'`;
const branchesOf = (id) => db.prepare(`SELECT DISTINCT p.hotan_branch b ${BR_SQL} AND i.order_id=?`).all(id).map((x) => x.b);
const viewOf = (o) => (o ? { ...o, code: code(o.no), items: itemsOf(o.id), branches: branchesOf(o.id) } : null);
const get = (id) => viewOf(db.prepare('SELECT * FROM op_orders WHERE id=?').get(id));
const events = (id) => db.prepare('SELECT * FROM op_order_events WHERE order_id=? ORDER BY id DESC').all(id);

function list({ q = '', source = '', branch = '', status = '', from = '', to = '', offset = 0 } = {}) {
  const where = [], a = {};
  q = str(q, 80);
  if (q) {
    const m = q.match(/^h-?0*(\d+)$/i), p = phoneNeedle(q);
    if (m) { where.push('no=@no'); a.no = Number(m[1]); }
    else { where.push("(name LIKE @l ESCAPE '\\' OR shopify_name LIKE @l ESCAPE '\\' OR (@p IS NOT NULL AND (phone LIKE @p OR phone2 LIKE @p)))"); a.l = like(q); a.p = p && `%${p}%`; }
  }
  if (['manual', 'shopify'].includes(source)) { where.push('source=@source'); a.source = source; }
  if (BRANCHES.includes(branch)) { where.push(`id IN (SELECT i.order_id ${BR_SQL} AND p.hotan_branch=@branch)`); a.branch = branch; }
  if (STATUS[status]) { where.push('status=@status'); a.status = status; }
  // الأيام بتوقيت القاهرة
  const f = cairoToUtc(from, '00:00'), t = cairoToUtc(to, '23:59');
  if (f) { where.push('created_at>=@f'); a.f = f; }
  if (t) { where.push('created_at<=@t'); a.t = t.slice(0, 17) + '59'; }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const T = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(status<>'cancelled'),0) ok, COALESCE(SUM(CASE WHEN status<>'cancelled' THEN total END),0) total, COALESCE(SUM(source='shopify'),0) shopify, COALESCE(SUM(status='cancelled'),0) cancelled FROM op_orders ${w}`).get(a);
  const rows = db.prepare(`SELECT * FROM op_orders ${w} ORDER BY id DESC LIMIT 60 OFFSET @off`).all({ ...a, off: Math.max(0, Math.floor(Number(offset)) || 0) }).map(viewOf);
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
  if (id) { require('./whatsapp').onNewOrder(id); const o = get(id); require('../clients/telegram').send(`🧾 سجلت أوردر ${row.name} في HOTAN OPERATION — فاتورة ${o.code} — ${Math.round(o.total)} ج`, { cat: 'empire' }).catch(() => {}); }
  return !!id;
}
// أوردر اتعدل أو اتلغى على Shopify — طول ما الفاتورة لسه متأكدتش
function refreshShopify() {
  const rows = db.prepare(`SELECT o.id, o.total, o.updated_by, o.shopify_sig, o.status, o.shopify_cancelled, s.* FROM op_orders o JOIN shopify_orders s ON s.order_id=o.shopify_id
    WHERE o.status IN ${OPEN_SQL} OR (o.status='confirmed' AND o.confirmed_at >= datetime('now','-30 days')) OR (o.status='handed' AND o.settlement_id IS NULL)`).all();
  let n = 0;
  for (const r of rows) {
    if (r.cancelled) {
      if (r.shopify_cancelled) continue;
      // بعد التأكيد (المخزون اتخصم) منلغيش لوحدنا: بنعلّم عليه والموظف يقرر
      const auto = OPEN.includes(r.status);
      db.prepare(`UPDATE op_orders SET shopify_cancelled=1${auto ? ", status='cancelled', status_by=NULL, status_at=@now" : ''} WHERE id=@id`).run(auto ? { now: nowUtc(), id: r.id } : { id: r.id });
      event(r.id, null, auto ? 'اتلغى على Shopify' : '⚠️ اتلغى على Shopify بعد التأكيد — راجعه'); n++; continue;
    }
    const d = JSON.parse(r.details || '{}'), sig = sigOf(r, d);
    if (sig === r.shopify_sig) continue;
    const items = itemsFrom(d);
    db.transaction(() => {
      db.prepare('UPDATE op_orders SET shopify_sig=? WHERE id=?').run(sig, r.id);
      // موظف عدّل الفاتورة هنا: منمسحش شغله، بنكتب له تنبيه بس
      if (!OPEN.includes(r.status) || r.updated_by != null || !items.length) { event(r.id, null, `⚠️ الأوردر اتعدل على Shopify (الإجمالي هناك ${round2(r.amount)}) — راجع الفاتورة`); return; }
      const s = shopifySums(items, r, d);
      db.prepare('UPDATE op_orders SET subtotal=@subtotal, shipping=@shipping, discount=@discount, extra=@extra, total=@total, updated_at=@now WHERE id=@id').run({ ...s, now: nowUtc(), id: r.id });
      putItems(r.id, items);
      event(r.id, null, `اتحدثت من Shopify — الإجمالي ${s.total}`);
    })();
    n++;
  }
  return n;
}

// ───── التأكيد ─────
const recallHours = () => { const h = Number(settings.get('op_recall_hours')); return h >= 0 ? h : 2; };
// طابور «لم يتم التأكيد» = الجديد + «لا يرد/مغلق» اللي عدّى عليهم المدة
const QUEUE = "(o.status='new' OR (o.status IN ('no_answer','closed') AND o.status_at <= @cut) OR (o.cs_back=1 AND (o.cs_at IS NULL OR o.cs_at <= @cut)))";
function confirmList({ view = 'queue', branch = '', gov = '', q = '', offset = 0 } = {}) {
  const a = { cut: new Date(Date.now() - recallHours() * 3600000).toISOString().slice(0, 19).replace('T', ' ') };
  const VIEWS = { queue: QUEUE, no_answer: "(o.status='no_answer' OR (o.cs_back=1 AND o.cs_state='no_answer'))", closed: "(o.status='closed' OR (o.cs_back=1 AND o.cs_state='closed'))", cancelled: "o.status='cancelled'", confirmed: "o.status='confirmed'" };
  if (!VIEWS[view]) view = 'queue';
  const s = [];
  q = str(q, 80);
  if (q) {
    const m = q.match(/^h-?0*(\d+)$/i), p = phoneNeedle(q);
    if (m) { s.push('o.no=@no'); a.no = Number(m[1]); }
    else { s.push("(o.name LIKE @l ESCAPE '\\' OR o.shopify_name LIKE @l ESCAPE '\\' OR (@p IS NOT NULL AND (o.phone LIKE @p OR o.phone2 LIKE @p)))"); a.l = like(q); a.p = p && `%${p}%`; }
  }
  if (BRANCHES.includes(branch)) { s.push(`o.id IN (SELECT i.order_id ${BR_SQL} AND p.hotan_branch=@branch)`); a.branch = branch; }
  const base = s.length ? ' AND ' + s.join(' AND ') : '';
  const govs = db.prepare(`SELECT COALESCE(o.gov,'') gov, COUNT(*) n FROM op_orders o WHERE ${VIEWS[view]}${base} GROUP BY 1 ORDER BY n DESC`).all(view === 'queue' ? a : drop(a));
  // محافظة أو أكتر (بفاصلة) — «-» = المحافظة ناقصة
  const want = String(gov || '').split(',').filter(Boolean).slice(0, 40);
  const g = want.length ? ` AND COALESCE(o.gov,'') IN (${want.map((_, i) => '@gv' + i).join(',')})` : '';
  want.forEach((x, i) => { a['gv' + i] = x === '-' ? '' : x; });
  const counts = db.prepare(`SELECT ${Object.entries(VIEWS).map(([k, w]) => `COALESCE(SUM(${w}),0) ${k}`).join(', ')} FROM op_orders o WHERE 1=1${base}${g}`).get(a);
  const p = view === 'queue' ? a : drop(a);
  // الأقدم الأول في الطابور، والأحدث الأول في الباقي
  const rows = db.prepare(`SELECT o.* FROM op_orders o WHERE ${VIEWS[view]}${base}${g} ORDER BY ${view === 'queue' ? 'o.id' : 'o.status_at DESC, o.id DESC'} LIMIT 60 OFFSET @off`)
    .all({ ...p, off: Math.max(0, Math.floor(Number(offset)) || 0) }).map(viewOf);
  return { rows, counts, govs, recall_hours: recallHours() };
}
const drop = ({ cut, ...r }) => r;
const canUndo = (user, o) => o.status === 'confirmed' && (!!user.is_admin || [user.id, WA_USER].includes(o.confirmed_by));
// was/was_at: اللي الموظف كان شايفه — لو حد تاني سبقه نقوله بدل ما نكتب فوقه
function setStatus(user, id, { to, was, was_at, note }) {
  const o = get(id);
  if (!o) throw new Error('الفاتورة مش موجودة');
  if (!STATUS[to] || to === 'handed') throw new Error('الحالة غلط');
  if (o.status === 'handed') return csAction(user, o, { to, was, was_at, note });
  if (was !== undefined && (was !== o.status || (was_at || null) !== (o.status_at || null))) throw new Error(`حد تاني غيّر الأوردر ده — حالته دلوقتي «${STATUS[o.status]}»`);
  note = str(note, 300);
  if (to === 'cancelled' && !note) throw new Error('اكتب سبب الإلغاء');
  if (o.status === 'cancelled' && to !== 'new') throw new Error('رجّع الأوردر الأول وبعدين غيّر حالته');
  if (to === o.status && !['no_answer', 'closed'].includes(to)) throw new Error(`الأوردر حالته «${STATUS[to]}» بالفعل`);
  if (o.status === 'confirmed' && !canUndo(user, o)) throw new Error('الرجوع في التأكيد للأدمن أو اللي أكد الأوردر');
  if (to === 'confirmed') {
    if (!o.phone || !o.gov || !o.address) throw new Error('كمّل بيانات العميل (الرقم والمحافظة والعنوان) الأول — دوس «تعديل»');
    const loose = o.items.find((l) => !l.product_id || !stock.getProduct(l.product_id));
    if (loose) throw new Error(`«${loose.title}» مش مربوط بالمخزون — دوس «تعديل» واختار المنتج`);
  }
  const now = nowUtc(), neg = [];
  db.transaction(() => {
    if (o.status === 'confirmed') for (const l of o.items) stock.restock({ product_id: l.product_id, color: l.color, size: l.size, qty: l.qty, ref_type: 'order', ref_id: id, user_id: user.id, note: `رجوع في تأكيد ${o.code}` });
    if (to === 'confirmed') for (const l of o.items) {
      const r = stock.consume({ product_id: l.product_id, color: l.color, size: l.size, qty: l.qty, reason: 'order', ref_type: 'order', ref_id: id, user_id: user.id, note: o.code });
      if (r.after < 0) neg.push(`${[l.title, l.color, l.size].filter(Boolean).join(' ')} (${r.after})`);
    }
    db.prepare(`UPDATE op_orders SET status=@to, status_at=@now, status_by=@uid, wa_flag=NULL, tries=tries+@t, confirmed_by=@cb, confirmed_at=@ca${note && to !== 'cancelled' ? ', staff_note=@note' : ''} WHERE id=@id`)
      .run({ to, now, uid: user.id, t: ['no_answer', 'closed'].includes(to) ? 1 : 0, cb: to === 'confirmed' ? user.id : null, ca: to === 'confirmed' ? now : null, id, ...(note && to !== 'cancelled' ? { note } : {}) });
    event(id, user.id, `${o.status === 'confirmed' ? 'رجع في التأكيد (المخزون رجع)' : `«${STATUS[to]}»`}${o.status === 'confirmed' && to !== 'new' ? ` ← «${STATUS[to]}»` : ''}${note ? ` — ${note}` : ''}`);
  })();
  return { order: get(id), negative: neg };
}
// أوردر عند مكتب الشحن والمتابعة رجّعته (لم يرد / تهرب / مغلق): خدمة العملاء بتكلمه تاني — المخزون مبيتحركش
function csAction(user, o, { to, was, was_at, note }) {
  if (!o.cs_back || o.settlement_id) throw new Error('الأوردر ده عند مكتب الشحن — موقفه بيتغير من «متابعة الشحن»');
  if (was !== undefined && (was !== 'handed' || (was_at || null) !== (o.cs_at || null))) throw new Error('حد تاني غيّر الأوردر ده');
  note = str(note, 300);
  if (to === 'cancelled' && !note) throw new Error('اكتب سبب الإلغاء');
  if (to === 'new') throw new Error('الحالة غلط');
  const now = nowUtc();
  db.transaction(() => {
    if (to === 'confirmed' || to === 'cancelled') {
      const ship = to === 'confirmed' ? 'contacted' : 'cancelled';
      db.prepare('UPDATE op_orders SET cs_back=0, cs_state=NULL, cs_at=NULL, ship=?, ship_at=?, ship_by=?, ship_qty=NULL, ship_amount=NULL WHERE id=?').run(ship, now, user.id, o.id);
    } else db.prepare('UPDATE op_orders SET cs_state=?, cs_at=?, tries=tries+1 WHERE id=?').run(to, now, o.id);
    if (note && to !== 'cancelled') db.prepare('UPDATE op_orders SET staff_note=? WHERE id=?').run(note, o.id);
    event(o.id, user.id, `خدمة العملاء (الأوردر عند المكتب): ${to === 'confirmed' ? 'العميل أكد تاني ← رجع للمتابعة' : `«${STATUS[to]}»`}${note ? ` — ${note}` : ''}`);
  })();
  return { order: get(o.id), negative: [] };
}
function addNote(user, id, note) {
  note = str(note, 300);
  if (!note) throw new Error('اكتب الملاحظة');
  if (!db.prepare('UPDATE op_orders SET staff_note=?, wa_flag=NULL WHERE id=?').run(note, id).changes) throw new Error('الفاتورة مش موجودة');
  event(id, user.id, `ملاحظة: ${note}`);
}

let running = null;
function importShopify() {
  if (running) return running;
  running = (async () => {
    const changed = refreshShopify();
    // المنتجات اللي متعلّم عليها «HOTAN OPERATION» في لوحة الإعلانات بس (الباقي بيروح Stores Empire)
    const since = db.prepare("SELECT MIN(datetime(order_system_at)) t FROM products WHERE order_system='hotan'").get().t;
    if (!since) return { added: 0, changed };
    const { systemOf } = require('../jobs/empire');
    const rows = db.prepare(`SELECT s.* FROM shopify_orders s LEFT JOIN op_orders o ON o.shopify_id=s.order_id LEFT JOIN empire_orders e ON e.order_id=s.order_id
      WHERE s.cancelled=0 AND o.id IS NULL AND e.order_id IS NULL AND datetime(s.created_at) >= ? ORDER BY s.created_at`).all(since).filter((r) => systemOf(r) === 'hotan').slice(0, 50);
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

module.exports = { govOf, event, like, phoneNeedle, itemsOf, viewOf, GOVS, STATUS, OPEN, confirmList, setStatus, addNote, canUndo, code, customers, saveCustomer, create, update, cancel, canCancel, get, events, list, productsForInvoice, importShopify };
