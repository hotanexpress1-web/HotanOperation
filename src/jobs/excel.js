// ملف Excel كامل: الأوردرات بالتفاصيل + أداء كل كريتف (القمع كامل) + المنتجات + يوم بيوم + المحافظات + السن والنوع + المنصات
const { db, log } = require('../db');
const meta = require('../clients/meta');
const telegram = require('../clients/telegram');
const xlsx = require('../xlsx');
const { cairoDate, creativeStats } = require('./util');

const STATUS = { live: 'شغال', paused: 'متوقف', failed: 'فشل', draft: 'مسودة', publishing: 'بيتنشر' };
const FIN = { PAID: 'مدفوع', PENDING: 'لسه (عند الاستلام)', REFUNDED: 'مرتجع', PARTIALLY_REFUNDED: 'مرتجع جزئي', VOIDED: 'ملغي', AUTHORIZED: 'متفوّض' };
const FUL = { FULFILLED: 'اتشحن', UNFULFILLED: 'لسه متشحنش', PARTIALLY_FULFILLED: 'اتشحن جزئي', ON_HOLD: 'متعلّق', IN_PROGRESS: 'جاري', SCHEDULED: 'متجدول' };
const n = (v) => (v === null || v === undefined || Number.isNaN(v) ? '' : Number(v));
const r2 = (v) => (v === null || v === undefined ? '' : Math.round(v * 100) / 100);

// from/to = أيام (YYYY-MM-DD)، أو sinceIso/untilIso = وقت بالظبط (لملف كل ٨ ساعات)
function ordersSheet(from, to, { sinceIso, untilIso, rows: given } = {}) {
  const rows = given ? given : sinceIso
    ? db.prepare(`SELECT o.*, c.angle, c.headline, c.kind, p.name product_name FROM shopify_orders o
        LEFT JOIN creatives c ON c.id=o.creative_id LEFT JOIN products p ON p.id=c.product_id
        WHERE o.created_at > ? AND o.created_at <= ? ORDER BY o.created_at`).all(sinceIso, untilIso)
    : db.prepare(`SELECT o.*, c.angle, c.headline, c.kind, p.name product_name FROM shopify_orders o
        LEFT JOIN creatives c ON c.id=o.creative_id LEFT JOIN products p ON p.id=c.product_id
        WHERE o.date BETWEEN ? AND ? ORDER BY o.created_at`).all(from, to);
  ordersSheet.last = rows;
  return {
    name: 'الأوردرات',
    count: rows.length,
    columns: [
      { header: 'التاريخ والوقت' }, { header: 'رقم الأوردر' }, { header: 'ملغي؟' }, { header: 'الدفع' }, { header: 'الشحن' },
      { header: 'العميل' }, { header: 'التليفون' }, { header: 'المحافظة' }, { header: 'المدينة' }, { header: 'العنوان', width: 40 },
      { header: 'المنتجات', width: 45 }, { header: 'الوزن (كجم)' }, { header: 'عدد القطع' }, { header: 'الإجمالي', money: true }, { header: 'الشحن (ج)', money: true },
      { header: 'الخصم', money: true }, { header: 'كود الخصم' }, { header: 'طريقة الدفع' }, { header: 'عميل' },
      { header: 'جاي من إعلان؟' }, { header: 'الكريتف' }, { header: 'المنتج المعلَن' }, { header: 'زاوية الكريتف' }, { header: 'ملاحظة العميل', width: 30 },
    ],
    rows: rows.map((o) => {
      const d = JSON.parse(o.details || '{}');
      const items = d.items || [];
      return [
        new Date(o.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }),
        o.name, o.cancelled ? `ملغي${d.cancel_reason ? ' (' + d.cancel_reason + ')' : ''}` : '',
        FIN[d.financial] || d.financial || '', FUL[d.fulfillment] || d.fulfillment || '',
        d.customer || '', d.phone || '', d.province || o.province || '', d.city || '', d.address || '',
        items.map((i) => `${i.title}${i.variant ? ' (' + i.variant + ')' : ''} × ${i.qty}`).join(' | '),
        [...new Set(items.map((i) => i.weight).filter(Boolean))].join(' / '),
        n(items.reduce((s, i) => s + (i.qty || 0), 0)), n(o.amount), n(d.shipping), n(d.discounts), (d.discount_codes || []).join(', '),
        d.payment || '', d.customer_orders == null ? '' : d.customer_orders > 1 ? `متكرر (${d.customer_orders})` : 'جديد',
        o.creative_id ? 'أيوه' : o.utm_source ? `لأ (${o.utm_source})` : 'لأ', o.creative_id ? `C${o.creative_id}` : '',
        o.product_name || '', o.angle || '', d.note || '',
      ];
    }),
  };
}

function creativesSheet(from) {
  const list = db.prepare(`SELECT c.*, p.name pname FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.status IN ('live','paused','failed') ORDER BY c.id DESC LIMIT 500`).all();
  const rows = list.map((c) => {
    const s = creativeStats(c.id, from).recent;
    return [
      `C${c.id}`, c.pname, c.ad_goal === 'website' ? 'موقع Shopify' : 'رسايل', ({ video: 'فيديو', clip: 'فيديو من عندك', carousel: 'كاروسيل' }[c.kind] || 'صورة'), c.angle || '', c.headline || '',
      STATUS[c.status] || c.status, n(c.daily_budget), c.batch_date,
      n(s.spend), n(s.impressions), n(s.clicks), r2(s.ctr), n(s.cpm), r2(s.frequency),
      n(s.link_clicks), n(s.lpv), n(s.cost_per_lpv), n(s.atc), n(s.checkout), n(s.px_purchases), n(s.px_value),
      n(s.messages), n(s.cost_per_message), n(s.orders), n(s.revenue), n(s.cost_per_order), r2(s.roas),
      n(s.lpv_rate), n(s.atc_rate), n(s.conv_rate), n(s.video_3s), n(s.video_thruplay),
    ];
  }).filter((r) => r[9] || r[6] === 'شغال');
  return {
    name: 'أداء الكريتفات',
    columns: [
      { header: 'الكريتف' }, { header: 'المنتج' }, { header: 'الهدف' }, { header: 'النوع' }, { header: 'الزاوية', width: 22 }, { header: 'العنوان', width: 22 },
      { header: 'الحالة' }, { header: 'الميزانية/يوم', money: true }, { header: 'بدأ' },
      { header: 'الصرف', money: true }, { header: 'مرات الظهور', money: true }, { header: 'الضغطات', money: true }, { header: 'CTR', pct: true }, { header: 'CPM', money: true }, { header: 'التكرار' },
      { header: 'ضغطات اللينك', money: true }, { header: 'فتح الصفحة', money: true }, { header: 'تكلفة فتح الصفحة', money: true },
      { header: 'إضافة للسلة' }, { header: 'بدء الدفع' }, { header: 'مشتريات (بيكسل)' }, { header: 'قيمة المشتريات (بيكسل)', money: true },
      { header: 'رسايل' }, { header: 'تكلفة الرسالة', money: true }, { header: 'أوردرات Shopify' }, { header: 'إيراد Shopify', money: true },
      { header: 'تكلفة الأوردر', money: true }, { header: 'العائد ROAS' },
      { header: '% ضغطة ← صفحة', pct: true }, { header: '% صفحة ← سلة', pct: true }, { header: '% صفحة ← أوردر', pct: true },
      { header: 'مشاهدات ٣ ثواني' }, { header: 'مشاهدات كاملة' },
    ],
    rows,
  };
}

function productsSheet(from) {
  const ps = db.prepare('SELECT * FROM products ORDER BY id').all();
  const rows = ps.map((p) => {
    const f = db.prepare(`SELECT COALESCE(SUM(i.spend),0) spend, COALESCE(SUM(i.impressions),0) imp, COALESCE(SUM(i.clicks),0) clicks,
      COALESCE(SUM(i.messages),0) msgs, COALESCE(SUM(i.lpv),0) lpv, COALESCE(SUM(i.atc),0) atc, COALESCE(SUM(i.px_purchases),0) pxp
      FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE c.product_id=? AND i.date>=?`).get(p.id, from);
    const o = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.amount),0) rev FROM shopify_orders o JOIN creatives c ON c.id=o.creative_id
      WHERE c.product_id=? AND o.cancelled=0 AND o.date>=?`).get(p.id, from);
    const live = db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='live'").get(p.id).n;
    return [p.name, { active: 'نشط', analyze_only: 'تحليل بس', off: 'مقفول' }[p.mode], p.ad_goal === 'website' ? 'موقع Shopify' : 'رسايل', n(live),
      n(Math.round(f.spend)), n(f.imp), n(f.clicks), f.imp ? r2(100 * f.clicks / f.imp) : '', n(f.msgs), f.msgs ? Math.round(f.spend / f.msgs) : '',
      n(f.lpv), n(f.atc), n(f.pxp), n(o.n), n(Math.round(o.rev)), o.n ? Math.round(f.spend / o.n) : '', f.spend ? r2(o.rev / f.spend) : ''];
  });
  return {
    name: 'المنتجات',
    columns: [{ header: 'المنتج' }, { header: 'الوضع' }, { header: 'الهدف' }, { header: 'إعلانات شغالة' }, { header: 'الصرف', money: true },
      { header: 'مرات الظهور', money: true }, { header: 'الضغطات', money: true }, { header: 'CTR', pct: true }, { header: 'رسايل' }, { header: 'تكلفة الرسالة', money: true },
      { header: 'فتح الصفحة' }, { header: 'إضافة للسلة' }, { header: 'مشتريات (بيكسل)' }, { header: 'أوردرات Shopify' }, { header: 'إيراد Shopify', money: true },
      { header: 'تكلفة الأوردر', money: true }, { header: 'العائد ROAS' }],
    rows,
  };
}

function dailySheet(from) {
  const days = db.prepare(`SELECT date, SUM(spend) spend, SUM(impressions) imp, SUM(clicks) clicks, SUM(messages) msgs, SUM(lpv) lpv, SUM(atc) atc, SUM(px_purchases) pxp
    FROM insights WHERE date>=? GROUP BY date ORDER BY date`).all(from);
  return {
    name: 'يوم بيوم',
    columns: [{ header: 'اليوم' }, { header: 'الصرف', money: true }, { header: 'مرات الظهور', money: true }, { header: 'الضغطات', money: true }, { header: 'رسايل' },
      { header: 'فتح الصفحة' }, { header: 'إضافة للسلة' }, { header: 'مشتريات (بيكسل)' }, { header: 'أوردرات من الإعلانات' }, { header: 'كل أوردرات المتجر' },
      { header: 'إيراد الإعلانات', money: true }, { header: 'العائد ROAS' }],
    rows: days.map((d) => {
      const a = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) rev FROM shopify_orders WHERE date=? AND cancelled=0 AND creative_id IS NOT NULL').get(d.date);
      const all = db.prepare('SELECT COUNT(*) n FROM shopify_orders WHERE date=? AND cancelled=0').get(d.date).n;
      return [d.date, n(Math.round(d.spend)), n(d.imp), n(d.clicks), n(d.msgs), n(d.lpv), n(d.atc), n(d.pxp), n(a.n), n(all), n(Math.round(a.rev)), d.spend ? r2(a.rev / d.spend) : ''];
    }),
  };
}

function provincesSheet(from) {
  const rows = db.prepare(`SELECT COALESCE(NULLIF(province,''),'غير معروف') prov, COUNT(*) n, SUM(CASE WHEN creative_id IS NOT NULL THEN 1 ELSE 0 END) ads,
    COALESCE(SUM(amount),0) rev, SUM(cancelled) canc FROM shopify_orders WHERE date>=? GROUP BY prov ORDER BY n DESC`).all(from);
  return {
    name: 'المحافظات',
    columns: [{ header: 'المحافظة' }, { header: 'كل الأوردرات' }, { header: 'منها من الإعلانات' }, { header: 'الملغي' }, { header: '% الإلغاء', pct: true }, { header: 'الإيراد', money: true }],
    rows: rows.map((r) => [r.prov, r.n, r.ads, r.canc, r.n ? r2(100 * r.canc / r.n) : 0, Math.round(r.rev)]),
  };
}

// من فيسبوك مباشرة (تقسيم سن/نوع ومنصة) — لو فشل بنكمّل من غيره
async function breakdownSheets(from, to) {
  const byAd = new Map(db.prepare('SELECT c.meta_ad_id, p.name pname FROM creatives c JOIN products p ON p.id=c.product_id WHERE c.meta_ad_id IS NOT NULL').all().map((r) => [r.meta_ad_id, r.pname]));
  const out = [];
  const agg = (rows, keyFn) => {
    const m = new Map();
    for (const r of rows) {
      if (!byAd.has(r.ad_id)) continue;
      const k = keyFn(r);
      const a = m.get(k) || { spend: 0, imp: 0, clicks: 0, msgs: 0, pxp: 0, pxv: 0 };
      a.spend += r.spend; a.imp += r.impressions; a.clicks += r.clicks; a.msgs += r.messages; a.pxp += r.px_purchases; a.pxv += r.px_value;
      m.set(k, a);
    }
    return [...m.entries()].sort((x, y) => y[1].spend - x[1].spend);
  };
  const cols = (first) => [...first.map((h) => ({ header: h })), { header: 'الصرف', money: true }, { header: 'مرات الظهور', money: true }, { header: 'الضغطات', money: true },
    { header: 'CTR', pct: true }, { header: 'رسايل' }, { header: 'تكلفة الرسالة', money: true }, { header: 'مشتريات (بيكسل)' }, { header: 'تكلفة الشراء (بيكسل)', money: true }, { header: 'ROAS (بيكسل)' }];
  const vals = (a) => [Math.round(a.spend), a.imp, a.clicks, a.imp ? r2(100 * a.clicks / a.imp) : 0, a.msgs, a.msgs ? Math.round(a.spend / a.msgs) : '', a.pxp, a.pxp ? Math.round(a.spend / a.pxp) : '', a.spend ? r2(a.pxv / a.spend) : ''];
  const G = { male: 'رجالة', female: 'ستات', unknown: 'غير معروف' };
  try {
    const rows = await meta.adBreakdown(from, to, 'age,gender');
    out.push({ name: 'السن والنوع', columns: cols(['المنتج', 'السن', 'النوع']),
      rows: agg(rows, (r) => `${byAd.get(r.ad_id)}|${r.age}|${r.gender}`).map(([k, a]) => [...k.split('|').map((x, i) => (i === 2 ? G[x] || x : x)), ...vals(a)]) });
  } catch (e) { log('warn', 'تقسيم السن والنوع: ' + e.message); }
  try {
    const rows = await meta.adBreakdown(from, to, 'publisher_platform,platform_position');
    out.push({ name: 'المنصات', columns: cols(['المنتج', 'المنصة', 'المكان']),
      rows: agg(rows, (r) => `${byAd.get(r.ad_id)}|${r.platform}|${r.position}`).map(([k, a]) => [...k.split('|'), ...vals(a)]) });
  } catch (e) { log('warn', 'تقسيم المنصات: ' + e.message); }
  return out;
}

// days = عدد أيام الأداء · ordersFrom/ordersTo = فترة الأوردرات
async function buildReport({ days = 7, ordersFrom, ordersTo } = {}) {
  const from = cairoDate(-days), to = cairoDate(0);
  const oFrom = ordersFrom || cairoDate(-1), oTo = ordersTo || cairoDate(-1);
  const orders = ordersSheet(oFrom, oTo);
  const sheets = [orders, creativesSheet(from), productsSheet(from), dailySheet(from), provincesSheet(from), ...(await breakdownSheets(from, to))];
  return { buffer: xlsx.build(sheets), orders: orders.count, from, to, oFrom, oTo };
}

async function sendReport(opts = {}) {
  const r = await buildReport(opts);
  const name = `hotan-ads_${r.oFrom === r.oTo ? r.oFrom : r.oFrom + '_' + r.oTo}.xlsx`;
  const period = r.oFrom === r.oTo ? r.oFrom : `${r.oFrom} ← ${r.oTo}`;
  await telegram.sendDocument(r.buffer, name,
    `📊 ملف الإكسيل\n🛒 الأوردرات: ${r.orders} (${period})\n📈 أداء الإعلانات: آخر ${opts.days || 7} أيام\n\nالشيتات: الأوردرات · أداء الكريتفات · المنتجات · يوم بيوم · المحافظات · السن والنوع · المنصات`, { cat: opts.cat });
  return r;
}

// ───── ملف الأوردرات كل ٨ ساعات ─────
function summarySheet(rows) {
  const m = new Map();
  for (const o of rows) {
    const d = JSON.parse(o.details || '{}');
    for (const i of d.items || []) {
      const k = `${i.title}|${i.variant || ''}`;
      const a = m.get(k) || { title: i.title, variant: i.variant || '', qty: 0, orders: 0, cancelled: 0 };
      if (o.cancelled) a.cancelled += i.qty || 0; else { a.qty += i.qty || 0; a.orders++; }
      m.set(k, a);
    }
  }
  return {
    name: 'ملخص القطع',
    columns: [{ header: 'المنتج' }, { header: 'المقاس / اللون' }, { header: 'عدد القطع' }, { header: 'عدد الأوردرات' }, { header: 'قطع ملغية' }],
    rows: [...m.values()].sort((x, y) => y.qty - x.qty).map((a) => [a.title, a.variant, a.qty, a.orders, a.cancelled]),
  };
}

async function sendNewOrders(sinceIso, untilIso, { title = '🛒 الأوردرات الجديدة', mark = true, full = false, cat } = {}) {
  const sheet = ordersSheet(null, null, { sinceIso, untilIso });
  const rows = ordersSheet.last;
  const fmt = (iso) => new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'short', ...(full ? { day: 'numeric', month: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' });
  const period = `${fmt(sinceIso)} ← ${fmt(untilIso)}`;
  if (!rows.length) {
    await telegram.send(`🛒 مفيش أوردرات ${mark ? 'جديدة ' : ''}(${period})`, { cat });
    return { orders: 0 };
  }
  const ok = rows.filter((o) => !o.cancelled);
  const revenue = Math.round(ok.reduce((s, o) => s + Number(o.amount || 0), 0));
  const fromAds = ok.filter((o) => o.creative_id).length;
  const pieces = ok.reduce((s, o) => s + (JSON.parse(o.details || '{}').items || []).reduce((n, i) => n + (i.qty || 0), 0), 0);
  const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).format(new Date(untilIso)).replace(/[^\d]+/g, '-');
  await telegram.sendDocument(xlsx.build([sheet, summarySheet(rows)]), `orders_${stamp}.xlsx`,
    `${title} (${period})\n📦 ${ok.length} أوردر · ${pieces} قطعة · ${revenue.toLocaleString('en')} ج\n📣 منهم من الإعلانات: ${fromAds}${rows.length - ok.length ? `\n❌ ملغي: ${rows.length - ok.length}` : ''}`, { cat });
  if (mark) db.prepare(`UPDATE shopify_orders SET notified=1 WHERE created_at > ? AND created_at <= ?`).run(sinceIso, untilIso);
  return { orders: rows.length };
}

module.exports = { buildReport, sendReport, sendNewOrders, ordersSheet };
