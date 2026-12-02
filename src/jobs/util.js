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

module.exports = { cairoDate, cairoHM, getState, setState, withLock, publicUrl, creativeStats };
