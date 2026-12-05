const { db } = require('../db');

// تاريخ القاهرة بصيغة YYYY-MM-DD
function cairoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
}
function cairoHM() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

function getState(key) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get('state_' + key);
  return r ? r.value : null;
}
function setState(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('state_' + key, String(value));
}

// يمنع إن نفس المهمة تشتغل مرتين في نفس الوقت
const running = new Set();
// ملف data/busy بيقول للتحديث الأوتوماتيك «استنى» — عشان ميعملش restart في نص نشر ويقطعه
const BUSY = () => require('path').join(require('../db').DATA_DIR, 'busy');
function markBusy() {
  const fs = require('fs');
  try {
    if (running.size) fs.writeFileSync(BUSY(), [...running].join('\n'));
    else fs.rmSync(BUSY(), { force: true });
  } catch {}
}
try { require('fs').rmSync(BUSY(), { force: true }); } catch {} // بعد أي restart مفيش حاجة شغالة

async function withLock(name, fn) {
  if (running.has(name)) throw new Error('المهمة دي شغالة دلوقتي بالفعل');
  running.add(name);
  markBusy();
  const beat = setInterval(markBusy, 60000); // يجدّد وقت الملف طول ما الشغل ماشي
  try { return await fn(); } finally { clearInterval(beat); running.delete(name); markBusy(); }
}

const publicUrl = (p) => `${(process.env.PUBLIC_URL || '').replace(/\/$/, '')}/media/${p}`;

// إحصائيات كل كريتف: آخر N يوم + من أول ما اشتغل
function creativeStats(creativeId, sinceDate) {
  const q = (where, args) => db.prepare(`
    SELECT COALESCE(SUM(spend),0) spend, COALESCE(SUM(impressions),0) impressions, COALESCE(SUM(clicks),0) clicks,
           COALESCE(SUM(messages),0) messages, COALESCE(MAX(frequency),0) frequency,
           COALESCE(SUM(link_clicks),0) link_clicks, COALESCE(SUM(lpv),0) lpv, COALESCE(SUM(atc),0) atc,
           COALESCE(SUM(checkout),0) checkout, COALESCE(SUM(px_purchases),0) px_purchases, COALESCE(SUM(px_value),0) px_value,
           COALESCE(SUM(video_3s),0) video_3s, COALESCE(SUM(video_thruplay),0) video_thruplay
    FROM insights WHERE creative_id = ? ${where}`).get(creativeId, ...args);
  // طلبات Shopify (من غير الملغية) المربوطة بالكريتف
  const o = (where, args) => db.prepare(`SELECT COUNT(*) orders, COALESCE(SUM(amount),0) revenue FROM shopify_orders
    WHERE creative_id = ? AND cancelled = 0 ${where}`).get(creativeId, ...args);
  const fmt = (s, od) => ({
    ...s,
    orders: od.orders,
    revenue: Math.round(od.revenue),
    cost_per_order: od.orders ? Math.round(s.spend / od.orders) : null,
    roas: s.spend ? +(od.revenue / s.spend).toFixed(2) : null,
    px_value: Math.round(s.px_value),
    cost_per_lpv: s.lpv ? Math.round(s.spend / s.lpv) : null,
    cost_per_atc: s.atc ? Math.round(s.spend / s.atc) : null,
    lpv_rate: s.link_clicks ? +(100 * s.lpv / s.link_clicks).toFixed(1) : null,      // من الضغطات للي فتح الصفحة
    atc_rate: s.lpv ? +(100 * s.atc / s.lpv).toFixed(1) : null,                       // من فتح الصفحة للسلة
    conv_rate: s.lpv ? +(100 * od.orders / s.lpv).toFixed(2) : null,                 // من فتح الصفحة لأوردر Shopify
    spend: Math.round(s.spend),
    ctr: s.impressions ? +(100 * s.clicks / s.impressions).toFixed(2) : 0,
    cpm: s.impressions ? Math.round(1000 * s.spend / s.impressions) : 0,
    cost_per_message: s.messages ? Math.round(s.spend / s.messages) : null,
  });
  return { recent: fmt(q('AND date >= ?', [sinceDate]), o('AND date >= ?', [sinceDate])), lifetime: fmt(q('', []), o('', [])) };
}

// فلتر الأيام في اللوحة: النهارده / امبارح / آخر ٧ أيام / آخر ٣٠ يوم / الإجمالي
const RANGES = {
  today: { label: 'النهارده', from: 0, to: 0 },
  yesterday: { label: 'امبارح', from: -1, to: -1 },
  '7d': { label: 'آخر ٧ أيام', from: -6, to: 0 },
  '30d': { label: 'آخر ٣٠ يوم', from: -29, to: 0 },
  all: { label: 'الإجمالي', from: null, to: null },
};
function rangeOf(key) {
  const k = RANGES[key] ? key : 'today';
  const r = RANGES[k];
  return { key: k, label: r.label, from: r.from == null ? null : cairoDate(r.from), to: r.to == null ? null : cairoDate(r.to) };
}
// صرف ونتيجة كريتف واحد في فترة (from/to = null يعني من الأول)
function rangeStats(creativeId, range) {
  const w = range.from ? ' AND date>=? AND date<=?' : '';
  const a = range.from ? [range.from, range.to] : [];
  const s = db.prepare(`SELECT COALESCE(SUM(spend),0) spend, COALESCE(SUM(messages),0) messages, COALESCE(SUM(clicks),0) clicks, COALESCE(SUM(impressions),0) impressions
    FROM insights WHERE creative_id=?${w}`).get(creativeId, ...a);
  const o = db.prepare(`SELECT COUNT(*) orders, COALESCE(SUM(amount),0) revenue FROM shopify_orders WHERE creative_id=? AND cancelled=0${w}`).get(creativeId, ...a);
  return {
    spend: Math.round(s.spend), messages: s.messages, clicks: s.clicks, impressions: s.impressions,
    orders: o.orders, revenue: Math.round(o.revenue),
    cost_per_order: o.orders ? Math.round(s.spend / o.orders) : null,
    cost_per_message: s.messages ? Math.round(s.spend / s.messages) : null,
    roas: s.spend ? +(o.revenue / s.spend).toFixed(2) : null,
  };
}

module.exports = { cairoDate, cairoHM, getState, setState, withLock, publicUrl, creativeStats, RANGES, rangeOf, rangeStats };
