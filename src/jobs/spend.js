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

// ───── النسخة المنظمة للوحة (صفحة «تقرير الساعة») ─────
// الحكم على كل كريتف في اليوم ده: ناجح لو الربح المتوقع عند نسبة التسليم المختارة (loss_rate) موجب،
// خسران لو سالب وجاب أوردرات أو صرف ميزانية يوم، ولسه بدري لو صرفه قليل ومفيش أوردرات
function verdictToday(r, rateIdx, budget) {
  if (!r.hasCost) return r.orders ? 'nocost' : (r.spend >= budget ? 'losing' : 'early');
  const p = r.at[rateIdx];
  if (p > 0) return 'winning';
  if (r.orders || r.spend >= budget) return 'losing';
  return 'early';
}

function snapshotData(date, { endOfDay = false, balance = null } = {}) {
  const settings = require('../settings');
  const rate = (Number(settings.get('loss_rate')) || 50) / 100;
  let rateIdx = RATES.indexOf(rate); if (rateIdx < 0) rateIdx = 1;
  const { camps, storeOrders, storeRevenue } = summary(date);
  const web = (c) => c.goal === 'website';
  const totals = camps.reduce((a, c) => ({
    spend: a.spend + c.spend, webSpend: a.webSpend + (web(c) ? c.spend : 0), msgSpend: a.msgSpend + (web(c) ? 0 : c.spend),
    orders: a.orders + c.orders, revenue: a.revenue + c.revenue, msgs: a.msgs + (web(c) ? 0 : c.msgs), live: a.live + c.live, budget: a.budget + c.budget,
  }), { spend: 0, webSpend: 0, msgSpend: 0, orders: 0, revenue: 0, msgs: 0, live: 0, budget: 0 });
  totals.storeOrders = storeOrders; totals.storeRevenue = storeRevenue;

  // كل كريتف صرف أو جاب أوردرات في اليوم ده (موقع + رسايل)
  const cr = db.prepare(`SELECT c.id, c.product_id, c.ad_goal goal, c.status, c.daily_budget, c.files, c.angle, c.headline, c.kind,
      p.name, p.unit_cost, COALESCE(i.spend,0) spend, COALESCE(i.messages,0) msgs, COALESCE(i.clicks,0) clicks, COALESCE(i.impressions,0) imp
    FROM creatives c JOIN products p ON p.id=c.product_id LEFT JOIN insights i ON i.creative_id=c.id AND i.date=?
    WHERE COALESCE(i.spend,0) > 0 OR c.status='live' OR EXISTS (SELECT 1 FROM shopify_orders o WHERE o.creative_id=c.id AND o.date=? AND o.cancelled=0)
    ORDER BY p.id, c.id`).all(date, date);
  const prof = new Map(profit(date).map((r) => [r.id, r]));
  const creatives = cr.map((c) => {
    let file = null; try { file = JSON.parse(c.files || '[]')[0] || null; } catch {}
    const base = { id: c.id, product_id: c.product_id, product: c.name, goal: c.goal, status: c.status, budget: Number(c.daily_budget) || 0,
      file, kind: c.kind, angle: c.angle, headline: c.headline, spend: Math.round(c.spend), clicks: c.clicks, imp: c.imp };
    if (c.goal !== 'website') {
      return { ...base, msgs: c.msgs, cpm: c.msgs ? Math.round(c.spend / c.msgs) : null, verdict: c.msgs ? 'msgs' : (c.spend >= base.budget && base.budget ? 'losing' : 'early') };
    }
    const p = prof.get(c.id) || { orders: 0, pieces: 0, value: 0, hasCost: Number(c.unit_cost) > 0, at: RATES.map(() => -c.spend), spend: c.spend };
    return { ...base, orders: p.orders, pieces: p.pieces, value: Math.round(p.value), hasCost: p.hasCost, unit_cost: Number(c.unit_cost) || 0,
      cpo: p.orders ? Math.round(c.spend / p.orders) : null, at: p.at.map(Math.round), verdict: verdictToday({ ...p, spend: c.spend }, rateIdx, base.budget || Infinity) };
  }).filter((c) => c.spend > 0 || c.orders || c.msgs || c.status === 'live');

  const profitTotal = RATES.map((_, i) => Math.round(creatives.filter((c) => c.goal === 'website' && c.hasCost).reduce((n, c) => n + c.at[i], 0)));
  // حكم السيستم من أول ما الكريتف اشتغل (نفس قاعدة وقف الخسرانين)
  let lifetime = null;
  try {
    const ev = require('./losers').evaluate();
    const m = (r) => ({ id: r.c.id, product: r.c.name, spend: Math.round(r.spend), orders: r.orders, pieces: r.pieces, profit: Math.round(r.profit) });
    lifetime = { winners: ev.winners.map(m), losers: ev.losers.map(m), learning: ev.learning.map(m), noCost: [...ev.noCost] };
  } catch {}
  return {
    date, endOfDay, rate: Math.round(rate * 100), rates: RATES.map((r) => r * 100),
    totals: { ...totals, spend: Math.round(totals.spend), webSpend: Math.round(totals.webSpend), msgSpend: Math.round(totals.msgSpend), revenue: Math.round(totals.revenue), storeRevenue: Math.round(storeRevenue),
      cpo: totals.orders ? Math.round(totals.webSpend / totals.orders) : null, cpmsg: totals.msgs ? Math.round(totals.msgSpend / totals.msgs) : null,
      roas: totals.webSpend ? +(totals.revenue / totals.webSpend).toFixed(2) : null, profit: profitTotal },
    campaigns: camps.map((c) => ({ product_id: c.id, product: c.name, goal: c.goal, spend: Math.round(c.spend), orders: c.orders, revenue: Math.round(c.revenue), msgs: c.msgs, live: c.live, budget: c.budget,
      cpo: c.orders ? Math.round(c.spend / c.orders) : null, cpmsg: c.msgs ? Math.round(c.spend / c.msgs) : null, roas: c.spend ? +(c.revenue / c.spend).toFixed(2) : null })).sort((a, b) => b.spend - a.spend),
    creatives,
    lifetime,
    balance: balance ? { remaining: balance.remaining ?? null, display: balance.display || '', line: require('./balance').line({ ...balance, others: null }),
      others: (balance.others || []).map((x) => ({ name: require('../clients/meta').accInfo(x.acc).name, remaining: x.remaining ?? null, line: require('./balance').line(x) })) } : null,
  };
}

// بيحفظ نسخة في spend_snapshots وبيمسح اللي أقدم من ٤٥ يوم
function saveSnapshot(kind, data, sent) {
  const r = db.prepare('INSERT INTO spend_snapshots (kind, date, data, sent) VALUES (?, ?, ?, ?)').run(kind, data.date, JSON.stringify(data), sent ? 1 : 0);
  db.prepare("DELETE FROM spend_snapshots WHERE created_at < datetime('now', '-45 days')").run();
  return r.lastInsertRowid;
}

// التقرير بيتحفظ في اللوحة دايمًا، ويتبعت على تليجرام لو الإشعار ده شغال (أو لو إنت طالبه بأمر)
async function sendSoFar({ kind = 'hourly' } = {}) {
  const now = new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const balance = await require('./balance').check().catch(() => null);
  const date = cairoDate(0);
  const sent = await telegram.send(render(`📊 السحب لحد دلوقتي — ${now}`, date, { balance }), { cat: kind === 'hourly' ? 'spend_hourly' : undefined });
  return saveSnapshot(kind, snapshotData(date, { balance }), !!sent);
}

async function sendEndOfDay() {
  const day = new Date().toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' });
  const balance = await require('./balance').check().catch(() => null);
  const date = cairoDate(0);
  const sent = await telegram.send(render(`🌙 تقرير آخر اليوم — ${day}`, date, { endOfDay: true, balance }), { cat: 'day_end' });
  return saveSnapshot('day_end', snapshotData(date, { endOfDay: true, balance }), !!sent);
}

// من اللوحة: يسحب الأرقام ويحفظ نسخة جديدة من غير ما يبعت على تليجرام
async function snapshotNow() {
  const an = require('./analyze');
  await an.syncInsights(0).catch((e) => require('../db').log('warn', 'سحب الأرقام: ' + e.message));
  await an.syncOrders(1).catch((e) => require('../db').log('warn', 'سحب الطلبات: ' + e.message));
  const balance = await require('./balance').check().catch(() => null);
  return saveSnapshot('manual', snapshotData(cairoDate(0), { balance }), false);
}

async function sendDay(back = 1) {
  const date = cairoDate(-back);
  const day = new Date(Date.now() - back * 86400000).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' });
  await telegram.send(render(`📅 تقرير يوم ${day}${back === 1 ? ' (امبارح)' : ''}`, date, { endOfDay: true }));
}

module.exports = { sendDay, profit, profitBlock, summary, render, sendSoFar, sendEndOfDay, snapshotData, saveSnapshot, snapshotNow };
