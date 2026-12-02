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
  return `${title}\n\n${lines.join('\n')}\n\n━━━━━━━━━━\n${total.join('\n')}`;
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

module.exports = { summary, render, sendSoFar, sendEndOfDay };
