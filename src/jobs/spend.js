// تقرير السحب: لكل حملة (منتج × هدف) — صرف النهارده، والأوردرات/الرسايل، والإعلانات الشغالة
const { db } = require('../db');
const telegram = require('../clients/telegram');
const { cairoDate } = require('./util');

const fmt = (n) => Math.round(n || 0).toLocaleString('en');

function summary(date) {
  const rows = db.prepare(`SELECT p.id, p.name, c.ad_goal goal,
      COALESCE(SUM(i.spend),0) spend, COALESCE(SUM(i.messages),0) msgs, COALESCE(SUM(i.clicks),0) clicks, COALESCE(SUM(i.impressions),0) imp
    FROM products p JOIN creatives c ON c.product_id=p.id LEFT JOIN insights i ON i.creative_id=c.id AND i.date=?
    GROUP BY p.id, c.ad_goal`).all(date);
  const camps = rows.map((r) => {
    const o = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.amount),0) rev FROM shopify_orders o JOIN creatives c ON c.id=o.creative_id
      WHERE c.product_id=? AND c.ad_goal=? AND o.date=? AND o.cancelled=0`).get(r.id, r.goal, date);
    const live = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(daily_budget),0) b FROM creatives WHERE product_id=? AND ad_goal=? AND status='live'").get(r.id, r.goal);
    return { ...r, orders: o.n, revenue: o.rev, live: live.n, budget: live.b };
  }).filter((c) => c.spend > 0 || c.live > 0);
  const all = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) rev FROM shopify_orders WHERE date=? AND cancelled=0').get(date);
  return { camps, storeOrders: all.n, storeRevenue: all.rev };
}

// الربح المتوقع لكل كريتف (إعلانات الموقع): الربح = نسبة التسليم × (قيمة المنتجات − القطع × تكلفة القطعة) − صرف الإعلان
// قيمة المنتجات من غير الشحن (الشحن بيدفعه العميل للشركة)، والأوردرات الملغية مش محسوبة
const RATES = [0.4, 0.5, 0.6, 0.7];
function profit(date) {
  const cr = db.prepare(`SELECT c.id, c.product_id, p.name, p.unit_cost, COALESCE(i.spend,0) spend
    FROM creatives c JOIN products p ON p.id=c.product_id LEFT JOIN insights i ON i.creative_id=c.id AND i.date=?
    WHERE c.ad_goal='website' AND (COALESCE(i.spend,0) > 0 OR EXISTS (SELECT 1 FROM shopify_orders o WHERE o.creative_id=c.id AND o.date=? AND o.cancelled=0))
    ORDER BY p.id, c.id`).all(date, date);
  const ord = db.prepare('SELECT amount, details FROM shopify_orders WHERE creative_id=? AND date=? AND cancelled=0');
  return cr.map((c) => {
    let orders = 0, pieces = 0, value = 0;
    for (const o of ord.all(c.id, date)) {
      let d = {}; try { d = JSON.parse(o.details || '{}'); } catch {}
      orders++;
      pieces += (d.items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0) || 1;
      value += d.subtotal != null ? Number(d.subtotal) : Number(o.amount) - Number(d.shipping || 0);
    }
    const cost = Number(c.unit_cost) || 0;
    const margin = value - pieces * cost;
    return { ...c, orders, pieces, value, hasCost: cost > 0, at: RATES.map((r) => r * margin - c.spend) };
  });
}
const sgn = (n) => (n < 0 ? '−' : '') + fmt(Math.abs(n));
// «50% = 400 ج ربح» / «50% = 120 ج خسارة»
const pl = (n) => (Math.round(n) === 0 ? '0 ج' : `${fmt(Math.abs(n))} ج ${n > 0 ? 'ربح ✅' : 'خسارة 🔻'}`);
const scen = (at, pad = '   ') => RATES.map((r, i) => `${pad}لو اتسلّم ${r * 100}% = ${pl(at[i])}`).join('\n');
const pcs = (n) => `${n} ${n >= 3 && n <= 10 ? 'قطع' : 'قطعة'}`;

function profitBlock(date) {
  const rows = profit(date);
  if (!rows.length) return '';
  const byP = new Map();
  for (const r of rows) { if (!byP.has(r.product_id)) byP.set(r.product_id, []); byP.get(r.product_id).push(r); }
  const out = ['💰 الربح المتوقع (بعد خصم الإعلانات وتكلفة القطع):'];
  const tot = { spend: 0, orders: 0, pieces: 0, at: RATES.map(() => 0) };
  const missing = [];
  for (const list of byP.values()) {
    const p = list[0];
    out.push(`\n📦 ${p.name}${p.hasCost ? ` (تكلفة القطعة ${fmt(p.unit_cost)} ج)` : ''}`);
    if (!p.hasCost) missing.push(p.name);
    const s = { spend: 0, orders: 0, pieces: 0, at: RATES.map(() => 0) };
    for (const r of list) {
      if (!r.orders) out.push(`C${r.id} · 💸 صرف ${fmt(r.spend)} ج · 🛒 مفيش أوردرات لسه = ${fmt(r.spend)} ج خسارة لحد دلوقتي 🔻`);
      else out.push(`C${r.id} · 💸 صرف ${fmt(r.spend)} ج · 🛒 ${r.orders} أوردر · ${pcs(r.pieces)}${r.hasCost ? '\n' + scen(r.at) : ''}`);
      s.spend += r.spend; s.orders += r.orders; s.pieces += r.pieces; r.at.forEach((v, i) => { s.at[i] += v; });
    }
    if (list.length > 1) out.push(`➖ إجمالي ${p.name}: 💸 صرف ${fmt(s.spend)} ج · ${s.orders} أوردر · ${pcs(s.pieces)}${p.hasCost ? '\n' + scen(s.at) : ''}`);
    tot.spend += s.spend; tot.orders += s.orders; tot.pieces += s.pieces; if (p.hasCost) s.at.forEach((v, i) => { tot.at[i] += v; });
  }
  out.push(`\n🧮 الإجمالي: ${tot.orders} أوردر · ${pcs(tot.pieces)} · صرف ${fmt(tot.spend)} ج`);
  out.push(scen(tot.at, ''));
  if (missing.length) out.push(`⚠️ مفيش تكلفة قطعة لـ: ${missing.join('، ')} — حطها من «تعديل» عشان يتحسب ربحه (مش داخل في الإجمالي)`);
  return out.join('\n');
}

function render(title, date, { endOfDay = false, balance } = {}) {
  const { camps, storeOrders, storeRevenue } = summary(date);
  if (!camps.length) return `${title}\n\nمفيش إعلانات شغالة أو صرف النهارده.${storeOrders ? `\n🛒 أوردرات المتجر: ${storeOrders} (${fmt(storeRevenue)} ج)` : ''}${balance ? '\n' + require('./balance').line(balance) : ''}`;
  const web = (c) => c.goal === 'website';
  const t = camps.reduce((a, c) => ({
    spend: a.spend + c.spend, webSpend: a.webSpend + (web(c) ? c.spend : 0), msgSpend: a.msgSpend + (web(c) ? 0 : c.spend),
    orders: a.orders + c.orders, revenue: a.revenue + c.revenue, msgs: a.msgs + (web(c) ? 0 : c.msgs), live: a.live + c.live, budget: a.budget + c.budget,
  }), { spend: 0, webSpend: 0, msgSpend: 0, orders: 0, revenue: 0, msgs: 0, live: 0, budget: 0 });
  const lines = camps.sort((a, b) => b.spend - a.spend).map((c) => {
    const res = c.goal === 'website'
      ? `${c.orders} أوردر${c.orders ? ` · ${fmt(c.spend / c.orders)} ج/أوردر` : ''}${endOfDay && c.revenue ? ` · إيراد ${fmt(c.revenue)} ج · ROAS ${(c.revenue / Math.max(c.spend, 1)).toFixed(1)}` : ''}`
      : `${c.msgs} رسالة${c.msgs ? ` · ${fmt(c.spend / c.msgs)} ج/رسالة` : ''}`;
    return `• ${c.name} ${c.goal === 'website' ? '🛒' : '💬'}\n   💸 ${fmt(c.spend)} ج · ${res} · ${c.live} إعلان شغال`;
  });
  const total = [
    `💸 إجمالي الصرف: ${fmt(t.spend)} ج`,
    t.orders || camps.some((c) => c.goal === 'website') ? `🛒 أوردرات من الإعلانات: ${t.orders}${t.orders ? ` · ${fmt(t.webSpend / t.orders)} ج/أوردر` : ''}${endOfDay && t.revenue ? ` · إيراد ${fmt(t.revenue)} ج · ROAS ${(t.revenue / Math.max(t.webSpend, 1)).toFixed(1)}` : ''}` : null,
    t.msgs ? `💬 رسايل: ${t.msgs} · ${fmt(t.msgSpend / t.msgs)} ج/رسالة` : null,
    `🏪 كل أوردرات المتجر النهارده: ${storeOrders}${storeOrders ? ` (${fmt(storeRevenue)} ج)` : ''}`,
    `🟢 الكريتفات الشغالة: ${t.live} · ميزانيتهم اليومية: ${fmt(t.budget)} ج`,
  ].filter(Boolean);
  if (balance) total.push(require('./balance').line(balance));
  const pb = profitBlock(date);
  return `${title}\n\n${lines.join('\n')}\n\n━━━━━━━━━━\n${total.join('\n')}${pb ? '\n\n━━━━━━━━━━\n' + pb : ''}`;
}

async function sendSoFar() {
  const now = new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const balance = await require('./balance').check().catch(() => null);
  await telegram.send(render(`📊 السحب لحد دلوقتي — ${now}`, cairoDate(0), { balance }));
}

async function sendEndOfDay() {
  const day = new Date().toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' });
  const balance = await require('./balance').check().catch(() => null);
  await telegram.send(render(`🌙 تقرير آخر اليوم — ${day}`, cairoDate(0), { endOfDay: true, balance }));
}

async function sendDay(back = 1) {
  const date = cairoDate(-back);
  const day = new Date(Date.now() - back * 86400000).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' });
  await telegram.send(render(`📅 تقرير يوم ${day}${back === 1 ? ' (امبارح)' : ''}`, date, { endOfDay: true }));
}

module.exports = { sendDay, profit, profitBlock, summary, render, sendSoFar, sendEndOfDay };
