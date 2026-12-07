// موقف التسليم لكل أوردر (بيتسجل من لوحتنا) + ربح كل أوردر اتسلّم + الموقف المالي الكامل
// الحسبة: الشحن اللي العميل بيدفعه بيروح لشركة الشحن، فإيراد المنتج = المحصّل − الشحن.
// ربح الأوردر المتسلّم = (المحصّل − الشحن) − القطع المتسلّمة × تكلفة القطعة.
// بندفع الشحن في: الاستلام (العميل بيدفعه معاه) والرفض (خامه / رفض يدفع الشحن). «رفض ودفع الشحن»: العميل غطّاه.
// تهرب ولاغي والمتابعة: الأوردر متسلّمش ← مفيش شحن علينا.
const { db } = require('../db');
const settings = require('../settings');

db.exec(`CREATE TABLE IF NOT EXISTS order_outcomes (
  order_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL,
  qty INTEGER,              -- القطع المتسلّمة (للاستلام الجزئي)
  collected REAL,           -- المبلغ اللي اتحصّل فعلًا (شامل الشحن)
  postponed_to TEXT,        -- تاريخ التدوير
  note TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
)`);

// final = الأوردر خلص (بيدخل في الربح)، pending = لسه بيتابع
const OUTCOMES = {
  delivered:       { label: 'استلم',              icon: '✅', color: '#28A745', final: true },
  partial:         { label: 'استلم جزئي',         icon: '🧩', color: '#20C997', final: true },
  delivered_less:  { label: 'استلم بقيمة أقل',    icon: '💸', color: '#17A2B8', final: true },
  refused_paid:    { label: 'رفض ودفع الشحن',     icon: '↩️', color: '#FD7E14', final: true },
  refused:         { label: 'رفض',                icon: '⛔', color: '#DC3545', final: true },
  evaded:          { label: 'تهرب',               icon: '🏃', color: '#C82333', final: true },
  cancelled:       { label: 'لاغي',               icon: '🚫', color: '#6C757D', final: true },
  out_for_delivery:{ label: 'خرج للتوصيل',        icon: '🛵', color: '#0D6EFD', final: false },
  closed:          { label: 'مغلق',               icon: '📵', color: '#495057', final: false },
  no_answer:       { label: 'لم يتم الرد',        icon: '📞', color: '#868E96', final: false },
  postponed:       { label: 'تدوير ليوم تالي',    icon: '🔁', color: '#6F42C1', final: false },
};

function setOutcome(orderId, b) {
  const o = OUTCOMES[b.outcome];
  if (!b.outcome) { db.prepare('DELETE FROM order_outcomes WHERE order_id=?').run(orderId); return { ok: true, cleared: true }; }
  if (!o) throw new Error('موقف مش معروف');
  const row = db.prepare('SELECT * FROM shopify_orders WHERE order_id=?').get(orderId);
  if (!row) throw new Error('الأوردر مش موجود');
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const qty = num(b.qty), collected = num(b.collected);
  if (b.outcome === 'partial' && !(qty > 0)) throw new Error('اكتب عدد القطع اللي اتسلّمت');
  if (['partial', 'delivered_less'].includes(b.outcome) && !(collected >= 0)) throw new Error('اكتب المبلغ اللي اتدفع');
  db.prepare(`INSERT INTO order_outcomes (order_id, outcome, qty, collected, postponed_to, note, updated_at) VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(order_id) DO UPDATE SET outcome=excluded.outcome, qty=excluded.qty, collected=excluded.collected, postponed_to=excluded.postponed_to, note=excluded.note, updated_at=excluded.updated_at`)
    .run(orderId, b.outcome, qty, collected, b.postponed_to || null, (b.note || '').slice(0, 300) || null);
  return { ok: true, calc: calc(row, getOutcome(orderId)) };
}
const getOutcome = (id) => db.prepare('SELECT * FROM order_outcomes WHERE order_id=?').get(id) || null;

// تكلفة القطعة لكل بند (من كارت المنتج)
let costCache = null, costAt = 0;
function unitCost(item) {
  if (!costCache || Date.now() - costAt > 60000) { costCache = db.prepare('SELECT name, shopify_product_id, unit_cost FROM products').all(); costAt = Date.now(); }
  const k = (s) => String(s || '').trim();
  const p = costCache.find((x) => item.product_id && x.shopify_product_id === item.product_id) || costCache.find((x) => k(x.name) === k(item.title));
  return Number(p?.unit_cost) || 0;
}

// حسبة أوردر واحد حسب موقفه
function calc(row, out) {
  const d = JSON.parse(row.details || '{}');
  const items = d.items || [];
  const pieces = items.reduce((n, i) => n + (Number(i.qty) || 0), 0) || 1;
  const costAll = items.reduce((s, i) => s + unitCost(i) * (Number(i.qty) || 0), 0);
  const avgCost = costAll / pieces;
  const ship = Number(d.shipping) || Number(settings.get('se_delivery') || 80);
  const amount = Number(row.amount) || 0;
  const missingCost = items.some((i) => !unitCost(i));
  const r = { pieces, ship, amount, collected: 0, cost: 0, shipLoss: 0, profit: 0, missingCost };
  if (!out) return r;
  switch (out.outcome) {
    case 'delivered': r.collected = out.collected ?? amount; r.cost = costAll; break;
    case 'delivered_less': r.collected = out.collected; r.cost = costAll; break;
    case 'partial': r.collected = out.collected; r.cost = avgCost * Math.min(out.qty, pieces); r.pieces = out.qty; break;
    case 'refused_paid': r.collected = out.collected ?? ship; break;
    case 'refused': r.shipLoss = ship; break; // رفض (خامه / رفض يدفع الشحن) ← احنا بندفع الشحن
    case 'evaded': return r;                  // تهرب: متسلّمش ← مفيش شحن علينا
    default: return r; // لاغي/متابعة: مفيش حركة فلوس
  }
  // المحصّل بيروح منه الشحن لشركة الشحن
  if (['delivered', 'delivered_less', 'partial', 'refused_paid'].includes(out.outcome)) r.shipLoss = ship;
  r.profit = Math.round(r.collected - r.shipLoss - r.cost);
  return r;
}

// صرف الإعلانات في فترة (تواريخ القاهرة YYYY-MM-DD)
function adSpend(from, to) {
  const w = [], a = [];
  if (from) { w.push('date >= ?'); a.push(from); }
  if (to) { w.push('date <= ?'); a.push(to); }
  return db.prepare(`SELECT COALESCE(SUM(spend),0) s FROM insights ${w.length ? 'WHERE ' + w.join(' AND ') : ''}`).get(...a).s;
}

// الموقف المالي لمجموعة أوردرات (نفس فلتر صفحة التتبع)
function finance(rows, links, { from, to } = {}) {
  const outs = new Map(db.prepare('SELECT * FROM order_outcomes').all().map((o) => [o.order_id, o]));
  const f = { orders: rows.length, delivered: 0, refused: 0, cancelled: 0, cancelled_confirm: 0, cancelled_delivery: 0, in_delivery: 0, follow: 0, unconfirmed: 0,
    collected: 0, product_cost: 0, ship_cost: 0, gross: 0, pending_value: 0, missing_cost: 0 };
  for (const row of rows) {
    const out = outs.get(row.order_id), l = links.get(row.order_id) || {};
    const c = calc(row, out);
    const oc = out?.outcome;
    if (['delivered', 'partial', 'delivered_less'].includes(oc)) f.delivered++;
    else if (['refused', 'refused_paid', 'evaded'].includes(oc)) f.refused++;
    else if (oc === 'cancelled') { f.cancelled++; f.cancelled_delivery++; }                       // لاغي وقت التوصيل (من الشيت/اللوحة)
    else if (l.status_name === 'ملغي' || /cancel/i.test(l.district || '')) { f.cancelled++; f.cancelled_confirm++; } // اتلغى في التأكيد (منطقة Cancelled أو حالة ملغي)
    else if (['closed', 'no_answer', 'postponed'].includes(oc)) { f.follow++; f.pending_value += c.amount; }
    else if (oc === 'out_for_delivery' || l.status_name === 'تم التأكيد') { f.in_delivery++; f.pending_value += c.amount; }
    else f.unconfirmed++;
    if (out && OUTCOMES[oc]?.final) {
      f.collected += c.collected; f.product_cost += c.cost; f.ship_cost += c.shipLoss; f.gross += c.profit;
      if (c.missingCost && c.cost === 0 && c.collected) f.missing_cost++;
    }
  }
  f.ad_spend = Math.round(adSpend(from, to));
  f.spend_at = require('./util').getState('insights_at') || null;
  f.net = Math.round(f.gross - f.ad_spend);
  const done = f.delivered + f.refused;
  f.delivery_rate = done ? Math.round((f.delivered / done) * 100) : null;
  for (const k of ['collected', 'product_cost', 'ship_cost', 'gross', 'pending_value']) f[k] = Math.round(f[k]);
  return f;
}

module.exports = { OUTCOMES, setOutcome, getOutcome, calc, finance };
