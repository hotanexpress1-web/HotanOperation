// سيستم الأوبريشن الجديد — على /ops و operation.<الدومين> (المواصفات: docs/OPS_SPEC.md)
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const settings = require('../settings');
const { db, log, SECTIONS, BUILT, cairoDay, monthOf } = require('./db');
const hr = require('./hr');
const stock = require('./stock');
const orders = require('./orders');

const router = express.Router();
const PUB = path.join(__dirname, '..', '..', 'public');
const COOKIE = 'op';

function userOf(token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM op_sessions WHERE token=?').get(token);
  if (!s) return null;
  if (s.user_id === 0) return { ...hr.ADMIN };
  const u = hr.getUser(s.user_id);
  return u && u.active ? u : null;
}
const nameOf = (id) => (id == null ? 'السيستم' : id === 0 ? 'الأدمن' : db.prepare('SELECT name FROM op_users WHERE id=?').get(id)?.name || '؟');

router.use(express.json({ limit: '2mb' }));

// ───── الدخول ─────
const fails = new Map();
router.post('/api/login', (req, res) => {
  const ip = req.ip;
  const f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 6 && Date.now() - f.t < 15 * 60000) return res.status(429).json({ error: 'محاولات كتير، استنى ربع ساعة' });
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  let user = null;
  if (username.toLowerCase() === 'admin') {
    const a = Buffer.from(password), b = Buffer.from(process.env.ADMIN_PASSWORD || '');
    if (b.length && a.length === b.length && crypto.timingSafeEqual(a, b)) user = hr.ADMIN;
  } else {
    const u = db.prepare('SELECT * FROM op_users WHERE username=?').get(username);
    if (u && u.active && hr.checkPass(password, u.pass_hash)) user = u;
  }
  if (!user) { fails.set(ip, { n: f.n + 1, t: Date.now() }); return res.status(401).json({ error: 'اسم المستخدم أو كلمة السر غلط' }); }
  fails.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO op_sessions (token, user_id, last_seen) VALUES (?, ?, datetime('now'))").run(token, user.id);
  if (user.id) db.prepare("UPDATE op_users SET last_login=datetime('now') WHERE id=?").run(user.id);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 86400000 });
  res.json({ ok: true });
});
router.post('/api/logout', (req, res) => {
  if (req.cookies?.[COOKIE]) db.prepare('DELETE FROM op_sessions WHERE token=?').run(req.cookies[COOKIE]);
  res.clearCookie(COOKIE); res.json({ ok: true });
});
router.use('/api', (req, res, next) => {
  const u = userOf(req.cookies?.[COOKIE]);
  if (!u) return res.status(401).json({ error: 'سجّل دخول' });
  req.user = u;
  next();
});
const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e) {
    if (!/^[؀-ۿ«]/.test(e.message)) log('warn', 'الأوبريشن: ' + e.message);
    if (!res.headersSent) res.status(400).json({ error: e.message });
  }
};
const need = (req, sec) => { if (!hr.canSee(req.user, sec)) throw new Error('القسم ده مش من صلاحياتك'); };
const needAny = (req, ...secs) => { if (!secs.some((s) => hr.canSee(req.user, s))) throw new Error('القسم ده مش من صلاحياتك'); };
const adminOnly = (req) => { if (!req.user.is_admin) throw new Error('ده للأدمن بس'); };
const moneyOnly = (req) => { if (!hr.isMoneyUser(req.user)) throw new Error('ده للأدمن أو المحاسب بس'); };
const sendXlsx = (res, name, sheets) => {
  const buf = require('../xlsx').build(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="file.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.end(buf);
};

// ───── أنا ─────
router.get('/api/me', wrap((req) => {
  const u = req.user;
  const open = u.id ? hr.openSession(u.id) : null;
  return {
    user: { id: u.id, username: u.username, name: u.name, emp_no: u.emp_no || null, is_admin: !!u.is_admin, is_accountant: !!u.is_accountant, bank_cost: !!(u.is_admin || u.bank_cost), main: !!u.main,
      sections: SECTIONS.map((s) => s.key).filter((k) => hr.canSee(u, k)) },
    sections: SECTIONS, built: BUILT,
    attendance: u.id ? { open: open ? { in_at: open.in_at } : null } : null,
    brand: settings.get('brand_name') || 'Hotan Express',
    today: cairoDay(),
  };
}));
// الحضور والانصراف (لكل موظف، من أي مكان)
router.post('/api/attendance/in', wrap((req) => { const r = hr.checkIn(req.user); return { ok: true, ...r, message: 'اتسجل حضورك ✅' }; }));
router.post('/api/attendance/out', wrap((req) => { const r = hr.checkOut(req.user); return { ok: true, ...r, message: `اتسجل انصرافك ✅ (${r.hours} ساعة)` }; }));
router.get('/api/attendance/mine', wrap((req) => {
  if (!req.user.id) return { payroll: null };
  const p = hr.payroll(req.user.id, String(req.query.month || monthOf()));
  return { payroll: p };
}));

// ───── المستخدمين ─────
router.get('/api/users', wrap((req) => {
  need(req, 'users');
  const today = cairoDay();
  const rows = db.prepare('SELECT * FROM op_users ORDER BY active DESC, id').all().map(hr.pub);
  const att = db.prepare('SELECT user_id, MIN(in_at) first_in, MAX(COALESCE(out_at, \'\')) last_out, SUM(out_at IS NULL) open FROM op_attendance WHERE day=? GROUP BY user_id').all(today);
  const am = new Map(att.map((a) => [a.user_id, a]));
  return { users: rows.map((u) => ({ ...u, today: am.get(u.id) || null })), can_edit: !!req.user.is_admin, can_money: hr.isMoneyUser(req.user) };
}));
router.post('/api/users', wrap((req) => { adminOnly(req); const u = hr.createUser(req.body || {}); return { ok: true, user: u, message: `اتعمل يوزر «${u.name}» ✅` }; }));
router.put('/api/users/:id', wrap((req) => { adminOnly(req); const u = hr.updateUser(Number(req.params.id), req.body || {}); return { ok: true, user: u, message: 'اتحفظ ✅' }; }));

// حضور موظف (شهر) + تعديل
router.get('/api/payroll/:id', wrap((req) => { need(req, 'users'); return hr.payroll(Number(req.params.id), String(req.query.month || monthOf())); }));
router.post('/api/attendance/edit', wrap((req) => { moneyOnly(req); hr.editSession(req.user, req.body || {}); return { ok: true, message: 'اتحفظ ✅' }; }));
router.delete('/api/attendance/:id', wrap((req) => { moneyOnly(req); hr.deleteSession(Number(req.params.id)); return { ok: true, message: 'اتمسح ✅' }; }));
router.post('/api/excused', wrap((req) => { moneyOnly(req); hr.setExcused(req.user, req.body || {}); return { ok: true, message: 'اتحفظ ✅' }; }));
router.get('/api/excused', wrap((req) => {
  need(req, 'users');
  const m = String(req.query.month || monthOf());
  return db.prepare('SELECT e.*, COALESCE(u.name, \'الكل\') name FROM op_excused e LEFT JOIN op_users u ON u.id=e.user_id WHERE e.day LIKE ? ORDER BY e.day').all(m + '-%');
}));

// المرتبات
router.get('/api/payroll', wrap((req) => { need(req, 'users'); return hr.payrollAll(String(req.query.month || monthOf())); }));
router.get('/api/payroll-excel', wrap((req, res) => {
  need(req, 'users');
  const month = String(req.query.month || monthOf());
  const ids = String(req.query.users || '').split(',').map(Number).filter(Boolean);
  const name = ids.length === 1 ? `مرتب ${db.prepare('SELECT name FROM op_users WHERE id=?').get(ids[0])?.name || ''} ${month}.xlsx` : `المرتبات ${month}.xlsx`;
  sendXlsx(res, name, hr.payrollSheets(month, ids));
}));
router.post('/api/money', wrap((req) => { hr.addMoney(req.user, req.body || {}); return { ok: true, message: `اتسجل ✅${req.body?.kind !== 'bonus' ? ' — واتسجل صادر في الحسابات' : ''}` }; }));
router.delete('/api/money/:id', wrap((req) => { hr.deleteMoney(req.user, Number(req.params.id)); return { ok: true, message: 'اتمسح ✅' }; }));

// ───── المخزون ─────
router.get('/api/products', wrap((req) => {
  need(req, 'stock');
  return db.prepare('SELECT * FROM op_products ORDER BY active DESC, name').all().map((p) => ({ ...p, sizes: JSON.parse(p.sizes), colors: JSON.parse(p.colors) }));
}));
router.post('/api/products', wrap((req) => { need(req, 'stock'); const p = stock.saveProduct(req.body || {}); return { ok: true, product: p, message: `اتضاف «${p.name}» ✅` }; }));
router.put('/api/products/:id', wrap((req) => { need(req, 'stock'); const p = stock.saveProduct(req.body || {}, Number(req.params.id)); return { ok: true, product: p, message: 'اتحفظ ✅' }; }));
router.post('/api/products/sync-shopify', wrap(async (req) => {
  need(req, 'stock');
  const r = await stock.syncShopify();
  return { ok: true, ...r, message: `Shopify ✅ — ${r.made} منتج جديد، ${r.updated} اتحدّث` };
}));
router.get('/api/stock', wrap((req) => { need(req, 'stock'); return stock.stockList({ q: req.query.q || '' }); }));
router.get('/api/stock/moves', wrap((req) => {
  need(req, 'stock');
  return stock.moves({ product_id: req.query.product_id, color: String(req.query.color || ''), size: String(req.query.size || '') }).map((m) => ({ ...m, who: nameOf(m.user_id) }));
}));
router.post('/api/stock/writeoff', wrap((req) => {
  need(req, 'stock');
  const b = req.body || {};
  const p = stock.getProduct(Number(b.product_id));
  if (!p) throw new Error('اختار المنتج');
  const { color, size } = stock.checkVariant(p, b.color, b.size);
  if (!String(b.note || '').trim()) throw new Error('اكتب السبب (تالف / جرد …)');
  const r = stock.consume({ product_id: p.id, color, size, qty: b.qty, reason: 'writeoff', ref_type: 'writeoff', ref_id: Date.now(), user_id: req.user.id, note: String(b.note).trim().slice(0, 300) });
  return { ok: true, message: `اتخصم ✅ — الباقي ${r.after}` };
}));
router.get('/api/batches', wrap((req) => { need(req, 'stock'); return stock.batchList().map((b) => ({ ...b, who: nameOf(b.created_by) })); }));
router.post('/api/batches', wrap((req) => {
  need(req, 'stock');
  const r = stock.addBatch(req.user, req.body || {});
  return { ok: true, ...r, message: `الباتش اتسجل ✅${req.body?.opening ? ' (رصيد افتتاحي)' : ` — واتسجل صادر ${Math.round(r.total)} ج في الحسابات`}` };
}));
router.delete('/api/batches/:id', wrap((req) => { adminOnly(req); const b = stock.deleteBatch(Number(req.params.id)); return { ok: true, message: `الباتش ${b.batch_no} اتمسح ✅` }; }));
router.get('/api/stock-excel', wrap((req, res) => {
  need(req, 'stock');
  const s = stock.stockList();
  const rows = [];
  for (const p of s.products) for (const v of p.variants) rows.push([p.name, stock.label(v.color), stock.label(v.size), v.qty, v.value, v.lots.map((l) => `${l.batch_no}: ${l.remaining}×${l.unit_cost}`).join(' / '), p.sale_price]);
  sendXlsx(res, `المخزون ${cairoDay()}.xlsx`, [{ name: 'المخزون', columns: [{ header: 'المنتج', width: 26 }, { header: 'اللون' }, { header: 'المقاس' }, { header: 'الكمية' }, { header: 'قيمة الشراء', money: true }, { header: 'الباتشات (الباقي × السعر)', width: 40 }, { header: 'سعر البيع', money: true }], rows }]);
}));

// ───── تسجيل الأوردر (العملاء + الفواتير) ─────
router.get('/api/invoice-meta', wrap((req) => { needAny(req, 'invoices', 'confirm'); return { govs: orders.GOVS, products: orders.productsForInvoice() }; }));
router.get('/api/customers', wrap((req) => { need(req, 'invoices'); return orders.customers({ q: req.query.q || '', limit: Number(req.query.limit) || 50 }); }));
router.post('/api/customers', wrap((req) => { need(req, 'invoices'); const c = orders.saveCustomer(req.user, req.body || {}); return { ok: true, customer: c, message: `اتضاف العميل «${c.name}» ✅` }; }));
router.put('/api/customers/:id', wrap((req) => { need(req, 'invoices'); const c = orders.saveCustomer(req.user, req.body || {}, Number(req.params.id)); return { ok: true, customer: c, message: 'اتحفظ ✅' }; }));
router.get('/api/invoices', wrap((req) => {
  need(req, 'invoices');
  const r = orders.list(req.query);
  return { ...r, rows: r.rows.map((o) => ({ ...o, who: nameOf(o.created_by) })) };
}));
router.get('/api/invoices/:id', wrap((req) => {
  needAny(req, 'invoices', 'confirm');
  const o = orders.get(Number(req.params.id));
  if (!o) throw new Error('الفاتورة مش موجودة');
  return { ...o, who: nameOf(o.created_by), can_edit: orders.OPEN.includes(o.status), can_cancel: hr.canSee(req.user, 'invoices') && orders.canCancel(req.user, o), events: orders.events(o.id).map((e) => ({ ...e, who: nameOf(e.user_id) })) };
}));
router.post('/api/invoices', wrap((req) => { need(req, 'invoices'); const o = orders.create(req.user, req.body || {}); return { ok: true, id: o.id, code: o.code, message: `اتسجلت الفاتورة ${o.code} ✅` }; }));
router.put('/api/invoices/:id', wrap((req) => { needAny(req, 'invoices', 'confirm'); const o = orders.update(req.user, Number(req.params.id), req.body || {}); return { ok: true, id: o.id, message: `اتعدلت الفاتورة ${o.code} ✅` }; }));
router.post('/api/invoices/:id/cancel', wrap((req) => { need(req, 'invoices'); const o = orders.cancel(req.user, Number(req.params.id), req.body?.reason); return { ok: true, message: `اتلغت الفاتورة ${o.code}` }; }));

// ───── تأكيد الأوردرات ─────
router.get('/api/confirm', wrap((req) => {
  need(req, 'confirm');
  const r = orders.confirmList(req.query);
  return { ...r, rows: r.rows.map((o) => ({ ...o, by: o.status_at ? nameOf(o.status_by) : null, can_undo: orders.canUndo(req.user, o) })) };
}));
router.post('/api/confirm/:id/status', wrap((req) => {
  need(req, 'confirm');
  const r = orders.setStatus(req.user, Number(req.params.id), req.body || {});
  return { ok: true, message: `${r.order.code} ← ${orders.STATUS[r.order.status]}${r.negative.length ? ` — ⚠️ المخزون بقى بالسالب: ${r.negative.join('، ')}` : ''}` };
}));
router.post('/api/confirm/:id/note', wrap((req) => { need(req, 'confirm'); orders.addNote(req.user, Number(req.params.id), req.body?.note); return { ok: true, message: 'اتحفظ ✅' }; }));

// ───── بنك المنتجات (كتالوج المورد: الموظف يشوف الصور والفيديوهات ويكمّل البيانات) ─────
const bank = require('../jobs/bank');
bank.mountStaff(router, { wrap, need });
// على operation.<الدومين> مفيش /media بتاع اللوحة
router.use('/media/bank', express.static(bank.DIR, { maxAge: '7d', index: false }), (req, res) => res.status(404).end());

// ───── الإعدادات (الأدمن) ─────
const SET_KEYS = ['op_work_days', 'op_ot_rate', 'op_low_stock', 'op_recall_hours'];
router.get('/api/settings', wrap((req) => { adminOnly(req); return Object.fromEntries(SET_KEYS.map((k) => [k, settings.get(k)])); }));
router.post('/api/settings', wrap((req) => {
  adminOnly(req);
  const b = req.body || {};
  if ('op_work_days' in b && !(Number(b.op_work_days) >= 1 && Number(b.op_work_days) <= 31)) throw new Error('أيام الشغل: من 1 لـ 31');
  if ('op_ot_rate' in b && !(Number(b.op_ot_rate) >= 0)) throw new Error('معامل الأوفر تايم: رقم');
  if ('op_recall_hours' in b && (String(b.op_recall_hours).trim() === '' || !(Number(b.op_recall_hours) >= 0))) throw new Error('ساعات الرجوع: رقم');
  settings.setMany(Object.fromEntries(Object.entries(b).filter(([k]) => SET_KEYS.includes(k))));
  return { ok: true, message: 'اتحفظ ✅' };
}));

// ───── الصفحة ─────
// السكريبت والتصميم عليهم ?v=<بصمة> فبيتحفظوا على الجهاز، والصفحة نفسها المتصفح بيسأل عليها كل مرة (src/assets.js)
const assets = require('../assets');
const OPS_HTML = path.join(PUB, 'ops', 'index.html');
// أيقونة التاب (favicon) — نفس أيقونة المنصة من public/
for (const f of ['favicon.svg', 'favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png']) router.get('/' + f, (req, res) => { res.setHeader('Cache-Control', 'public, max-age=604800'); res.sendFile(path.join(PUB, f)); });
for (const f of ['style.css', 'bank.js', 'i18n.js']) router.get('/' + f, (req, res) => assets.sendAsset(req, res, path.join(PUB, f)));
router.get('/sw.js', (req, res) => assets.sendSw(res, req.baseUrl ? req.baseUrl + '/' : '/'));
router.get(['/', '/index.html'], (req, res) => assets.sendPage(res, OPS_HTML));
router.use(express.static(path.join(PUB, 'ops'), { index: false, setHeaders: assets.cacheHeaders }));
router.use((req, res) => (req.method === 'GET' && !req.path.startsWith('/api') ? assets.sendPage(res, OPS_HTML) : res.status(404).json({ error: 'مش موجود' })));

module.exports = router;
