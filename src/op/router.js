// سيستم الأوبريشن الجديد — على /ops و operation.<الدومين> (المواصفات: docs/OPS_SPEC.md)
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const settings = require('../settings');
const { db, log, SECTIONS, BUILT, cairoDay, monthOf, WA_USER, WA_NAME } = require('./db');
const hr = require('./hr');
const stock = require('./stock');
const orders = require('./orders');
const ship = require('./ship');
const printer = require('./print');
const finance = require('./finance');
const wa = require('./whatsapp');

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
const nameOf = (id) => (id == null ? 'السيستم' : id === 0 ? 'الأدمن' : id === WA_USER ? WA_NAME : db.prepare('SELECT name FROM op_users WHERE id=?').get(id)?.name || '؟');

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
const sendXlsx = (res, name, sheets) => sendBuf(res, name, require('../xlsx').build(sheets));
const sendBuf = (res, name, buf) => {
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
    sections: SECTIONS, built: BUILT, ship: ship.SHIP, govs: orders.GOVS,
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
  return { users: rows.map((u) => ({ ...u, today: am.get(u.id) || null, follow_open: ship.openOf(u.id).n, follow_ok: ship.excused(u.id) })), can_edit: !!req.user.is_admin, can_money: hr.isMoneyUser(req.user) };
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
  return { ...r, wa_ready: wa.ready(), wa_link: wa.linkState(), wa_left: wa.bulkLeft(), rows: r.rows.map((o) => ({ ...o, wa: wa.stateOf(o.id), by: o.status_at ? nameOf(o.status_by) : null, can_undo: orders.canUndo(req.user, o) })) };
}));
router.post('/api/confirm/:id/status', wrap((req) => {
  need(req, 'confirm');
  const r = orders.setStatus(req.user, Number(req.params.id), req.body || {});
  return { ok: true, message: `${r.order.code} ← ${r.order.status === 'handed' ? (r.order.cs_back ? `«${orders.STATUS[r.order.cs_state]}»` : r.order.ship === 'cancelled' ? 'لاغي' : 'العميل أكد — رجع للمتابعة') : orders.STATUS[r.order.status]}${r.negative.length ? ` — ⚠️ المخزون بقى بالسالب: ${r.negative.join('، ')}` : ''}` };
}));
router.post('/api/confirm/:id/note', wrap((req) => { need(req, 'confirm'); orders.addNote(req.user, Number(req.params.id), req.body?.note); return { ok: true, message: 'اتحفظ ✅' }; }));

router.post('/api/confirm-whatsapp', wrap((req) => {
  need(req, 'confirm');
  const r = wa.askMany(req.user, req.body?.ids);
  const skip = [r.recent && `${r.recent} رد أو اتبعتله النهارده`, r.bad && `${r.bad} رقمه غلط`, r.closed && `${r.closed} حالته اتغيرت`].filter(Boolean).join('، ');
  if (!r.sent) throw new Error(`مفيش رسايل اتبعتت: ${skip}`);
  return { ok: true, ...r, message: `${r.sent} رسالة تأكيد في الطريق 📲${skip ? ` — اتساب: ${skip}` : ''}` };
}));
router.post('/api/confirm-whatsapp/stop', wrap((req) => { need(req, 'confirm'); return { ok: true, message: `الإرسال وقف — ${wa.stopBulk()} رسالة متبعتتش` }; }));
router.post('/api/confirm/:id/whatsapp', wrap((req) => { need(req, 'confirm'); const o = wa.askConfirm(req.user, Number(req.params.id)); return { ok: true, message: `${o.code}: رسالة التأكيد في الطريق 📲` }; }));

// ───── الطباعة ─────
const names = (rows) => rows.map((o) => ({ ...o, confirmer: o.confirmed_by != null ? nameOf(o.confirmed_by) : null }));
const pick = (req) => { const l = ship.byIds(ship.idList(req.query.ids)); if (!l.length) throw new Error('علّم على أوردر واحد على الأقل');
  // الصفحة ممكن تكون مفتوحة من بدري وحد لغى الأوردر أو سلّمه بعدها
  const bad = l.filter((o) => !['confirmed', 'new'].includes(o.status));
  if (bad.length) throw new Error(`أوردرات حالتها اتغيرت ومينفعش تتطبع: ${bad.map((o) => `${o.code} (${orders.STATUS[o.status]})`).join('، ')} — اعمل ريفريش`);
  return l; };
router.get('/api/print', wrap((req) => { need(req, 'print'); const r = printer.printList(req.query); return { ...r, rows: names(r.rows), offices: ship.offices().filter((o) => o.active).map((o) => ({ id: o.id, name: o.name })) }; }));
router.post('/api/print/mark', wrap((req) => { need(req, 'print'); printer.mark(req.user, ship.idList(req.body?.ids)); return { ok: true }; }));
router.get('/api/print-html', wrap((req, res) => { need(req, 'print'); res.type('html').send(printer.html(pick(req), req.query.size, { office: ship.office(req.query.office)?.name || '' })); }));
router.get('/api/print-excel', wrap((req, res) => {
  need(req, 'print');
  const of = ship.office(req.query.office);
  sendBuf(res, `أوردرات ${of ? of.name + ' ' : ''}${cairoDay()}.xlsx`, printer.formExcel(pick(req), { office: of?.name || '' }));
}));

// ───── مكاتب الشحن + التسليم ─────
router.get('/api/offices', wrap((req) => { needAny(req, 'handover', 'returns', 'follow'); return { offices: ship.offices(), govs: orders.GOVS, can_edit: hr.isMoneyUser(req.user) }; }));
router.post('/api/offices', wrap((req) => { moneyOnly(req); const o = ship.saveOffice(req.body || {}); return { ok: true, message: `اتضاف مكتب «${o.name}» ✅` }; }));
router.put('/api/offices/:id', wrap((req) => { moneyOnly(req); ship.saveOffice(req.body || {}, Number(req.params.id)); return { ok: true, message: 'اتحفظ ✅' }; }));
router.get('/api/handover', wrap((req) => { need(req, 'handover'); const r = ship.handoverList(req.query); return { ...r, rows: names(r.rows) }; }));
router.post('/api/handover', wrap(async (req) => { need(req, 'handover'); return { ok: true, ...(await ship.handover(req.user, req.body || {})) }; }));
router.get('/api/sheets', wrap((req) => { needAny(req, 'handover', 'returns'); return ship.sheets({ office_id: req.query.office, open: req.query.open === '1' }).map((s) => ({ ...s, who: nameOf(s.created_by) })); }));
router.get('/api/sheets/:id/excel', wrap((req, res) => { needAny(req, 'handover', 'returns'); const f = ship.sheetFile(Number(req.params.id)); sendBuf(res, f.name, f.buf); }));
router.post('/api/sheets/:id/send', wrap(async (req) => { need(req, 'handover'); const r = await ship.sendSheet(Number(req.params.id)); if (!r.ok) throw new Error(r.error); return { ok: true, message: 'الشيت اتبعت ✅' }; }));
router.post('/api/handover/:id/undo', wrap((req) => { need(req, 'handover'); const o = ship.unhand(req.user, Number(req.params.id)); return { ok: true, message: `${o.code} رجع «تم التأكيد» ✅` }; }));

// ───── المتابعة ─────
router.get('/api/follow', wrap((req) => { need(req, 'follow'); const r = ship.followList(req.user, req.query); const of = Object.fromEntries(ship.offices().map((o) => [o.id, o.name])); return { ...r, rows: r.rows.map((o) => ({ ...o, office: of[o.office_id], by: o.ship_at ? nameOf(o.ship_by) : null })), offices: ship.offices().map((o) => ({ id: o.id, name: o.name })) }; }));
router.post('/api/follow/:id', wrap((req) => { need(req, 'follow'); const o = ship.setShip(req.user, Number(req.params.id), req.body || {}); return { ok: true, message: `${o.code} ← ${ship.SHIP[o.ship].t}${o.cs_back ? ' (راح لخدمة العملاء)' : ''}` }; }));
router.get('/api/follow-assign', wrap((req) => { adminOnly(req); return ship.assignment(); }));
router.post('/api/follow-assign', wrap((req) => { adminOnly(req); ship.assign(req.body?.map); return { ok: true, message: 'التوزيع اتحفظ ✅' }; }));
router.post('/api/follow-excuse', wrap((req) => { moneyOnly(req); ship.excuse(req.user, req.body?.user_id); return { ok: true, message: 'اتسمحله ينصرف النهارده ✅' }; }));

// ───── استلام المرتجع والتقفيل ─────
router.get('/api/settle/:id', wrap((req) => { need(req, 'returns'); const r = ship.report(Number(req.params.id)); return { ...r, settlements: r.settlements.map((s) => ({ ...s, who: nameOf(s.created_by) })), goods: r.goods.map((o) => ({ ...o, ret_who: o.ret_at ? nameOf(o.ret_by) : null })) }; }));
router.get('/api/settle/:id/excel', wrap((req, res) => { need(req, 'returns'); const f = ship.settleExcel(Number(req.params.id)); sendBuf(res, f.name, f.buf); }));
router.post('/api/settle/:id/upload', express.raw({ type: '*/*', limit: '10mb' }), wrap((req) => { need(req, 'returns'); if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('الملف فاضي'); const r = ship.upload(req.user, Number(req.params.id), req.body); return { ok: true, ...r, message: `اتسجل ${r.done} موقف${r.same ? ` · ${r.same} زي ما هم` : ''}${r.errors.length ? ` · ${r.errors.length} فيهم مشكلة` : ' ✅'}` }; }));
router.post('/api/settle/:id/line/:oid', wrap((req) => { need(req, 'returns'); const o = orders.get(Number(req.params.oid)); if (!o || o.sheet_id !== Number(req.params.id)) throw new Error('الأوردر مش في الشيت ده'); ship.setShip(req.user, o.id, req.body || {}, 'settle'); return { ok: true, message: 'اتحفظ ✅' }; }));
router.post('/api/settle/:id', wrap((req) => { need(req, 'returns'); const r = ship.settle(req.user, Number(req.params.id), req.body || {}); return { ok: true, message: `التقفيل ${r.sid} اتسجل ✅ — ${r.got >= 0 ? 'وارد' : 'صادر'} ${Math.abs(r.got)} ج في الحسابات` }; }));
router.delete('/api/settlements/:id', wrap((req) => { adminOnly(req); ship.unsettle(req.user, Number(req.params.id)); return { ok: true, message: 'التقفيل اتلغى' }; }));
router.post('/api/receive/:id', wrap((req) => { need(req, 'returns'); const r = ship.receive(req.user, Number(req.params.id), req.body || {}); return { ok: true, message: `رجع المخزون ${r.good} قطعة ✅${r.bad ? ` · ${r.bad} بايظ` : ''}${r.missing ? ` · ${r.missing} ناقص` : ''}` }; }));

// ───── التقارير + الحسابات + الداشبورد ─────
router.get('/api/staff-report', wrap((req) => { need(req, 'reports'); return finance.staffReport(req.query); }));
router.get('/api/confirmed-report', wrap((req) => { need(req, 'reports'); return finance.confirmedReport(req.query); }));
router.get('/api/confirmed-excel', wrap((req, res) => { need(req, 'reports'); sendXlsx(res, `الأوردرات المؤكدة ${cairoDay()}.xlsx`, finance.confirmedSheets(req.query)); }));
router.get('/api/accounts', wrap((req) => { need(req, 'accounts'); const r = finance.accounts(req.query); return { ...r, rows: r.rows.map((l) => ({ ...l, who: nameOf(l.created_by) })) }; }));
router.post('/api/accounts', wrap((req) => { need(req, 'accounts'); finance.addEntry(req.user, req.body || {}); return { ok: true, message: 'اتسجل ✅' }; }));
router.delete('/api/accounts/:id', wrap((req) => { need(req, 'accounts'); finance.deleteEntry(Number(req.params.id)); return { ok: true, message: 'اتمسح ✅' }; }));
router.post('/api/accounts/opening', wrap((req) => { moneyOnly(req); finance.setOpening(req.body?.amount); return { ok: true, message: 'اتحفظ ✅' }; }));
router.get('/api/dashboard', wrap((req) => { need(req, 'dashboard'); return finance.dashboard(req.query.month); }));

// ───── بنك المنتجات (كتالوج المورد: الموظف يشوف الصور والفيديوهات ويكمّل البيانات) ─────
const bank = require('../jobs/bank');
bank.mountStaff(router, { wrap, need });
// على operation.<الدومين> مفيش /media بتاع اللوحة
router.use('/media/bank', express.static(bank.DIR, { maxAge: '7d', index: false }), (req, res) => res.status(404).end());

// ───── الإعدادات (الأدمن) ─────
const SET_KEYS = ['op_work_days', 'op_ot_rate', 'op_low_stock', 'op_recall_hours', 'op_branch_name', 'op_inv_address', 'op_inv_phone', 'op_follow_block', 'op_follow_alert_time',
  'wa_api_url', 'wa_instance', 'wa_token', 'wa_new', 'wa_buttons', 'wa_no_action', 'wa_text_order', 'wa_text_yes', 'wa_text_no', 'wa_text_wait'];
router.get('/api/settings', wrap((req) => { adminOnly(req); const v = settings.publicView(); return Object.fromEntries(SET_KEYS.map((k) => [k, v[k] === '-' ? '' : v[k]])); }));
router.post('/api/settings', wrap((req) => {
  adminOnly(req);
  const b = req.body || {};
  if ('op_work_days' in b && !(Number(b.op_work_days) >= 1 && Number(b.op_work_days) <= 31)) throw new Error('أيام الشغل: من 1 لـ 31');
  if ('op_ot_rate' in b && !(Number(b.op_ot_rate) >= 0)) throw new Error('معامل الأوفر تايم: رقم');
  if ('op_recall_hours' in b && (String(b.op_recall_hours).trim() === '' || !(Number(b.op_recall_hours) >= 0))) throw new Error('ساعات الرجوع: رقم');
  if ('op_follow_block' in b && !['all', 'today', 'off'].includes(b.op_follow_block)) throw new Error('اختار نظام انصراف المتابعة');
  if (b.op_follow_alert_time && !/^\d\d:\d\d$/.test(b.op_follow_alert_time)) throw new Error('ميعاد التنبيه غلط');
  const G = require('../clients/greenapi');
  if (b.wa_api_url) { b.wa_api_url = G.cleanUrl(b.wa_api_url); if (!G.validUrl(b.wa_api_url)) throw new Error('الـ apiUrl لازم يكون لينك Green API زي https://7103.api.greenapi.com'); }
  if (b.wa_instance && !/^\d{4,20}$/.test(String(b.wa_instance).trim())) throw new Error('الـ idInstance أرقام بس');
  if (b.wa_token && !/^(••••|[\w-]+$)/.test(String(b.wa_token).trim())) throw new Error('الـ apiTokenInstance مش مظبوط — انسخه تاني من Green API');
  if ('wa_new' in b && !wa.MODES.includes(b.wa_new)) throw new Error('اختار رسالة الأوردر الجديد');
  settings.setMany(Object.fromEntries(Object.entries(b).filter(([k]) => SET_KEYS.includes(k)).map(([k, v]) => [k, k === 'op_follow_alert_time' && !v ? '-' : v])));
  // الردود بتتوصل لوحدها مع الحفظ
  if (b.wa_token || b.wa_instance || b.wa_api_url) wa.ensureLink();
  return { ok: true, message: 'اتحفظ ✅' };
}));

// واتساب العملاء (Green API)
router.get('/api/whatsapp/status', wrap(async (req) => { adminOnly(req); await wa.ensureLink(); return { link: wa.linkState() }; }));
router.post('/api/whatsapp/connect', wrap((req) => { adminOnly(req); return wa.connect({ force: req.body?.force === true }); }));
router.post('/api/whatsapp/test', wrap((req) => { adminOnly(req); if (!wa.ready()) throw new Error('احفظ بيانات Green API الأول'); wa.sendTest(req.user, req.body?.phone); return { ok: true, message: 'رسالة التجربة في الطريق 📲 — دوس على زرار فيها، والمفروض يوصلك رد' }; }));

// لوجو البوليصة والفاتورة
router.get('/api/logo', wrap((req) => { adminOnly(req); return { uri: printer.logoUri(), custom: printer.hasLogo() }; }));
router.post('/api/logo', express.raw({ type: '*/*', limit: '2mb' }), wrap((req) => { adminOnly(req); printer.saveLogo(req.body); return { ok: true, message: 'اللوجو اتحفظ ✅' }; }));
router.delete('/api/logo', wrap((req) => { adminOnly(req); printer.removeLogo(); return { ok: true, message: 'رجع اللوجو الافتراضي' }; }));

// ───── الصفحة ─────
// السكريبت والتصميم عليهم ?v=<بصمة> فبيتحفظوا على الجهاز، والصفحة نفسها المتصفح بيسأل عليها كل مرة (src/assets.js)
const assets = require('../assets');
const OPS_HTML = path.join(PUB, 'ops', 'index.html');
// أيقونة التاب (favicon) — نفس أيقونة المنصة من public/
for (const f of ['favicon.svg', 'favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png']) router.get('/' + f, (req, res) => { res.setHeader('Cache-Control', 'public, max-age=604800'); res.sendFile(path.join(PUB, f)); });
for (const f of ['style.css', 'bank.js', 'upload.js', 'keep.js', 'i18n.js']) router.get('/' + f, (req, res) => assets.sendAsset(req, res, path.join(PUB, f)));
router.get('/sw.js', (req, res) => assets.sendSw(res, req.baseUrl ? req.baseUrl + '/' : '/'));
router.get(['/', '/index.html'], (req, res) => assets.sendPage(res, OPS_HTML));
router.use(express.static(path.join(PUB, 'ops'), { index: false, setHeaders: assets.cacheHeaders }));
router.use((req, res) => (req.method === 'GET' && !req.path.startsWith('/api') ? assets.sendPage(res, OPS_HTML) : res.status(404).json({ error: 'مش موجود' })));

module.exports = router;
