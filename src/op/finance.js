// تقارير الموظفين (١٠) + الحسابات (١١) + الداشبورد (١)
const settings = require('../settings');
const { db, cairoDay, cairoToUtc, cairoDT, monthOf, round2, ledgerAdd, ledgerDelete, WA_USER, WA_NAME } = require('./db');
const hr = require('./hr');
const stock = require('./stock');
const { STATUS } = require('./orders');
const { SHIP } = require('./ship');

// أول وآخر الشهر بتوقيت القاهرة ← UTC [من، قبل)
function monthUtc(m) {
  const [y, mo] = m.split('-').map(Number), next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  return [cairoToUtc(m + '-01', '00:00'), cairoToUtc(next + '-01', '00:00')];
}
const checkMonth = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : monthOf());

// ───── تقارير الموظفين ─────
function staffReport({ from, to } = {}) {
  const f = cairoDT(from) || '0000', t = cairoDT(to, true) || '9999';
  const m = new Map();
  const add = (id, k, n) => { if (!m.has(id)) m.set(id, { created: 0, confirmed: 0, follow: 0 }); m.get(id)[k] = n; };
  for (const u of db.prepare('SELECT id FROM op_users WHERE active=1').all()) m.set(u.id, { created: 0, confirmed: 0, follow: 0 });
  let shopify = 0;
  for (const r of db.prepare('SELECT created_by u, COUNT(*) n FROM op_orders WHERE created_at BETWEEN ? AND ? GROUP BY 1').all(f, t)) { if (r.u == null) shopify = r.n; else add(r.u, 'created', r.n); }
  for (const r of db.prepare('SELECT confirmed_by u, COUNT(*) n FROM op_orders WHERE confirmed_by IS NOT NULL AND confirmed_at BETWEEN ? AND ? GROUP BY 1').all(f, t)) add(r.u, 'confirmed', r.n);
  for (const r of db.prepare("SELECT user_id u, COUNT(DISTINCT order_id) n FROM op_ship_log WHERE via='follow' AND created_at BETWEEN ? AND ? GROUP BY 1").all(f, t)) add(r.u, 'follow', r.n);
  const rows = [...m].map(([id, v]) => ({ id, ...(id === 0 ? { name: 'الأدمن' } : id === WA_USER ? { name: WA_NAME } : db.prepare('SELECT name, emp_no FROM op_users WHERE id=?').get(id) || { name: '؟' }), ...v }))
    .filter((r) => r.id !== 0 || r.created || r.confirmed || r.follow).sort((a, b) => b.confirmed - a.confirmed || b.created - a.created || b.follow - a.follow);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { rows, shopify, totals: { created: sum('created') + shopify, confirmed: sum('confirmed'), follow: sum('follow') } };
}

// ───── الأوردرات اللي اتأكدت (بوقت التأكيد) ─────
// اللي اترجع في تأكيده مبيتحسبش. اللي اتسلم لمكتب بعد التأكيد بيفضل محسوب
function confirmedReport({ from, to, govs, user } = {}, limit = 300) {
  const { viewOf } = require('./orders'), { govWhere } = require('./ship');
  const a = {}, f = cairoDT(from), t = cairoDT(to, true);
  let w = "o.confirmed_at IS NOT NULL AND o.status IN ('confirmed','handed')";
  if (f) { w += ' AND o.confirmed_at>=@f'; a.f = f; }
  if (t) { w += ' AND o.confirmed_at<=@t'; a.t = t; }
  if (String(user ?? '') !== '') { w += ' AND o.confirmed_by=@u'; a.u = Number(user); }
  const govCounts = db.prepare(`SELECT COALESCE(o.gov,'') gov, COUNT(*) n FROM op_orders o WHERE ${w} GROUP BY 1 ORDER BY n DESC`).all(a);
  w += govWhere(govs, a);
  const name = (id) => (id === 0 ? 'الأدمن' : id === WA_USER ? WA_NAME : db.prepare('SELECT name FROM op_users WHERE id=?').get(id)?.name || '؟');
  const T = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.total),0) total, COALESCE(SUM(o.shipping),0) shipping FROM op_orders o WHERE ${w}`).get(a);
  const pcs = db.prepare(`SELECT COALESCE(SUM(i.qty),0) n FROM op_order_items i JOIN op_orders o ON o.id=i.order_id WHERE ${w}`).get(a).n;
  const days = new Map();
  for (const r of db.prepare(`SELECT o.confirmed_at c, o.total FROM op_orders o WHERE ${w}`).all(a)) {
    const d = cairoDay(new Date(r.c.replace(' ', 'T') + 'Z')), x = days.get(d) || { day: d, n: 0, total: 0 };
    x.n++; x.total = round2(x.total + r.total); days.set(d, x);
  }
  return {
    totals: { n: T.n, total: round2(T.total), shipping: round2(T.shipping), pieces: pcs }, govs: govCounts,
    by_gov: db.prepare(`SELECT COALESCE(NULLIF(o.gov,''),'—') k, COUNT(*) n, SUM(o.total) total FROM op_orders o WHERE ${w} GROUP BY 1 ORDER BY n DESC, total DESC`).all(a),
    by_user: db.prepare(`SELECT o.confirmed_by id, COUNT(*) n, SUM(o.total) total FROM op_orders o WHERE ${w} GROUP BY 1 ORDER BY n DESC`).all(a).map((r) => ({ ...r, k: name(r.id) })),
    by_product: db.prepare(`SELECT i.title k, SUM(i.qty) n, SUM(i.qty*i.price) total FROM op_order_items i JOIN op_orders o ON o.id=i.order_id WHERE ${w} GROUP BY COALESCE(i.product_id, i.title) ORDER BY n DESC LIMIT 50`).all(a),
    by_day: [...days.values()].sort((x, y) => (x.day < y.day ? 1 : -1)),
    users: [{ id: 0, name: 'الأدمن' }, { id: WA_USER, name: WA_NAME }, ...db.prepare('SELECT id, name FROM op_users ORDER BY name').all()],
    rows: db.prepare(`SELECT o.* FROM op_orders o WHERE ${w} ORDER BY o.confirmed_at DESC, o.id DESC LIMIT @lim`).all({ ...a, lim: limit }).map((o) => ({ ...viewOf(o), confirmer: name(o.confirmed_by) })),
  };
}
function confirmedSheets(q) {
  const { cairoHM, toDate } = require('./db'), r = confirmedReport(q, 100000);
  const st = (o) => (o.status === 'handed' ? (o.ship ? SHIP[o.ship].t : 'اتسلم لمكتب') : o.printed_at ? 'اتطبع — قيد التحضير' : STATUS.confirmed);
  const day = (u) => cairoDay(toDate(u));
  const sum = (name, head, rows, unit) => ({ name, columns: [{ header: head, width: 30 }, { header: unit }, { header: 'القيمة', money: true }], rows: rows.map((x) => [x.k || x.day, x.n, round2(x.total)]) });
  return [
    { name: 'الأوردرات المؤكدة', columns: ['رقم الفاتورة', 'Shopify', 'العميل', 'الهاتف', 'المحافظة', 'العنوان', 'المنتجات', 'القطع', 'التوصيل', 'الإجمالي', 'سجّل يوم', 'أكّد', 'يوم التأكيد', 'ساعة التأكيد', 'الحالة'].map((h) => ({ header: h, money: ['التوصيل', 'الإجمالي'].includes(h) })),
      rows: r.rows.map((o) => [o.code, o.shopify_name || '', o.name, [o.phone, o.phone2].filter(Boolean).join(' / '), o.gov, o.address, o.items.map((l) => `${[l.title, l.color, l.size].filter(Boolean).join(' ')} × ${l.qty}`).join(' / '), o.items.reduce((x, l) => x + l.qty, 0), o.shipping, o.total, day(o.created_at), o.confirmer, day(o.confirmed_at), cairoHM(o.confirmed_at), st(o)]) },
    sum('بالمحافظة', 'المحافظة', r.by_gov, 'أوردرات'), sum('بالموظف', 'الموظف', r.by_user, 'أوردرات'), sum('بالمنتج', 'المنتج', r.by_product, 'قطع'), sum('باليوم', 'اليوم', r.by_day, 'أوردرات'),
  ];
}

// ───── الحسابات ─────
const balance = () => round2((Number(settings.get('op_opening_balance')) || 0) + db.prepare("SELECT COALESCE(SUM(CASE dir WHEN 'in' THEN amount ELSE -amount END),0) n FROM op_ledger").get().n);
const PETTY = 'نثرية';
const petty = (m) => round2(db.prepare("SELECT COALESCE(SUM(amount),0) n FROM op_ledger WHERE dir='out' AND category=? AND day LIKE ?").get(PETTY, m + '-%').n);
function accounts({ month, dir = '', category = '' } = {}) {
  const m = checkMonth(month), a = { m: m + '-%' };
  let w = 'day LIKE @m';
  const T = db.prepare("SELECT COALESCE(SUM(CASE dir WHEN 'in' THEN amount END),0) i, COALESCE(SUM(CASE dir WHEN 'out' THEN amount END),0) o FROM op_ledger WHERE day LIKE ?").get(a.m);
  const cats = db.prepare('SELECT DISTINCT category c FROM op_ledger WHERE day LIKE ? AND category IS NOT NULL ORDER BY 1').all(a.m).map((r) => r.c);
  if (['in', 'out'].includes(dir)) { w += ' AND dir=@d'; a.d = dir; }
  if (category) { w += ' AND category=@c'; a.c = String(category); }
  const pay = hr.payrollAll(m).totals;
  return { month: m, balance: balance(), opening: Number(settings.get('op_opening_balance')) || 0, in: round2(T.i), out: round2(T.o), petty: petty(m), stock_value: stock.stockValue(), payroll: { final: pay.final, due: pay.due }, categories: cats,
    rows: db.prepare(`SELECT l.*, u.name emp FROM op_ledger l LEFT JOIN op_users u ON u.id=l.user_id WHERE ${w} ORDER BY day DESC, l.id DESC LIMIT 1000`).all(a) };
}
function addEntry(user, b) {
  const kind = { in: ['in', 'وارد يدوي'], out: ['out', 'صادر يدوي'], petty: ['out', PETTY] }[b.kind];
  if (!kind) throw new Error('اختار النوع');
  const title = String(b.title || '').trim().slice(0, 120);
  if (!title) throw new Error('اكتب البند');
  if (!(round2(b.amount) > 0)) throw new Error('اكتب المبلغ');
  if (b.day && !/^\d{4}-\d\d-\d\d$/.test(b.day)) throw new Error('التاريخ غلط');
  return ledgerAdd({ dir: kind[0], category: kind[1], amount: b.amount, title, day: b.day || cairoDay(), note: String(b.note || '').trim().slice(0, 300), auto: 0, created_by: user.id });
}
function deleteEntry(id) {
  const l = db.prepare('SELECT * FROM op_ledger WHERE id=?').get(id);
  if (!l) throw new Error('الحركة مش موجودة');
  if (l.auto) throw new Error('الحركة دي تلقائية — بتتمسح من مكانها (الباتش / المرتبات / التقفيل)');
  ledgerDelete(id);
}
function setOpening(v) {
  if (String(v ?? '').trim() === '' || !Number.isFinite(Number(v))) throw new Error('الرصيد الافتتاحي: رقم');
  settings.setMany({ op_opening_balance: round2(v) });
}

// ───── الداشبورد ─────
function dashboard(month) {
  const m = checkMonth(month), [f, t] = monthUtc(m);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const st = db.prepare("SELECT status, ship, printed_at IS NOT NULL p, ret_at IS NOT NULL r, COUNT(*) n FROM op_orders GROUP BY 1,2,3,4").all();
  const groups = new Map();
  const put = (k, c, n) => { const g = groups.get(k) || { t: k, c, n: 0 }; g.n += n; groups.set(k, g); };
  const C = { new: 'orange', no_answer: 'purple', closed: 'purple', cancelled: 'grey', confirmed: 'blue' };
  for (const s of st) {
    if (s.status === 'confirmed' && s.p) put('قيد التحضير', 'blue', s.n);
    else if (s.status !== 'handed') put(STATUS[s.status], C[s.status], s.n);
    else if (!s.ship) put('اتسلم لمكتب', 'blue', s.n);
    else if (s.ship === 'cancelled') put('لاغي بعد الشحن', 'grey', s.n);
    else if (s.ship === 'ship_closed') put('مغلق (شحن)', 'purple', s.n);
    else put(SHIP[s.ship].t, SHIP[s.ship].c, s.n);
  }
  const ret = one('SELECT COUNT(*) n FROM op_orders WHERE ret_expected>0').n;
  if (ret) put('مرتجع', 'red', ret);
  const mo = one('SELECT COUNT(*) n, COALESCE(SUM(total),0) v FROM op_orders WHERE created_at>=? AND created_at<?', f, t);
  const del = one("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN prepaid=1 AND ship='delivered' THEN total ELSE ship_amount END),0) v FROM op_orders WHERE ship IN ('delivered','partial') AND ship_at>=? AND ship_at<?", f, t);
  return {
    month: m, orders_all: one('SELECT COUNT(*) n FROM op_orders').n, orders_month: mo.n, sales_in: round2(mo.v), sales_delivered: round2(del.v), delivered_month: del.n,
    petty: petty(m), ads: round2(one('SELECT COALESCE(SUM(spend),0) n FROM insights WHERE date LIKE ?', m + '-%').n), payroll: hr.payrollAll(m).totals.final, balance: balance(),
    statuses: [...groups.values()].sort((a, b) => b.n - a.n),
    top: db.prepare("SELECT i.title, SUM(i.qty) qty, COUNT(DISTINCT i.order_id) orders FROM op_order_items i JOIN op_orders o ON o.id=i.order_id WHERE o.status<>'cancelled' GROUP BY COALESCE(i.product_id, i.title) ORDER BY qty DESC LIMIT 20").all(),
  };
}

module.exports = { staffReport, confirmedReport, confirmedSheets, accounts, addEntry, deleteEntry, setOpening, dashboard };
