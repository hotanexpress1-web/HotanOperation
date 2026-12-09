// لوحة الأوبريشن — على operation.<الدومين> (وكمان /ops على نفس دومين الإعلانات)
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { db, log } = require('../db');
const settings = require('../settings');
const ops = require('./core');
const { rangeOf } = require('../jobs/util');

const router = express.Router();
const PUB = path.join(__dirname, '..', '..', 'public');

// ───── كلمات السر والجلسات ─────
function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function checkPass(pw, stored) {
  const [salt, h] = String(stored || '').split(':');
  if (!salt || !h) return false;
  const a = crypto.scryptSync(String(pw), salt, 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// better-sqlite3 بيزعل لو بعتنا باراميتر مش مستخدم — فبنبعت اللي في الـ SQL بس
function bind(sql, args = {}) {
  const used = Object.fromEntries(Object.entries(args).filter(([k]) => sql.includes('@' + k)));
  return Object.keys(used).length ? [used] : [];
}
const q1 = (sql, args) => db.prepare(sql).get(...bind(sql, args));
const qa = (sql, args) => db.prepare(sql).all(...bind(sql, args));
// حدود يوم القاهرة بتوقيت UTC (عشان created_at متسجل UTC)
function cairoOffsetMs(d) {
  const z = (tz) => new Date(d.toLocaleString('en-US', { timeZone: tz }));
  return z('Africa/Cairo') - z('UTC');
}
function utcBounds(from, to) {
  const s = Date.parse(from + 'T00:00:00Z'), e = Date.parse(to + 'T00:00:00Z') + 86400000;
  const f = (ms) => new Date(ms - cairoOffsetMs(new Date(ms))).toISOString().slice(0, 19).replace('T', ' ');
  return { start: f(s), end: f(e) };
}

const ADMIN = { id: 0, username: 'admin', name: 'الأدمن', role: 'admin', active: 1 };
function userOf(token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM ops_sessions WHERE token=?').get(token);
  if (!s) return null;
  if (s.user_id === 0) return ADMIN;
  const u = db.prepare('SELECT id, username, name, role, active FROM ops_users WHERE id=?').get(s.user_id);
  return u && u.active ? u : null;
}
const nameOf = (() => {
  const cache = new Map();
  return (id) => {
    if (id === null || id === undefined) return 'السيستم';
    if (id === 0) return 'الأدمن';
    if (!cache.has(id)) cache.set(id, db.prepare('SELECT name FROM ops_users WHERE id=?').get(id)?.name || '؟');
    return cache.get(id);
  };
})();

router.use(express.json({ limit: '1mb' }));

const fails = new Map();
router.post('/api/login', (req, res) => {
  const ip = req.ip;
  const f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 6 && Date.now() - f.t < 15 * 60000) return res.status(429).json({ error: 'محاولات كتير، استنى ربع ساعة' });
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  let user = null;
  if (username.toLowerCase() === 'admin') {
    const a = Buffer.from(password), b = Buffer.from(process.env.ADMIN_PASSWORD || '');
    if (b.length && a.length === b.length && crypto.timingSafeEqual(a, b)) user = ADMIN;
  } else {
    const u = db.prepare('SELECT * FROM ops_users WHERE username=?').get(username);
    if (u && u.active && checkPass(password, u.pass_hash)) user = u;
  }
  if (!user) { fails.set(ip, { n: f.n + 1, t: Date.now() }); return res.status(401).json({ error: 'اسم المستخدم أو كلمة السر غلط' }); }
  fails.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO ops_sessions (token, user_id, last_seen) VALUES (?, ?, datetime('now'))").run(token, user.id);
  if (user.id) db.prepare("UPDATE ops_users SET last_login=datetime('now') WHERE id=?").run(user.id);
  res.cookie('ops', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 86400000 });
  res.json({ ok: true });
});
router.post('/api/logout', (req, res) => {
  if (req.cookies.ops) db.prepare('DELETE FROM ops_sessions WHERE token=?').run(req.cookies.ops);
  res.clearCookie('ops'); res.json({ ok: true });
});

router.use('/api', (req, res, next) => {
  const u = userOf(req.cookies.ops);
  if (!u) return res.status(401).json({ error: 'سجّل دخول' });
  req.user = u;
  next();
});
const wrap = (fn) => async (req, res) => {
  // أخطاء الإدخال العادية مش بتتسجل في السجل — بس مشاكل بوسطة/Shopify
  try { res.json(await fn(req, res)); } catch (e) { if (/بوسطة|Shopify|fetch|ECONN|timeout/i.test(e.message)) log('warn', 'الأوبريشن: ' + e.message); res.status(400).json({ error: e.message }); }
};
const adminOnly = (req) => { if (req.user.role !== 'admin') throw new Error('الصفحة دي للأدمن بس'); };

// ───── عن المستخدم + القوايم الثابتة ─────
router.get('/api/me', wrap((req) => ({
  user: req.user,
  statuses: ops.STATUSES, roles: ops.ROLES,
  actions: Object.fromEntries(Object.entries(ops.ACTIONS).map(([k, a]) => [k, { t: a.t, from: a.from, to: a.to, allowed: ops.can(req.user, k) }])),
  bosta: require('../clients/bosta').ready(),
  shopify: require('../jobs/analyze').shopifyReady(),
  brand: settings.get('brand_name') || 'Hotan Express',
})));

// ───── الأوردرات ─────
const QUEUES = {
  // خدمة العملاء
  to_call: { t: 'محتاجين اتصال', where: "(status='new' OR (status IN ('no_answer','postponed') AND (next_call_at IS NULL OR next_call_at<=@now)))" },
  later: { t: 'نكلمهم بعدين', where: "status IN ('no_answer','postponed') AND next_call_at>@now" },
  // أمين المخازن
  to_prepare: { t: 'محتاجة تتجهز', where: "status='confirmed'" },
  to_ship: { t: 'جاهزة تتسلم لبوسطة', where: "status='ready'" },
  returns: { t: 'مرتجعات', where: "status='returned'" },
  // متابعة الشحن
  with_bosta: { t: 'مع بوسطة', where: "status IN ('shipped','out_for_delivery')" },
  problems: { t: 'مشاكل توصيل', where: "status='delivery_failed'" },
  // للكل
  open: { t: 'كل المفتوح', where: `status IN (${ops.OPEN.map((s) => `'${s}'`).join(',')})` },
  dups: { t: 'متكررة', where: `dup_of IS NOT NULL AND status IN (${ops.OPEN.map((s) => `'${s}'`).join(',')})` },
  all: { t: 'الكل', where: '1=1' },
};
const ROLE_QUEUES = {
  support: ['to_call', 'later', 'dups', 'open', 'all'],
  warehouse: ['to_prepare', 'to_ship', 'returns', 'open', 'all'],
  shipping: ['with_bosta', 'problems', 'returns', 'open', 'all'],
  admin: ['to_call', 'to_prepare', 'to_ship', 'with_bosta', 'problems', 'returns', 'dups', 'open', 'all'],
};

function itemsOf(orderIds) {
  if (!orderIds.length) return new Map();
  const rows = db.prepare(`SELECT order_id, title, variant, qty, weight FROM ops_order_items WHERE order_id IN (${orderIds.map(() => '?').join(',')}) ORDER BY order_id, CAST(line_id AS INTEGER)`).all(...orderIds);
  const m = new Map();
  for (const r of rows) (m.get(r.order_id) || m.set(r.order_id, []).get(r.order_id)).push(r);
  return m;
}
const view = (o, items) => ({
  id: o.id, name: o.name, created_at: o.created_at, customer: o.customer, phone: o.phone, phone2: o.phone2, province: o.province, city: o.city, address: o.address,
  amount: o.amount, cod: o.cod, status: o.status, stock_state: o.stock_state, call_attempts: o.call_attempts, next_call_at: o.next_call_at,
  delivery_date: o.delivery_date, dup_of: o.dup_of, tracking: o.tracking, bosta_text: o.bosta_text, bosta_reason: o.bosta_reason, report: o.report,
  creative_id: o.creative_id, customer_orders: o.customer_orders, cancel_reason: o.cancel_reason, updated_at: o.updated_at,
  items: (items || []).map((i) => ({ title: i.title, variant: i.variant, qty: i.qty, weight: i.weight })),
});

router.get('/api/orders', wrap((req) => {
  const q = String(req.query.q || '').trim();
  const queue = QUEUES[req.query.queue] ? req.query.queue : null;
  const status = ops.STATUSES[req.query.status] ? req.query.status : null;
  const range = req.query.range ? rangeOf(req.query.range) : null;
  const where = [], args = { now: new Date().toISOString() };
  if (queue) where.push(QUEUES[queue].where);
  if (status) { where.push('status=@status'); args.status = status; }
  if (range?.from) { where.push('date>=@from AND date<=@to'); args.from = range.from; args.to = range.to; }
  if (q) {
    const digits = q.replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
    where.push(`(name LIKE @q OR customer LIKE @q OR tracking LIKE @q${digits.length >= 4 ? ' OR phone LIKE @d OR phone2 LIKE @d' : ''})`);
    args.q = `%${q.replace(/^#/, '')}%`; if (digits.length >= 4) args.d = `%${digits.replace(/^20/, '').replace(/^0/, '')}%`;
  }
  // ترتيب حسب الشغل: اللي مستني أكتر الأول في طوابير الشغل، والأحدث الأول في الباقي
  const order = ['to_call', 'to_prepare', 'to_ship', 'problems', 'returns'].includes(queue) ? 'created_at ASC' : queue === 'later' ? 'next_call_at ASC' : 'created_at DESC';
  const rows = qa(`SELECT * FROM ops_orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT 300`, args);
  const items = itemsOf(rows.map((r) => r.id));
  return { orders: rows.map((o) => view(o, items.get(o.id))), queue, total: rows.length };
}));

router.get('/api/orders/:id', wrap((req) => {
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=? OR name=?').get(req.params.id, req.params.id);
  if (!o) throw new Error('الأوردر مش موجود');
  const items = db.prepare('SELECT * FROM ops_order_items WHERE order_id=? ORDER BY CAST(line_id AS INTEGER)').all(o.id)
    .map((i) => ({ ...i, stock: ops.stockRow(db.prepare('SELECT * FROM ops_stock WHERE key=?').get(i.stock_key) || { key: i.stock_key, on_hand: 0, tracked: 0 }) }));
  const events = db.prepare('SELECT * FROM ops_events WHERE order_id=? ORDER BY id DESC').all(o.id).map((e) => ({ ...e, who: nameOf(e.user_id) }));
  const history = o.phone ? db.prepare('SELECT name, status, created_at, amount FROM ops_orders WHERE phone=? AND id<>? ORDER BY created_at DESC LIMIT 10').all(o.phone, o.id) : [];
  const creative = o.creative_id ? db.prepare('SELECT c.id, c.angle, p.name product FROM creatives c JOIN products p ON p.id=c.product_id WHERE c.id=?').get(o.creative_id) : null;
  return { order: { ...view(o, items), email: o.email, customer_note: o.customer_note, shipping: o.shipping, financial: o.financial, source: o.source, bosta_state: o.bosta_state, bosta_at: o.bosta_at,
    confirmed_by: o.confirmed_by != null ? nameOf(o.confirmed_by) : null, cancelled_by: o.cancelled_by != null ? nameOf(o.cancelled_by) : null, cancelled_at: o.cancelled_at,
    track_url: o.tracking ? require('../clients/bosta').trackUrl(o.tracking) : null, creative }, items, events, history };
}));

router.post('/api/orders/:id/action', wrap((req) => {
  const o = ops.doAction(req.user, req.params.id, String(req.body.action || ''), req.body);
  return { ok: true, status: o.status, message: `اتسجل ✅ — الحالة دلوقتي: ${ops.STATUSES[o.status].t}` };
}));
router.post('/api/orders/:id/force', wrap((req) => {
  const o = ops.forceStatus(req.user, req.params.id, String(req.body.status || ''), String(req.body.note || '').trim());
  return { ok: true, message: `الحالة بقت «${ops.STATUSES[o.status].t}» ✅` };
}));
router.post('/api/orders/:id/note', wrap((req) => {
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) throw new Error('اكتب الملاحظة');
  const o = db.prepare('SELECT id, status FROM ops_orders WHERE id=?').get(req.params.id);
  if (!o) throw new Error('الأوردر مش موجود');
  ops.event(o.id, req.user.id, 'note', text);
  // تقرير خدمة العملاء بيظهر قدام الأوردر في القايمة
  if (['support', 'admin'].includes(req.user.role) && req.body.report) db.prepare("UPDATE ops_orders SET report=?, updated_at=datetime('now') WHERE id=?").run(text, o.id);
  return { ok: true, message: 'الملاحظة اتسجلت ✅' };
}));
// تعديل بيانات التوصيل (خدمة العملاء / الأدمن)
router.post('/api/orders/:id/edit', wrap((req) => {
  if (!['support', 'admin', 'shipping'].includes(req.user.role)) throw new Error('الأكشن ده مش من صلاحياتك');
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(req.params.id);
  if (!o) throw new Error('الأوردر مش موجود');
  const F = { phone: 'التليفون', phone2: 'تليفون تاني', address: 'العنوان', city: 'المنطقة', province: 'المحافظة', delivery_date: 'ميعاد التسليم' };
  const changes = [];
  for (const [k, label] of Object.entries(F)) {
    if (!(k in req.body)) continue;
    let v = String(req.body[k] ?? '').trim().slice(0, 300) || null;
    if ((k === 'phone' || k === 'phone2') && v) v = ops.normPhone(v);
    if (v === (o[k] ?? null)) continue;
    db.prepare(`UPDATE ops_orders SET ${k}=?, updated_at=datetime('now') WHERE id=?`).run(v, o.id);
    changes.push(`${label}: ${o[k] || '—'} ← ${v || '—'}`);
  }
  if (changes.length) ops.event(o.id, req.user.id, 'edit', changes.join('\n'));
  return { ok: true, message: changes.length ? 'البيانات اتعدلت ✅' : 'مفيش حاجة اتغيرت' };
}));
router.post('/api/orders/:id/bosta', wrap(async (req) => {
  const o = await ops.createShipment(req.user, req.params.id);
  return { ok: true, tracking: o.tracking, message: `اتعملت الشحنة على بوسطة ✅ رقم التتبع ${o.tracking}` };
}));
router.post('/api/orders/:id/bosta/refresh', wrap(async (req) => {
  const o = await ops.refreshBosta(req.params.id);
  return { ok: true, message: `بوسطة: ${o?.bosta_text || '—'}` };
}));

// ───── الأرقام: الطوابير + المؤشرات ─────
router.get('/api/summary', wrap((req) => {
  const role = req.user.role;
  const args = { now: new Date().toISOString() };
  const queues = (ROLE_QUEUES[role] || []).map((k) => ({ key: k, t: QUEUES[k].t, n: k === 'all' ? null : q1(`SELECT COUNT(*) n FROM ops_orders WHERE ${QUEUES[k].where}`, args).n }));
  const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM ops_orders GROUP BY status').all().map((r) => [r.status, r.n]));
  const range = rangeOf(req.query.range || 'today');
  const rw = range.from ? ' AND date>=@from AND date<=@to' : '';
  const ra = range.from ? { from: range.from, to: range.to } : {};
  const k = q1(`SELECT COUNT(*) total,
      SUM(status NOT IN ('new','no_answer','postponed','cancelled')) confirmed,
      SUM(status='cancelled') cancelled,
      SUM(status='delivered') delivered,
      SUM(status IN ('returned','return_received')) returned,
      SUM(status IN ('new','no_answer','postponed')) pending,
      COALESCE(SUM(CASE WHEN status='delivered' THEN cod ELSE 0 END),0) collected,
      COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned','return_received') THEN amount ELSE 0 END),0) value
    FROM ops_orders WHERE 1=1${rw}`, ra);
  for (const f of ['confirmed', 'cancelled', 'delivered', 'returned', 'pending']) k[f] = k[f] || 0;
  const decided = (k.confirmed || 0) + (k.cancelled || 0);
  const finished = (k.delivered || 0) + (k.returned || 0);
  const kpi = { ...k, range,
    confirm_rate: decided ? Math.round(100 * k.confirmed / decided) : null,
    delivery_rate: finished ? Math.round(100 * k.delivered / finished) : null,
    return_rate: finished ? Math.round(100 * k.returned / finished) : null };
  // النهارده بالأحداث (اللي اتعمل فعلًا النهارده، مش أوردرات النهارده)
  const tb = utcBounds(rangeOf('today').from, rangeOf('today').to);
  const evToday = Object.fromEntries(db.prepare('SELECT kind, COUNT(*) n FROM ops_events WHERE created_at>=? AND created_at<? GROUP BY kind').all(tb.start, tb.end).map((r) => [r.kind, r.n]));
  const lowStock = db.prepare('SELECT * FROM ops_stock WHERE tracked=1').all().map(ops.stockRow).filter((s) => s.low).length;
  return { queues, byStatus, kpi, today: evToday, lowStock, last_sync: require('../jobs/util').getState('ops_poll_at') };
}));

// أداء كل موظف (للأدمن)
router.get('/api/team', wrap((req) => {
  adminOnly(req);
  const range = rangeOf(req.query.range || 'today');
  const b = range.from ? utcBounds(range.from, range.to) : null;
  const rows = qa(`SELECT user_id, kind, COUNT(*) n FROM ops_events WHERE user_id IS NOT NULL ${b ? 'AND created_at>=@start AND created_at<@end' : ''} GROUP BY user_id, kind`, b || {});
  const users = [{ ...ADMIN }, ...db.prepare('SELECT id, username, name, role, active, last_login FROM ops_users ORDER BY id').all()];
  return { range, team: users.map((u) => {
    const acts = Object.fromEntries(rows.filter((r) => r.user_id === u.id).map((r) => [r.kind, r.n]));
    return { ...u, acts, total: Object.values(acts).reduce((a, b) => a + b, 0) };
  }).filter((u) => u.id !== 0 || Object.keys(u.acts).length) };
}));

// ───── قايمة التجهيز للمخزن: كل القطع المطلوبة للأوردرات اللي اتأكدت ─────
router.get('/api/picking', wrap(() => {
  const rows = db.prepare(`SELECT i.stock_key, i.title, i.variant, SUM(i.qty) qty, COUNT(DISTINCT o.id) orders, GROUP_CONCAT(o.name, '، ') names
    FROM ops_order_items i JOIN ops_orders o ON o.id=i.order_id WHERE o.status='confirmed' GROUP BY i.stock_key ORDER BY i.title, i.variant`).all();
  return { items: rows.map((r) => ({ ...r, stock: ops.stockRow(db.prepare('SELECT * FROM ops_stock WHERE key=?').get(r.stock_key) || { key: r.stock_key, on_hand: 0, tracked: 0 }) })),
    orders: db.prepare("SELECT COUNT(*) n FROM ops_orders WHERE status='confirmed'").get().n };
}));

// ───── الستوك ─────
router.get('/api/stock', wrap(() => {
  const rows = db.prepare('SELECT * FROM ops_stock ORDER BY title, variant').all().map(ops.stockRow);
  return { items: rows, low_default: Number(settings.get('ops_low_stock')) || 0,
    totals: { on_hand: rows.reduce((a, r) => a + r.on_hand, 0), reserved: rows.reduce((a, r) => a + r.reserved, 0), low: rows.filter((r) => r.low).length } };
}));
// الأدمن بس هو اللي بيزوّد الكمية (أو يصلّحها بعد جرد)
router.post('/api/stock/adjust', wrap((req) => {
  adminOnly(req);
  const key = String(req.body.key || '');
  const s = db.prepare('SELECT * FROM ops_stock WHERE key=?').get(key);
  if (!s) throw new Error('الصنف مش موجود');
  const mode = req.body.mode === 'set' ? 'set' : 'add';
  const n = Math.round(Number(req.body.qty));
  if (!Number.isFinite(n)) throw new Error('اكتب رقم');
  const note = String(req.body.note || '').trim().slice(0, 300);
  let delta;
  if (mode === 'set') { if (n < 0) throw new Error('الكمية متبقاش بالسالب'); delta = n - s.on_hand; if (!note) throw new Error('اكتب سبب التعديل (مثلًا: جرد)'); }
  else { if (n <= 0) throw new Error('الزيادة لازم تكون أكبر من صفر'); delta = n; }
  ops.moveStock(key, delta, mode === 'set' ? 'جرد / تعديل' : 'زيادة من الأدمن', null, req.user.id, note);
  db.prepare('UPDATE ops_stock SET tracked=1 WHERE key=?').run(key);
  const r = ops.stockRow(db.prepare('SELECT * FROM ops_stock WHERE key=?').get(key));
  return { ok: true, item: r, message: `${s.title || ''}${s.variant ? ' — ' + s.variant : ''}: الموجود بقى ${r.on_hand} (المتاح ${r.available}) ✅` };
}));
router.post('/api/stock/alert', wrap((req) => {
  adminOnly(req);
  const v = req.body.low_alert === '' || req.body.low_alert == null ? null : Math.max(0, Math.round(Number(req.body.low_alert)));
  db.prepare('UPDATE ops_stock SET low_alert=? WHERE key=?').run(v, String(req.body.key || ''));
  return { ok: true, message: 'حد التنبيه اتحفظ ✅' };
}));
router.get('/api/stock/moves', wrap((req) => {
  const rows = db.prepare(`SELECT m.*, o.name order_name FROM ops_stock_moves m LEFT JOIN ops_orders o ON o.id=m.order_id WHERE m.key=? ORDER BY m.id DESC LIMIT 100`).all(String(req.query.key || ''));
  return rows.map((m) => ({ ...m, who: nameOf(m.user_id) }));
}));
// كل المنتجات والمقاسات من Shopify (عشان تحط ستوك لصنف قبل ما ييجي عليه أوردر)
router.post('/api/stock/sync-shopify', wrap(async (req) => {
  adminOnly(req);
  const shopify = require('../clients/shopify');
  let after = null, n = 0;
  for (let page = 0; page < 20; page++) {
    const d = await shopify.gql(`query($after: String) { products(first: 50, after: $after, query: "status:active") { pageInfo { hasNextPage endCursor }
      nodes { title variants(first: 100) { nodes { id title sku } } } } }`, { after });
    for (const p of d.products.nodes) for (const v of p.variants.nodes) {
      ops.ensureStock(ops.stockKey({ variant_id: v.id }), { title: p.title, variant: v.title === 'Default Title' ? null : v.title, sku: v.sku });
      n++;
    }
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return { ok: true, message: `اتسحب ${n} صنف من Shopify ✅` };
}));

// ───── اليوزرات (الأدمن بس) ─────
const ROLES_OK = ['support', 'warehouse', 'shipping', 'admin'];
router.get('/api/users', wrap((req) => { adminOnly(req); return db.prepare('SELECT id, username, name, role, active, last_login, created_at FROM ops_users ORDER BY id').all(); }));
router.post('/api/users', wrap((req) => {
  adminOnly(req);
  const username = String(req.body.username || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const role = String(req.body.role || '');
  const pw = String(req.body.password || '');
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('اسم المستخدم: حروف إنجليزي صغيرة وأرقام بس (٣ حروف على الأقل)');
  if (username === 'admin') throw new Error('الاسم ده محجوز للأدمن الرئيسي');
  if (!name) throw new Error('اكتب اسم الموظف');
  if (!ROLES_OK.includes(role)) throw new Error('اختار الدور');
  if (pw.length < 6) throw new Error('كلمة السر ٦ حروف على الأقل');
  if (db.prepare('SELECT 1 FROM ops_users WHERE username=?').get(username)) throw new Error('اسم المستخدم ده موجود');
  db.prepare('INSERT INTO ops_users (username, name, role, pass_hash) VALUES (?,?,?,?)').run(username, name, role, hashPass(pw));
  log('info', `الأوبريشن: يوزر جديد ${username} (${role})`);
  return { ok: true, message: `اتعمل يوزر «${name}» ✅` };
}));
router.put('/api/users/:id', wrap((req) => {
  adminOnly(req);
  const u = db.prepare('SELECT * FROM ops_users WHERE id=?').get(req.params.id);
  if (!u) throw new Error('اليوزر مش موجود');
  if ('name' in req.body && String(req.body.name).trim()) db.prepare('UPDATE ops_users SET name=? WHERE id=?').run(String(req.body.name).trim(), u.id);
  if ('role' in req.body) { if (!ROLES_OK.includes(req.body.role)) throw new Error('دور غلط'); db.prepare('UPDATE ops_users SET role=? WHERE id=?').run(req.body.role, u.id); }
  if ('active' in req.body) {
    db.prepare('UPDATE ops_users SET active=? WHERE id=?').run(req.body.active ? 1 : 0, u.id);
    if (!req.body.active) db.prepare('DELETE FROM ops_sessions WHERE user_id=?').run(u.id);
  }
  if (req.body.password) {
    if (String(req.body.password).length < 6) throw new Error('كلمة السر ٦ حروف على الأقل');
    db.prepare('UPDATE ops_users SET pass_hash=? WHERE id=?').run(hashPass(req.body.password), u.id);
    db.prepare('DELETE FROM ops_sessions WHERE user_id=?').run(u.id);
  }
  return { ok: true, message: 'اتحفظ ✅' };
}));

// ───── الإعدادات (الأدمن) ─────
const OPS_KEYS = ['bosta_api_key', 'bosta_package_desc', 'ops_low_stock', 'ops_recall_hours'];
router.get('/api/settings', wrap((req) => {
  adminOnly(req);
  const v = settings.publicView();
  const B = require('../clients/bosta');
  return { ...Object.fromEntries(OPS_KEYS.map((k) => [k, v[k]])), bosta_webhook_url: B.webhookUrl(), bosta_webhook_secret: B.webhookSecret(),
    shopify_webhook: require('../jobs/util').getState('ops_webhooks') || null };
}));
router.post('/api/settings', wrap((req) => {
  adminOnly(req);
  settings.setMany(Object.fromEntries(Object.entries(req.body).filter(([k]) => OPS_KEYS.includes(k))));
  return { ok: true, message: 'اتحفظ ✅' };
}));
router.post('/api/settings/test-bosta', wrap(async (req) => {
  adminOnly(req);
  const c = await require('../clients/bosta').cityFor('Cairo');
  return { ok: true, message: c ? `بوسطة متوصلة ✅ (القاهرة = ${c.code || c.name})` : 'بوسطة ردت بس مش لاقي القاهرة في المدن — كلمني' };
}));

// سحب الأوردرات من Shopify دلوقتي
router.post('/api/sync', wrap(async () => {
  const r = await ops.pollShopify();
  return { ok: true, message: r?.added ? `وصل ${r.added} أوردر جديد ✅` : 'مفيش أوردرات جديدة' };
}));

// ───── الصفحة نفسها ─────
// أيقونة التاب (favicon) — نفس أيقونة المنصة من public/
for (const f of ['favicon.svg', 'favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png']) router.get('/' + f, (req, res) => { res.setHeader('Cache-Control', 'public, max-age=604800'); res.sendFile(path.join(PUB, f)); });
router.get('/style.css', (req, res) => res.sendFile(path.join(PUB, 'style.css')));
router.use(express.static(path.join(PUB, 'ops-old'), { index: 'index.html' }));
router.use((req, res) => (req.method === 'GET' && !req.path.startsWith('/api') ? res.sendFile(path.join(PUB, 'ops-old', 'index.html')) : res.status(404).json({ error: 'مش موجود' })));

module.exports = router;
