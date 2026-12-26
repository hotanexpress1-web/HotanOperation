// تقارير الموظفين (١٠) + الحسابات (١١) + الداشبورد (١)
const settings = require('../settings');
const { db, cairoDay, cairoToUtc, cairoDT, monthOf, round2, ledgerAdd, ledgerDelete } = require('./db');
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
  const rows = [...m].map(([id, v]) => ({ id, ...(id === 0 ? { name: 'الأدمن' } : db.prepare('SELECT name, emp_no FROM op_users WHERE id=?').get(id) || { name: '؟' }), ...v }))
    .filter((r) => r.id !== 0 || r.created || r.confirmed || r.follow).sort((a, b) => b.confirmed - a.confirmed || b.created - a.created || b.follow - a.follow);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { rows, shopify, totals: { created: sum('created') + shopify, confirmed: sum('confirmed'), follow: sum('follow') } };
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

module.exports = { staffReport, accounts, addEntry, deleteEntry, setOpening, dashboard };
