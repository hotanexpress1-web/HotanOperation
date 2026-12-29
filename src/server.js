require('./env');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { db, log, DATA_DIR } = require('./db');
const settings = require('./settings');
const telegram = require('./clients/telegram');
const meta = require('./clients/meta');
const claude = require('./clients/claude');
const shopify = require('./clients/shopify');
const { runDaily, committedBudget } = require('./jobs/generate');
const shopifyProduct = require('./jobs/shopifyProduct');
const { publishCreative } = require('./jobs/publish');
const { dailyReport, decide, executeDecision, rejectDecision, setCreativeStatus, syncInsights } = require('./jobs/analyze');
const { cairoDate, creativeStats, rangeOf, rangeStats } = require('./jobs/util');

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const WEBHOOK_SECRET = crypto.createHmac('sha256', SECRET).update('telegram').digest('hex').slice(0, 40);
if (!ADMIN_PASSWORD) { console.error('ADMIN_PASSWORD مش متحدد في .env'); process.exit(1); }

const app = express();
app.set('trust proxy', 1);

// ───── Webhooks (قبل express.json عشان توقيع Shopify محتاج الـ body زي ما هو) ─────
// Shopify: أوردر اتعمل/اتعدل/اتلغى ← نسحب على طول ويظهر في الأوبريشن لحظتها
let shopifyKick = null;
app.post('/shopify/webhook', express.raw({ type: '*/*', limit: '5mb' }), (req, res) => {
  if (!shopify.verifyWebhook(req.body, req.get('X-Shopify-Hmac-Sha256'))) return res.sendStatus(401);
  res.sendStatus(200);
  clearTimeout(shopifyKick);
  shopifyKick = setTimeout(() => require('./ops/core').pollShopify().catch((e) => log('warn', 'Shopify webhook: ' + e.message)), 1500);
});
// بوسطة: الشحنة حالتها اتغيرت
app.post('/bosta/webhook', express.json({ limit: '1mb' }), (req, res) => {
  const B = require('./clients/bosta');
  const got = String(req.get('Authorization') || '');
  const a = Buffer.from(got), b = Buffer.from(B.webhookSecret());
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.sendStatus(401);
  res.sendStatus(200);
  try {
    const p = req.body || {};
    require('./ops/core').applyBosta({ tracking: p.trackingNumber, state: p.state, type: p.type, reason: p.exceptionReason, businessReference: p.businessReference });
  } catch (e) { log('warn', 'بوسطة webhook: ' + e.message); }
});

// واتساب (Green API): رد العميل على رسالة التأكيد + حالة الرسايل
app.post('/greenapi/webhook', (req, res, next) => (require('./clients/greenapi').verify(req.get('Authorization')) ? next() : res.sendStatus(401)), express.json({ limit: '2mb' }), (req, res) => {
  try { require('./op/whatsapp').incoming(req.body || {}); } catch (e) { log('error', 'واتساب webhook: ' + e.message); }
  res.sendStatus(200);
});

app.use(cookieParser());
// ───── لوحة الأوبريشن: operation.<الدومين> (أو /ops على نفس الدومين) ─────
// الجديد (src/op) على /ops و operation.، والقديم (src/ops) على /ops-old لحد ما الجديد يخلص
const opsRouter = require('./ops/router');
const opRouter = require('./op/router');
app.use((req, res, next) => (req.method === 'GET' && /^\/ops(-old)?(\?|$)/.test(req.originalUrl) ? res.redirect(req.originalUrl.replace(/^\/ops(-old)?/, (m) => m + '/')) : next()));
app.use('/ops-old', opsRouter);
app.use((req, res, next) => (/^operation\./i.test(req.hostname || '') && !/^\/ops\//.test(req.path) ? opRouter(req, res, next) : next()));
app.use('/ops', opRouter);
app.use(express.json({ limit: '2mb' }));
require('./jobs/montage').mountWorker(app); // سيرفر المونتاج — بمفتاح لوحده، مش بكلمة سر اللوحة
app.use('/media', express.static(path.join(DATA_DIR, 'media'), { maxAge: '7d' }));
// الصفحة: المتصفح يسأل كل مرة (no-cache) علشان أي تحديث يظهر على طول من غير Ctrl+F5.
// السكريبت والتصميم: عليهم ?v=<بصمة> فبيتحفظوا على الجهاز سنة، وبيتغيروا لوحدهم مع أي تحديث (src/assets.js)
const assets = require('./assets');
app.get(['/', '/index.html'], (req, res) => assets.sendPage(res, path.join(assets.PUB, 'index.html')));
app.get('/sw.js', (req, res) => assets.sendSw(res, '/'));
app.use(express.static(assets.PUB, { index: false, setHeaders: assets.cacheHeaders }));

// ───── تسجيل الدخول ─────
const sessionToken = () => crypto.createHmac('sha256', SECRET).update('admin:' + ADMIN_PASSWORD).digest('hex');
const fails = new Map();
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 5 && Date.now() - f.t < 15 * 60000) return res.status(429).json({ error: 'محاولات كتير، استنى ربع ساعة' });
  const a = Buffer.from(String(req.body.password || ''));
  const b = Buffer.from(ADMIN_PASSWORD);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    fails.set(ip, { n: f.n + 1, t: Date.now() });
    return res.status(401).json({ error: 'كلمة السر غلط' });
  }
  fails.delete(ip);
  res.cookie('s', sessionToken(), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 86400000 });
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { res.clearCookie('s'); res.json({ ok: true }); });

const auth = (req, res, next) => (req.cookies.s === sessionToken() ? next() : res.status(401).json({ error: 'سجّل دخول' }));
app.use('/api', (req, res, next) => (req.path === '/login' ? next() : auth(req, res, next)));

const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { log('error', e.message); res.status(400).json({ error: e.message }); }
};
// للمهام الطويلة: نرد فورًا والشغل يكمل في الخلفية
const background = (name, fn) => (req, res) => {
  fn(req).then((r) => log('info', `${name}: ${JSON.stringify(r)}`)).catch((e) => log('error', `${name}: ${e.message}`));
  res.json({ ok: true, message: 'بدأ الشغل — النتيجة هتوصلك على تليجرام وفي السجل' });
};

// ───── فلتر الفرع: فرع Stores Empire (رقم، وفاضي = الافتراضي) أو فرع HOTAN OPERATION (products / furniture / clothes، و«hotan» = لسه متحددش) ─────
const HOTAN_BRANCHES = ['products', 'furniture', 'clothes'];
const prodBranch = (p) => (p.order_system === 'hotan' ? p.hotan_branch || 'hotan' : Number(p.se_branch) || Number(settings.get('se_branch')) || 0);
// ?branch=3 ← شرط SQL على الكريتفات (عمود product_id) لمنتجات الفرع ده بس. «all» أو فاضي = من غير فلتر
function branchSql(req, col = 'product_id') {
  const b = String(req.query.branch || '');
  if (!b || b === 'all') return '';
  const ids = db.prepare('SELECT id, se_branch, order_system, hotan_branch FROM products').all().filter((p) => String(prodBranch(p)) === b).map((p) => p.id);
  return ` AND ${col} IN (${ids.length ? ids.join(',') : '-1'})`;
}
// الفروع اللي ليها منتجات + عدد الإعلانات الشغالة في كل فرع
app.get('/api/ad-branches', wrap(() => {
  const m = new Map();
  for (const p of db.prepare("SELECT p.id, p.se_branch, p.order_system, p.hotan_branch, (SELECT COUNT(*) FROM creatives c WHERE c.product_id=p.id AND c.status='live') live FROM products p WHERE p.deleted_at IS NULL").all()) {
    const b = prodBranch(p); if (!b) continue;
    const x = m.get(b) || { id: b, live: 0, products: 0 };
    x.live += p.live; x.products++; m.set(b, x);
  }
  return [...m.values()].sort((a, b) => b.live - a.live || String(a.id).localeCompare(String(b.id)));
}));

// ───── نظرة عامة ─────
app.get('/api/overview', wrap((req) => {
  const bc = branchSql(req, 'c.product_id');
  const bcr = bc ? branchSql(req, 'creative_id IN (SELECT id FROM creatives WHERE product_id') + ')' : '';
  const bp = bc ? branchSql(req) : '';
  const y = cairoDate(-1);
  // ملخص الفترة المختارة في فلتر الأيام
  const range = rangeOf(req.query.range);
  const rw = range.from ? ' AND i.date>=? AND i.date<=?' : '', rwo = range.from ? ' AND date>=? AND date<=?' : '';
  const ra = range.from ? [range.from, range.to] : [];
  const rs = db.prepare(`SELECT COALESCE(SUM(i.spend),0) spend, COALESCE(SUM(i.messages),0) messages,
    COALESCE(SUM(CASE WHEN c.ad_goal='website' THEN i.spend ELSE 0 END),0) web FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE 1=1${rw}${bc}`).get(...ra);
  const ro = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) rev FROM shopify_orders WHERE creative_id IS NOT NULL AND cancelled=0${rwo}${bcr}`).get(...ra);
  const period = { key: range.key, label: range.label, spend: Math.round(rs.spend), messages: rs.messages, cpmsg: rs.messages ? Math.round((rs.spend - rs.web) / rs.messages) : null,
    orders: ro.n, revenue: Math.round(ro.rev), cpo: ro.n ? Math.round(rs.web / ro.n) : null, roas: rs.web ? +(ro.rev / rs.web).toFixed(2) : null };
  const t = db.prepare(`SELECT COALESCE(SUM(spend),0) spend, COALESCE(SUM(messages),0) messages, COALESCE(SUM(impressions),0) imp FROM insights WHERE date=?${bcr}`).get(y);
  const w = db.prepare(`SELECT COALESCE(SUM(spend),0) spend, COALESCE(SUM(messages),0) messages FROM insights WHERE date>=?${bcr}`).get(cairoDate(-7));
  // طلبات Shopify من الإعلانات وصرف إعلانات الموقع
  const ord = (since, until) => db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) rev FROM shopify_orders WHERE creative_id IS NOT NULL AND cancelled=0 AND date>=? AND date<=?${bcr}`).get(since, until);
  const webSpend = (since, until) => db.prepare(`SELECT COALESCE(SUM(i.spend),0) s FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE c.ad_goal='website' AND i.date>=? AND i.date<=?${bc}`).get(since, until).s;
  const oy = ord(y, y), ow = ord(cairoDate(-7), cairoDate(0));
  const wy = webSpend(y, y), ww = webSpend(cairoDate(-7), cairoDate(0));
  return {
    period,
    yesterday: { ...t, spend: Math.round(t.spend), cpmsg: t.messages ? Math.round(t.spend / t.messages) : null, orders: oy.n, revenue: Math.round(oy.rev), cpo: oy.n ? Math.round(wy / oy.n) : null },
    week: { spend: Math.round(w.spend), messages: w.messages, cpmsg: w.messages ? Math.round(w.spend / w.messages) : null, orders: ow.n, revenue: Math.round(ow.rev), cpo: ow.n ? Math.round(ww / ow.n) : null, web_spend: Math.round(ww) },
    shopify: !!(settings.get('shopify_store') && settings.get('shopify_client_id')),
    live: db.prepare(`SELECT COUNT(*) n FROM creatives WHERE status='live'${bp}`).get().n,
    committed: Math.round(committedBudget()),
    branch_budget: bp ? Math.round(db.prepare(`SELECT COALESCE(SUM(daily_budget),0) s FROM creatives WHERE status IN ('live','publishing')${bp}`).get().s) : null,
    cap: Number(settings.get('daily_spend_cap')),
    automation: settings.get('automation_enabled') === '1',
    image_approval: settings.get('image_approval') !== '0',
    pending: db.prepare("SELECT COUNT(*) n FROM reports WHERE status='pending'").get().n,
    balance: (() => { const r = db.prepare("SELECT value FROM settings WHERE key='state_balance_last'").get(); return r ? Math.round(Number(r.value)) : null; })(),
    // رصيد الحساب التاني (المنتجات) لو متسجل
    balance_2: meta.accInfo('2').id ? (() => { const r = db.prepare("SELECT value FROM settings WHERE key='state_balance_last_2'").get(); return r ? Math.round(Number(r.value)) : null; })() : undefined,
    balance_3: meta.accInfo('3').id ? (() => { const r = db.prepare("SELECT value FROM settings WHERE key='state_balance_last_3'").get(); return r ? Math.round(Number(r.value)) : null; })() : undefined,
    balance_limit: Number(settings.get('balance_alert_egp')) || 100,
  };
}));

// ───── المنتجات ─────
const PRODUCT_FIELDS = ['name', 'price', 'old_price', 'description', 'offer', 'sizes', 'colors', 'creatives_per_day', 'budget_per_creative', 'video_enabled', 'age_min', 'age_max', 'genders', 'ad_goal', 'shop_url', 'interest_keywords', 'advantage_audience', 'ask_weight', 'qty_offers', 'geo_regions', 'unit_cost', 'creative_notes', 'se_branch', 'order_system', 'hotan_branch', 'meta_acc', 'media_source', 'image_ad_mode', 'video_mode'];

app.get('/api/products', wrap((req) => {
  const since = cairoDate(-7);
  const range = rangeOf(req.query.range);
  return db.prepare('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY draft DESC, id DESC').all().map((p) => {
    const s = db.prepare(`SELECT COALESCE(SUM(i.spend),0) spend, COALESCE(SUM(i.messages),0) messages FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE c.product_id=? AND i.date>=?`).get(p.id, since);
    const o = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.amount),0) rev FROM shopify_orders o JOIN creatives c ON c.id=o.creative_id WHERE c.product_id=? AND o.cancelled=0 AND o.date>=?`).get(p.id, since);
    const ws = db.prepare(`SELECT COALESCE(SUM(i.spend),0) s FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE c.product_id=? AND c.ad_goal='website' AND i.date>=?`).get(p.id, since).s;
    return {
      ...p,
      branch: prodBranch(p),
      // الحساب الإعلاني الفعلي (بعد التلقائي) — بيظهر في الكارت لو فيه حسابين
      acc: meta.accounts().length > 1 ? meta.accOf(p) : null,
      images: db.prepare('SELECT id, file, ad_used FROM product_images WHERE product_id=? ORDER BY id').all(p.id),
      shop_images: db.prepare('SELECT id, file, on_shopify, gen FROM shop_images WHERE product_id=? ORDER BY id').all(p.id),
      videos: db.prepare('SELECT id, file, ad_used FROM product_videos WHERE product_id=? ORDER BY id').all(p.id),
      live: db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='live'").get(p.id).n,
      week_spend: Math.round(s.spend), week_messages: s.messages, week_cpmsg: s.messages ? Math.round(s.spend / s.messages) : null,
      week_orders: o.n, week_revenue: Math.round(o.rev), week_cpo: o.n ? Math.round(ws / o.n) : null,
      // كل إعلانات المنتج (شغالة ومتوقفة) — صرف النهارده والإجمالي والنتيجة
      // صور مستنية موافقتك
      review: db.prepare("SELECT id, kind, angle, headline, post_text, files, review_ok FROM creatives WHERE product_id=? AND status='review' ORDER BY id").all(p.id)
        .map((c) => ({ ...c, files: JSON.parse(c.files || '[]') })),
      ads: db.prepare("SELECT id, kind, ad_goal, angle, headline, status, daily_budget, files, batch_date, error, meta_status, meta_review, on_shopify FROM creatives WHERE product_id=? AND status IN ('live','paused','publishing','failed','draft') ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'publishing' THEN 1 WHEN 'draft' THEN 2 WHEN 'paused' THEN 3 ELSE 4 END, id DESC LIMIT 40").all(p.id)
        .map((c) => {
          const st = creativeStats(c.id, cairoDate(0));
          return { ...c, files: JSON.parse(c.files || '[]'), today: st.recent, total: st.lifetime, per: rangeStats(c.id, range) };
        }),
    };
  });
}));

function pick(body) {
  const o = {};
  for (const f of PRODUCT_FIELDS) if (f in body) o[f] = body[f];
  return o;
}

function checkGoal(o) {
  if ('ad_goal' in o && !['messages', 'website'].includes(o.ad_goal)) throw new Error('هدف إعلان غير معروف');
  if ('shop_url' in o) o.shop_url = String(o.shop_url || '').trim();
  if ('advantage_audience' in o && !['', '0', '1', null].includes(o.advantage_audience)) throw new Error('قيمة Advantage+ غلط');
  if ('qty_offers' in o) {
    const of = require('./offers');
    const unit = Number(of.norm(o.price ?? '').replace(/[^\d.]/g, '')) || null;
    const list = of.parse(o.qty_offers, unit);
    o.qty_offers = JSON.stringify(list);
    o._warn = of.warnings(list, unit);
  }
  if ('geo_regions' in o) {
    const arr = Array.isArray(o.geo_regions) ? o.geo_regions : (() => { try { return JSON.parse(o.geo_regions || '[]'); } catch { return []; } })();
    const ok = arr.filter((x) => require('./geo').BY_ID.has(x));
    o.geo_regions = JSON.stringify([...new Set(ok)]);
  }
  if ('ask_weight' in o && !['', '0', '1', null].includes(o.ask_weight)) throw new Error('قيمة الوزن غلط');
  if ('order_system' in o && !['', 'empire', 'hotan', null].includes(o.order_system)) throw new Error('اختيار سيستم الأوردرات غلط');
  if ('hotan_branch' in o && !HOTAN_BRANCHES.includes(o.hotan_branch)) throw new Error('اختار فرع HOTAN OPERATION');
  if (o.order_system === 'hotan' && !o.hotan_branch) throw new Error('اختار فرع HOTAN OPERATION');
  if ('meta_acc' in o && !['', '1', '2', '3'].includes(String(o.meta_acc ?? ''))) throw new Error('الحساب الإعلاني غلط');
  if ('media_source' in o && !['generate', 'own'].includes(o.media_source)) throw new Error('اختيار «صور الإعلانات» غلط');
  if ('image_ad_mode' in o && !['each', 'carousel'].includes(o.image_ad_mode)) throw new Error('اختيار «إعلانات الصور» غلط');
  if ('video_mode' in o && !['generate', 'own', 'both', 'none'].includes(o.video_mode)) throw new Error('اختيار «الفيديو» غلط');
  // video_enabled (القديم) ماشي مع video_mode: فيديو السيستم = generate أو both
  if ('video_mode' in o) o.video_enabled = ['generate', 'both'].includes(o.video_mode) ? 1 : 0;
  else if ('video_enabled' in o) o.video_mode = Number(o.video_enabled) ? 'generate' : 'none';
  if (o.ask_weight === '') o.ask_weight = null;
  if (o.advantage_audience === '') o.advantage_audience = null;
  if (o.shop_url && !/^https?:\/\/\S+$/.test(o.shop_url)) throw new Error('لينك المنتج لازم يبدأ بـ https://');
  if (o.ad_goal === 'website' && !o.shop_url && !settings.get('shopify_client_id')) throw new Error('حط لينك المنتج على Shopify، أو وصّل Shopify من الإعدادات والسيستم هيعمل الصفحة لوحده');
}

// ───── افتراضيات المنتج الجديد: بتتملي في نافذة «منتج جديد»، وبتكمّل اللي بنك المنتجات مبيبعتوش ─────
const NOT_DEFAULT = ['name', 'shop_url', 'video_enabled'];
function productDefaults() { try { return JSON.parse(settings.get('product_defaults')) || {}; } catch { return {}; } }
function saveDefaults(body) {
  const o = {};
  for (const [k, v] of Object.entries(pick(body))) {
    if (NOT_DEFAULT.includes(k) || v == null) continue;
    const x = k === 'geo_regions' ? (Array.isArray(v) ? v : []) : String(v).trim();
    if (x.length) o[k] = x;
  }
  const range = (k, t, min, max) => { if (k in o && !(Number(o[k]) >= min && Number(o[k]) <= max)) throw new Error(`${t}: من ${min} لـ ${max}`); };
  range('creatives_per_day', 'كريتف في اليوم', 1, 10); range('budget_per_creative', 'ميزانية الإعلان', 50, 100000);
  range('age_min', 'السن من', 18, 65); range('age_max', 'السن لحد', 18, 65); range('unit_cost', 'تكلفة القطعة', 0, 1e7);
  if (Number(o.age_min || 18) > Number(o.age_max || 65)) throw new Error('السن «من» أكبر من «لحد»');
  if (o.order_system !== 'hotan') delete o.hotan_branch;
  if (o.order_system !== 'empire') delete o.se_branch;
  // نفس مراجعة المنتج، بس الفرع ممكن يفضل «اختار كل مرة»
  const { order_system, ...check } = o;
  if (order_system && !['empire', 'hotan'].includes(order_system)) throw new Error('اختيار سيستم الأوردرات غلط');
  checkGoal(check);
  settings.setMany({ product_defaults: JSON.stringify(o) });
}
app.get('/api/product-defaults', wrap(() => productDefaults()));
app.post('/api/product-defaults', wrap((req) => { saveDefaults(req.body || {}); return { ok: true, message: 'الافتراضيات اتحفظت ✅ — هتظهر في أي منتج جديد' }; }));

function createProduct(body, draft = false) {
  // السيستم والفرع لازم ييجوا من الاختيار نفسه، مش من الافتراضي
  const { order_system: _s, hotan_branch: _h, se_branch: _b, ...def } = productDefaults();
  const o = { ...def, ...pick(body) };
  if (!o.name) throw new Error('اكتب اسم المنتج');
  if (!o.order_system && !draft) throw new Error('اختار السيستم اللي أوردراته هتتسجل فيه');
  checkGoal(o);
  if (draft) o.draft = 1;
  const warn = o._warn || []; delete o._warn;
  const keys = Object.keys(o);
  const r = db.prepare(`INSERT INTO products (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => o[k]));
  if (o.order_system === 'hotan') db.prepare('UPDATE products SET order_system_at=? WHERE id=?').run(new Date().toISOString(), r.lastInsertRowid);
  return { id: r.lastInsertRowid, ...(warn.length ? { message: 'اتحفظ ✅ — تنبيه: ' + warn.join(' · ') } : {}) };
}
// الدرافت (من بنك المنتجات) مبيتنشرش ولا بيتشغل قبل ما بياناته تتكمل
app.post(/^\/api\/products\/(\d+)\/(mode|pipeline|shopify|generate|own-creative)$/, (req, res, next) => {
  const p = db.prepare('SELECT draft FROM products WHERE id=?').get(Number(req.params[0]));
  if (p?.draft) return res.status(400).json({ error: '📝 المنتج ده درافت — دوس «كمّل بياناته» واحفظ الأول' });
  next();
});
app.post('/api/products', wrap((req) => createProduct(req.body)));
// بنك المنتجات: كتالوج المورد للفرز قبل ما يبقى منتج
require('./jobs/bank').mount(app, { wrap, createProduct });
require('./jobs/montage').mount(app, { wrap });

app.put('/api/products/:id', wrap(async (req) => {
  const o = pick(req.body);
  checkGoal(o);
  // لو الاهتمامات اتغيرت، نعيد البحث عنها في فيسبوك في النشر الجاي
  const cur = db.prepare('SELECT interest_keywords FROM products WHERE id=?').get(req.params.id);
  if (cur && 'interest_keywords' in o && String(o.interest_keywords || '') !== String(cur.interest_keywords || '')) db.prepare('UPDATE products SET interests=NULL WHERE id=?').run(req.params.id);
  const warn = o._warn || []; delete o._warn;
  const warnMsg = warn.length ? ' — تنبيه: ' + warn.join(' · ') : '';
  const before = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  const keys = Object.keys(o);
  if (keys.length) db.prepare(`UPDATE products SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`).run(...keys.map((k) => o[k]), req.params.id);
  if ('order_system' in o) setSystem(before, o.order_system);
  if (before?.draft) { // بياناته كملت ← منتج عادي (مقفول، ولسه مفيش حاجة اتنشرت)
    const a = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
    const ready = !!shopifyProduct.toNum(a.price) && !!a.order_system;
    if (ready) db.prepare('UPDATE products SET draft=0 WHERE id=?').run(a.id);
    return { ok: true, message: (ready ? '✅ بياناته كملت — تقدر تنشره دلوقتي من «🚀 نشر»' : '📝 اتحفظ ولسه درافت — ناقص سعر البيع') + warnMsg };
  }
  // لو المحافظات اتغيرت: نجيب keys فيسبوك دلوقتي ونقول لو فيه محافظة ملقتهاش
  let geoMsg = '';
  if ('geo_regions' in o && String(o.geo_regions) !== String(before?.geo_regions ?? '[]')) {
    db.prepare('UPDATE products SET geo_keys=NULL WHERE id=?').run(req.params.id);
    try {
      const g = await require('./jobs/targeting').ensureGeo(db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id));
      if (g.missing.length) geoMsg = ` — ⚠️ محافظات ملقتهاش في فيسبوك: ${g.missing.join('، ')}`;
      else if (g.keys.length) geoMsg = ` — 📍 ${g.keys.length} محافظة اتأكدت في فيسبوك (هتتطبق على الإعلانات الجديدة)`;
    } catch (e) { geoMsg = ` — ⚠️ مقدرتش أتأكد من المحافظات دلوقتي: ${e.message}`; }
  }
  // لو المنتج عنده صفحة على Shopify، نحدّثها
  if (before?.shopify_product_id) {
    try {
      const done = await shopifyProduct.syncToShopify(Number(req.params.id), before);
      if (done?.length) return { ok: true, message: `اتحفظ ✅ واتحدّث على Shopify: ${done.join('، ')}${warnMsg}${geoMsg}` };
    } catch (e) {
      log('error', 'تحديث Shopify: ' + e.message);
      return { ok: true, message: `اتحفظ هنا، بس تحديث Shopify فشل: ${e.message}${warnMsg}` };
    }
  }
  return { ok: true, ...(warnMsg || geoMsg ? { message: 'اتحفظ ✅' + warnMsg + geoMsg } : {}) };
}));

// السلة: «🗑 امسح» ← السلة 30 يوم (إعلاناته تتوقف + Shopify مسودة) ← ترجّعه أو تمسحه نهائي
const trashJob = require('./jobs/trash');
app.get('/api/products/trash', wrap(() => trashJob.list()));
app.post('/api/products/:id/trash', wrap((req) => trashJob.trash(Number(req.params.id))));
app.post('/api/products/:id/restore', wrap((req) => trashJob.restore(Number(req.params.id))));
// المسح النهائي من السلة بس
app.delete('/api/products/:id', wrap((req) => trashJob.forever(Number(req.params.id))));

// أوردرات المنتج بتتسجل فين — من وقت الاختيار (القديم بيفضل مكانه)
function setSystem(p, system) {
  const to = system === 'hotan' ? 'hotan' : 'empire';
  if (!p || (p.order_system === 'hotan' ? 'hotan' : 'empire') === to) return;
  db.prepare('UPDATE products SET order_system=?, order_system_at=? WHERE id=?').run(to, new Date().toISOString(), p.id);
  log('info', `«${p.name}»: أوردراته الجديدة هتتسجل في ${to === 'hotan' ? 'HOTAN OPERATION' : 'Stores Empire'}`);
}
app.post('/api/products/:id/mode', wrap((req) => {
  const mode = req.body.mode;
  if (!['active', 'analyze_only', 'off'].includes(mode)) throw new Error('وضع غير معروف');
  db.prepare('UPDATE products SET mode=? WHERE id=?').run(mode, req.params.id);
  log('info', `المنتج #${req.params.id} بقى ${mode}`);
  return { ok: true };
}));

app.post('/api/products/:id/pause-all', wrap(async (req) => {
  const list = db.prepare("SELECT * FROM creatives WHERE product_id=? AND status='live'").all(req.params.id);
  const errors = [];
  for (const c of list) await setCreativeStatus(c, false).catch((e) => errors.push(`C${c.id}: ${e.message}`));
  return { paused: list.length - errors.length, errors };
}));

// صفحة Shopify للمنتج
app.post('/api/products/:id/shopify', wrap(async (req) => {
  const r = await shopifyProduct.createForProduct(Number(req.params.id));
  return { ...r, message: r.active ? 'الصفحة موجودة ومنشورة بالفعل' : 'اتعملت مسودة على Shopify — وافق عليها من هنا أو من تليجرام' };
}));
app.post('/api/products/:id/shopify/approve', wrap(async (req) => ({ message: await shopifyProduct.approve(Number(req.params.id)) })));
app.post('/api/products/:id/shopify/reject', wrap(async (req) => ({ message: await shopifyProduct.reject(Number(req.params.id)) })));

// زرار «🚀 نشر»: الخطوات اللي متعلّم عليها
app.post('/api/products/:id/pipeline', async (req, res) => {
  const opts = { creative: !!req.body.creative, shopify: !!req.body.shopify, ads: !!req.body.ads };
  if (!opts.creative && !opts.shopify && !opts.ads) return res.status(400).json({ error: 'علّم على خطوة واحدة على الأقل' });
  const pipe = require('./jobs/pipeline');
  // الفحص قبل النشر: لو فيه مشكلة ترجع للوحة على طول ومن غير ما يتصرف حاجة
  let pf;
  try { pf = await pipe.preflight(Number(req.params.id), opts); } catch (e) { return res.status(500).json({ error: 'الفحص قبل النشر وقع: ' + e.message }); }
  if (pf.errors.length) return res.status(400).json({ error: '⛔ النشر مبدأش:\n• ' + pf.errors.join('\n• ') });
  pipe.run(Number(req.params.id), opts)
    .then((r) => log('info', `النشر #${req.params.id}: ${JSON.stringify(r)}`)).catch((e) => log('error', `النشر: ${e.message}`));
  res.json({ ok: true, message: 'بدأ النشر — تابع الخطوات على تليجرام 🚀' + (pf.warnings.length ? '\n⚠️ ' + pf.warnings.join('\n⚠️ ') : '') });
});

// موافقة الصور: decisions = { creativeId: true/false } — لما الدفعة كلها تتحسم النشر بيكمّل لوحده
app.post('/api/products/:id/review', wrap(async (req) => {
  const review = require('./jobs/review');
  const pid = Number(req.params.id);
  const r = req.body.all === 'yes' || req.body.all === 'no'
    ? await review.decideRest(pid, req.body.all === 'yes')
    : await review.decide(pid, req.body.decisions || {});
  const msg = r.started
    ? (r.ok || db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='review' AND review_ok=1").get(pid).n
      ? '👌 اتحسمت كل الصور — النشر بيكمّل باللي وافقت عليه، تابع على تليجرام'
      : '🗑 كل الصور اترفضت — مفيش حاجة اتنشرت')
    : `اتسجل ✅ — فاضل ${r.left} صورة تحسمها`;
  return { ...r, message: msg };
}));
// صورة مش عاجباك بعد النشر: تتشال من صفحة Shopify (وإعلانها يتوقف لو شغال)
app.post('/api/creatives/:id/unshop', wrap(async (req) => ({ message: await require('./jobs/review').removeFromShop(Number(req.params.id), { pauseAd: req.body.pause !== false }) })));

app.post('/api/products/:id/generate', background('توليد يدوي', (req) => runDaily({ productId: Number(req.params.id), force: true })));

// رفع الصور الأساسية
const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA_DIR, 'media', 'products'),
    filename: (req, file, cb) => cb(null, `p${req.params.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${(path.extname(file.originalname) || '.jpg').toLowerCase()}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
app.post('/api/products/:id/images', upload.array('images', 8), wrap((req) => {
  for (const f of req.files || []) db.prepare('INSERT INTO product_images (product_id, file) VALUES (?, ?)').run(req.params.id, f.filename);
  return { uploaded: (req.files || []).length };
}));
// صور صفحة Shopify بس: مبتدخلش في الإعلانات. لو الصفحة موجودة بتتضاف لها على طول، ولو لأ بتستنى النشر
app.post('/api/products/:id/shop-images', upload.array('images', 15), wrap(async (req) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM products WHERE id=?').get(id)) throw new Error('المنتج مش موجود');
  if (!(req.files || []).length) throw new Error('ارفع صورة (jpg / png / webp)');
  for (const f of req.files) db.prepare('INSERT INTO shop_images (product_id, file) VALUES (?, ?)').run(id, f.filename);
  let added = 0, warn = null;
  try { added = await shopifyProduct.addShopImages(id); }
  catch (e) { warn = e.message; log('error', `صور صفحة Shopify #${id}: ${e.message}`); }
  return { uploaded: req.files.length, added, warn };
}));
app.post('/api/products/:id/shop-images/generate', wrap((req) => require('./jobs/productShot').forShop(req.params.id, req.body?.replace)));
app.delete('/api/shop-images/:id', wrap(async (req) => {
  const file = await shopifyProduct.removeShopImage(Number(req.params.id));
  if (file) fs.rmSync(path.join(DATA_DIR, 'media', 'products', file), { force: true });
  return { ok: true };
}));
// كريتف جاهز: صور الإعلان نفسه (مش صور المنتج) ← تتنشر إعلانات على طول
const uploadCreative = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA_DIR, 'media', 'creatives'),
    filename: (req, file, cb) => cb(null, `own_p${req.params.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${(path.extname(file.originalname) || '.jpg').toLowerCase()}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
app.post('/api/products/:id/own-creative', uploadCreative.array('images', 10), (req, res) => {
  const files = (req.files || []).map((f) => f.filename);
  if (!files.length) return res.status(400).json({ error: 'ارفع صورة (jpg / png / webp)' });
  const opts = { headline: (req.body.headline || '').trim(), post_text: (req.body.post_text || '').trim(), budget: req.body.budget, publish: req.body.publish !== '0' };
  require('./jobs/ownCreative').addOwn(Number(req.params.id), files, opts)
    .then((r) => log('info', `كريتف جاهز: ${JSON.stringify(r)}`)).catch((e) => log('error', `كريتف جاهز: ${e.message}`));
  res.json({ ok: true, message: `اترفع ${files.length} — بيتنشر دلوقتي، النتيجة هتوصلك على تليجرام` });
});
// فيديوهات المنتج: كل فيديو بيتعمل بيه إعلان لوحده (لو «الفيديو» = فيديوهاتي أو الاتنين)
const uploadVideo = multer({
  storage: multer.diskStorage({
    destination: path.join(DATA_DIR, 'media', 'products'),
    filename: (req, file, cb) => cb(null, `v${req.params.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${(path.extname(file.originalname) || '.mp4').toLowerCase().replace(/^\.(?!mp4$|mov$|m4v$|webm$).*/, '.mp4')}`),
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^video\/(mp4|quicktime|webm|x-m4v)$/.test(file.mimetype)),
});
app.post('/api/products/:id/videos', uploadVideo.array('videos', 10), wrap((req) => {
  if (!db.prepare('SELECT id FROM products WHERE id=?').get(req.params.id)) throw new Error('المنتج مش موجود');
  for (const f of req.files || []) db.prepare('INSERT INTO product_videos (product_id, file) VALUES (?, ?)').run(req.params.id, f.filename);
  if (!(req.files || []).length) throw new Error('ارفع فيديو mp4 أو mov');
  log('info', `المنتج #${req.params.id}: اترفع ${(req.files || []).length} فيديو`);
  return { uploaded: req.files.length };
}));
app.delete('/api/videos/:id', wrap((req) => {
  const v = db.prepare('SELECT * FROM product_videos WHERE id=?').get(req.params.id);
  if (v) {
    // لو اتعمل بيه إعلان، الملف بيفضل (نسخة الكريتف ليها لينك لوحدها) — بنمسح نسخة المنتج بس
    fs.rmSync(path.join(DATA_DIR, 'media', 'products', v.file), { force: true });
    db.prepare('DELETE FROM product_videos WHERE id=?').run(v.id);
  }
  return { ok: true };
}));
app.delete('/api/images/:id', wrap((req) => {
  const img = db.prepare('SELECT * FROM product_images WHERE id=?').get(req.params.id);
  if (img) {
    fs.rmSync(path.join(DATA_DIR, 'media', 'products', img.file), { force: true });
    db.prepare('DELETE FROM product_images WHERE id=?').run(img.id);
  }
  return { ok: true };
}));

app.get('/api/governorates', wrap(() => require('./geo').GOVS.map((g) => ({ id: g.id, ar: g.ar }))));

// ───── الكريتفات ─────
app.get('/api/creatives', wrap((req) => {
  const where = req.query.product_id ? 'WHERE c.product_id = ?' : '';
  const args = req.query.product_id ? [req.query.product_id] : [];
  return db.prepare(`SELECT c.*, p.name product_name FROM creatives c JOIN products p ON p.id=c.product_id ${where} ORDER BY c.id DESC LIMIT 300`).all(...args)
    .map((c) => ({ ...c, files: JSON.parse(c.files || '[]'), stats: creativeStats(c.id, cairoDate(-2)) }));
}));
app.get('/api/creatives/:id/issues', wrap(async (req) => {
  const c = db.prepare('SELECT meta_ad_id FROM creatives WHERE id=?').get(req.params.id);
  if (!c?.meta_ad_id) throw new Error('الكريتف ملوش إعلان على فيسبوك');
  return meta.adIssues(c.meta_ad_id);
}));
app.delete('/api/creatives/:id', wrap((req) => require('./jobs/trash').deleteCreative(Number(req.params.id))));
app.post('/api/creatives/:id/pause', wrap(async (req) => { await setCreativeStatus(db.prepare('SELECT * FROM creatives WHERE id=?').get(req.params.id), false); return { ok: true }; }));
app.post('/api/creatives/:id/activate', wrap(async (req) => { await setCreativeStatus(db.prepare('SELECT * FROM creatives WHERE id=?').get(req.params.id), true); return { ok: true }; }));
app.post('/api/creatives/:id/budget', wrap(async (req) => {
  const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(req.params.id);
  const b = Number(req.body.budget);
  if (!(b >= 50)) throw new Error('الميزانية لازم تكون 50 جنيه أو أكتر');
  await meta.setDailyBudget(c.meta_adset_id, b);
  db.prepare('UPDATE creatives SET daily_budget=? WHERE id=?').run(b, c.id);
  return { ok: true };
}));
// withLock: عشان التحديث الأوتوماتيك يستنى إعادة النشر تخلص وميقطعهاش
app.post('/api/creatives/:id/retry', background('إعادة نشر', (req) => require('./jobs/util').withLock(`retry_${req.params.id}`, () => publishCreative(Number(req.params.id)))));

// ───── التقارير والقرارات ─────
app.get('/api/reports', wrap(() => db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 60').all()));
app.post('/api/reports/:id/approve', wrap(async (req) => ({ result: await executeDecision(Number(req.params.id)) })));
app.post('/api/reports/:id/reject', wrap((req) => { rejectDecision(Number(req.params.id)); return { ok: true }; }));
app.post('/api/run/generate', background('توليد يومي', () => runDaily({ force: false })));
app.post('/api/run/report', background('تقرير', () => dailyReport()));
app.post('/api/run/decide', background('قرار', () => decide()));
app.post('/api/run/sync', wrap(async () => ({ rows: await syncInsights(7) })));
// وقت آخر تحديث للأرقام (يدوي أو أوتوماتيك)
const settingVal = (k) => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) || {}).value || null;
app.get('/api/sync-status', wrap(() => ({ at: settingVal('last_insights_sync'), orders: settingVal('last_orders_sync') })));
app.post('/api/run/adstatus', wrap(async () => ({ n: await require('./jobs/adstatus').sync() })));
// ملف الإكسيل: تحميل من اللوحة أو إرسال للتشانل
app.get('/api/export.xlsx', async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
    const r = await require('./jobs/excel').buildReport({ days, ordersFrom: cairoDate(-days), ordersTo: cairoDate(0) });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="hotan-ads_${r.oFrom}_${r.oTo}.xlsx"`);
    res.send(r.buffer);
  } catch (e) { log('error', 'إكسيل: ' + e.message); res.status(400).json({ error: e.message }); }
});
app.post('/api/run/excel', background('ملف إكسيل', async (req) => {
  const days = Math.min(90, Math.max(1, Number(req.body?.days) || 7));
  await syncInsights(days).catch((e) => log('warn', e.message));
  // من اللوحة: بيروح لقناة «إكسيل التقرير» (حتى لو الإشعار مقفول — انت اللي طلبته)
  return require('./notify').forced(() => require('./jobs/excel').sendReport({ days, ordersFrom: cairoDate(-days), ordersTo: cairoDate(0), cat: 'daily_excel' }));
}));
// ───── الطلبات ─────
const ordersQ = (req) => ({ from: req.query.from || null, to: req.query.to || null, product: req.query.product || '', status: req.query.status || 'all', q: req.query.q || '', ads: req.query.ads || '' });
app.get('/api/orders', wrap((req) => {
  const ord = require('./jobs/orders');
  const rows = ord.search(ordersQ(req));
  const ok = rows.filter((o) => !o.cancelled);
  return {
    total: rows.length, ok: ok.length, cancelled: rows.length - ok.length,
    revenue: Math.round(ok.reduce((a, o) => a + Number(o.amount || 0), 0)),
    pieces: ok.reduce((a, o) => a + (JSON.parse(o.details || '{}').items || []).reduce((n, i) => n + (i.qty || 0), 0), 0),
    from_ads: ok.filter((o) => o.creative_id).length,
    last_sync: (db.prepare("SELECT MAX(created_at) t FROM shopify_orders").get() || {}).t,
    orders: ord.view(rows.slice(0, 500)),
  };
}));
// تتبع الأوردرات (حالة فاتورة كل أوردر في Stores Empire)
app.get('/api/tracking', wrap((req) => require('./jobs/tracking').list({ ...ordersQ(req), se_status: req.query.se_status || '', outcome: req.query.outcome || '', page: req.query.page, per: req.query.per })));
app.get('/api/tracking/followup-check', wrap(async () => {
  const tg = require('./clients/telegram');
  const chat = settings.get('followup_chat_id');
  if (!chat) return { linked: false };
  const me = await tg.call('getMe', {});
  const mem = await tg.call('getChatMember', { chat_id: chat, user_id: me.id }).catch((e) => ({ error: e.message }));
  const info = await tg.call('getChat', { chat_id: chat }).catch(() => ({}));
  return { linked: true, chat, title: info.title, type: info.type, bot: me.username, status: mem.status, error: mem.error, reads_all: me.can_read_all_group_messages };
}));
app.post('/api/tracking/sheet', multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } }).single('file'), async (req, res) => {
  try {
    if (!req.file) throw new Error('ارفع ملف Excel');
    await require('./jobs/tracking').sync({ linkLimit: 80, refreshLimit: 0 }).catch(() => {});
    const fu = require('./jobs/followup');
    const r = await fu.apply(await fu.readAny(req.file.buffer, req.file.originalname, req.file.mimetype));
    res.json({ ok: true, ...r, message: fu.summary(r, req.file.originalname) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/tracking/outcome', wrap(async (req) => {
  const ss = require('./jobs/seStatus');
  // تدوير / مغلق / لم يرد / تهرب ← يرجع «لم يتم التأكيد» هنا وفي Stores Empire
  if (ss.RESET.includes(req.body.outcome)) return { ...(await ss.resetOrder(String(req.body.id || ''), req.body.outcome)), reset: true };
  return require('./jobs/outcomes').setOutcome(String(req.body.id || ''), req.body);
}));
app.post('/api/tracking/branch-test', wrap(() => require('./jobs/branchGroups').testAll()));
// رسالة لجروب المتابعة (تقارير)
app.post('/api/tracking/followup-message', wrap(async (req) => {
  const chat = settings.get('followup_chat_id');
  if (!chat) throw new Error('جروب المتابعة مش متسجل');
  await require('./jobs/followup').sendLong(chat, String(req.body.text || '').slice(0, 20000));
  return { ok: true };
}));
app.post('/api/empire/reset-invoice', wrap(async (req) => ({ ok: await require('./jobs/seStatus').resetInvoice(String(req.body.serial || '').trim()) })));
// مرة واحدة: المواقف القديمة (تدوير/مغلق/لم يرد/تهرب) ترجع لم يتم التأكيد
app.post('/api/tracking/reset-old', wrap(async () => {
  const ss = require('./jobs/seStatus');
  const rows = db.prepare(`SELECT order_id, outcome FROM order_outcomes WHERE outcome IN (${ss.RESET.map(() => '?').join(',')})`).all(...ss.RESET);
  const out = { total: rows.length, ok: 0, fail: [] };
  for (const r of rows) { try { await ss.resetOrder(r.order_id, r.outcome); out.ok++; } catch (e) { out.fail.push(e.message); } }
  return out;
}));
// رجوع الملغي والمغلق لـ «لم يتم التأكيد»
app.get('/api/tracking/revive', wrap(() => require('./jobs/revive').state()));
app.post('/api/tracking/revive', wrap((req) => require('./jobs/revive').start({ limit: Number(req.body.limit) || 0 })));
app.post('/api/tracking/revive/stop', wrap(() => require('./jobs/revive').stop()));
app.post('/api/tracking/sync', wrap(() => require('./jobs/tracking').sync({ linkLimit: 150, refreshLimit: 300 })));
app.get('/api/orders/products', wrap(() => require('./jobs/orders').productNames()));
app.get('/api/orders.xlsx', (req, res) => {
  try {
    const rows = require('./jobs/orders').search(ordersQ(req)).reverse();
    const ex = require('./jobs/excel');
    const buf = require('./xlsx').build([ex.ordersSheet(null, null, { rows })]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="orders_${cairoDate(0)}.xlsx"`);
    res.send(buf);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
// سحب الطلبات من Shopify لفترة (لو حاجة ضاعت) — Shopify بيدي آخر ٦٠ يوم من غير صلاحية read_all_orders
app.post('/api/orders/sync', wrap(async (req) => {
  const days = Math.min(60, Math.max(1, Number(req.body.days) || 30));
  const n = await require('./jobs/analyze').syncOrders(days);
  return { n, message: `اتسحب ${n} طلب من Shopify (آخر ${days} يوم) ✅` };
}));
app.get('/api/logs', wrap(() => db.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 200').all()));

// ───── الإعلانات الحالية: كل منتج ← حملاته (موقع / رسايل) ← المجموعات الإعلانية (كل كريتف = مجموعة) ─────
app.get('/api/live-ads', wrap((req) => {
  const all = req.query.all === '1';
  const today = cairoDate(0);
  const range = rangeOf(req.query.range);
  const rw = range.from ? ' AND date>=? AND date<=?' : '';
  const ra = range.from ? [range.from, range.to] : [];
  const rate = (Number(settings.get('loss_rate')) || 50) / 100;
  const { lifetime } = require('./jobs/losers');
  const account = String(settings.get('meta_ad_account') || '').replace(/^act_/, '');
  const rows = db.prepare(`SELECT c.*, p.name pname, p.unit_cost, p.meta_campaign_id, p.meta_web_campaign_id, p.meta_web_campaign_kind, p.meta_campaign_acc, p.meta_web_campaign_acc
    FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.status IN ('live','paused','publishing') AND c.meta_adset_id IS NOT NULL${branchSql(req, 'c.product_id')}
    ORDER BY p.id, c.ad_goal, c.status='live' DESC, c.id DESC`).all();
  // الصرف والنتيجة في الفترة المختارة (النهارده / امبارح / ٧ أيام / ٣٠ يوم / الإجمالي)
  const tIns = db.prepare(`SELECT COALESCE(SUM(spend),0) spend, COALESCE(SUM(messages),0) messages, COALESCE(SUM(clicks),0) clicks, COALESCE(SUM(impressions),0) impressions FROM insights WHERE creative_id=?${rw}`);
  const tOrd = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) v FROM shopify_orders WHERE creative_id=? AND cancelled=0${rw}`);
  const lMsg = db.prepare('SELECT COALESCE(SUM(messages),0) m, COALESCE(SUM(clicks),0) clicks, COALESCE(SUM(impressions),0) imp, COALESCE(SUM(spend),0) spend FROM insights WHERE creative_id=?');
  const pImg = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 1');
  const products = new Map();
  for (const c of rows) {
    const t = tIns.get(c.id, ...ra) || {};
    const o = tOrd.get(c.id, ...ra);
    // الموقوفة بتظهر لو «الشغالة + الموقوفة»، أو لو كانت صرفت في الفترة المختارة (عشان صرف امبارح/الأسبوع يبقى كامل)
    if (c.status === 'paused' && !all && !(range.key !== 'today' && t.spend > 0)) continue;
    if (!products.has(c.product_id)) {
      products.set(c.product_id, { id: c.product_id, name: c.pname, image: pImg.get(c.product_id)?.file || null, unit_cost: Number(c.unit_cost) || 0, campaigns: {} });
    }
    const P = products.get(c.product_id);
    const goal = c.ad_goal === 'website' ? 'website' : 'messages';
    const camp = P.campaigns[goal] ||= {
      goal, campaign_id: goal === 'website' ? c.meta_web_campaign_id : c.meta_campaign_id,
      account: meta.accInfo(String((goal === 'website' ? c.meta_web_campaign_acc : c.meta_campaign_acc) || '1')).id || account, kind: goal === 'website' ? c.meta_web_campaign_kind : 'engagement',
      live: 0, paused: 0, publishing: 0, budget: 0, per: { spend: 0, orders: 0, value: 0, msgs: 0 }, life: { spend: 0, orders: 0, msgs: 0, profit: 0, hasCost: P.unit_cost > 0 }, adsets: [],
    };
    const L = lifetime(c);
    const LM = lMsg.get(c.id);
    let file = null; try { file = JSON.parse(c.files || '[]')[0] || null; } catch {}
    const since = c.published_at || c.created_at;
    const a = {
      id: c.id, kind: c.kind, angle: c.angle, headline: c.headline, status: c.status, meta_status: c.meta_status, meta_review: c.meta_review,
      budget: Number(c.daily_budget) || 0, file, adset_id: c.meta_adset_id, account: camp.account, since,
      hours: since ? Math.max(0, Math.round((Date.now() - new Date(since.replace(' ', 'T') + 'Z')) / 3600000)) : null,
      per: { spend: Math.round(t.spend || 0), msgs: t.messages || 0, clicks: t.clicks || 0, imp: t.impressions || 0, orders: o.n, value: Math.round(o.v) },
      life: { spend: Math.round(L.spend), orders: L.orders, pieces: L.pieces, msgs: LM.m, clicks: LM.clicks, imp: LM.imp, fb_spend: LM.spend, profit: P.unit_cost ? Math.round(L.at(rate)) : null },
    };
    camp.adsets.push(a);
    camp[c.status === 'live' ? 'live' : c.status === 'paused' ? 'paused' : 'publishing']++;
    if (c.status === 'live') camp.budget += a.budget;
    for (const k of ['spend', 'orders', 'value', 'msgs']) camp.per[k] += a.per[k];
    camp.life.spend += a.life.spend; camp.life.orders += a.life.orders; camp.life.msgs += a.life.msgs; camp.life.profit += a.life.profit || 0;
  }
  const list = [...products.values()].map((p) => ({ ...p, campaigns: ['website', 'messages'].map((g) => p.campaigns[g]).filter(Boolean) }));
  const camps = list.flatMap((p) => p.campaigns);
  const sum = (f) => camps.reduce((n, c) => n + f(c), 0);
  return {
    today, range, rate: Math.round(rate * 100), account, all,
    totals: { products: list.length, campaigns: camps.length, live: sum((c) => c.live), paused: sum((c) => c.paused), budget: sum((c) => c.budget),
      spend: sum((c) => c.per.spend), orders: sum((c) => c.per.orders), value: sum((c) => c.per.value), msgs: sum((c) => c.per.msgs) },
    products: list,
  };
}));

// وقف حملة كاملة (منتج + هدف) أو كل إعلانات المنتج مرة واحدة — كل مجموعة إعلانية بتتوقف على فيسبوك وتتعلّم «متوقف» هنا
app.post('/api/live-ads/pause', wrap(async (req) => {
  const pid = Number(req.body.product_id);
  const goal = ['website', 'messages'].includes(req.body.goal) ? req.body.goal : null;
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
  if (!pid && !ids?.length) throw new Error('اختار منتج أو حملة');
  let list;
  if (ids?.length) list = db.prepare(`SELECT * FROM creatives WHERE status='live' AND id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  else list = db.prepare(`SELECT * FROM creatives WHERE product_id=? AND status='live'${goal ? (goal === 'website' ? " AND ad_goal='website'" : " AND ad_goal<>'website'") : ''}`).all(pid);
  const errors = [];
  for (const c of list) await setCreativeStatus(c, false).catch((e) => errors.push(`C${c.id}: ${e.message}`));
  const done = list.length - errors.length;
  const name = pid ? db.prepare('SELECT name FROM products WHERE id=?').get(pid)?.name : '';
  log('info', `وقف جماعي من «الإعلانات الحالية»: ${done} مجموعة إعلانية${name ? ` — «${name}»` : ''}${goal ? (goal === 'website' ? ' (حملة الموقع)' : ' (حملة الرسايل)') : ''}${errors.length ? ` · فشل ${errors.length}` : ''}`);
  return { paused: done, errors, message: errors.length ? `اتوقف ${done} وفشل ${errors.length}: ${errors.join(' · ')}` : `اتوقف ${done} مجموعة إعلانية ⏸` };
}));

// تحديث الأرقام والحالات من فيسبوك وShopify
app.post('/api/live-ads/sync', wrap(async () => {
  await syncInsights(0).catch((e) => log('warn', 'سحب الأرقام: ' + e.message));
  await require('./jobs/analyze').syncOrders(1).catch((e) => log('warn', 'سحب الطلبات: ' + e.message));
  await require('./jobs/adstatus').sync().catch((e) => log('warn', 'حالة الإعلانات: ' + e.message));
  return { message: 'الأرقام اتحدّثت ✅' };
}));

// ───── منتجات الموقع (إظهار/إخفاء من Shopify) ─────
app.get('/api/store-products', wrap(async () => {
  const list = await require('./clients/shopify').storeProducts();
  const mine = db.prepare(`SELECT p.shopify_product_id sid, p.name, (SELECT COUNT(*) FROM creatives c WHERE c.product_id=p.id AND c.status='live') live
    FROM products p WHERE p.shopify_product_id IS NOT NULL`).all();
  const by = new Map(mine.map((m) => [m.sid, m]));
  return { products: list.map((x) => ({ ...x, live_ads: by.get(x.id)?.live || 0, in_system: by.has(x.id) })) };
}));
app.post('/api/store-products/visibility', wrap(async (req) => {
  const { id, visible, title } = req.body || {};
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(String(id || ''))) throw new Error('منتج مش معروف');
  await require('./clients/shopify').setVisible(id, !!visible);
  log('info', `${visible ? '👁 اتظهر' : '🙈 اتخفى'} من الموقع: ${String(title || id).slice(0, 120)}`);
  return { message: visible ? 'المنتج بقى ظاهر في الموقع ✅' : 'المنتج اتخفى من الموقع ✅' };
}));

// ───── تقرير الساعة (السحب والربح) ─────
const snapRow = (r) => r && { id: r.id, kind: r.kind, date: r.date, sent: !!r.sent, created_at: r.created_at, data: JSON.parse(r.data) };
app.get('/api/hourly', wrap((req) => {
  const dates = db.prepare('SELECT date, COUNT(*) n FROM spend_snapshots GROUP BY date ORDER BY date DESC LIMIT 45').all();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : (dates[0]?.date || cairoDate(0));
  const list = db.prepare('SELECT id, kind, sent, created_at FROM spend_snapshots WHERE date=? ORDER BY id DESC').all(date);
  const id = Number(req.query.id) || list[0]?.id;
  const snap = id ? snapRow(db.prepare('SELECT * FROM spend_snapshots WHERE id=?').get(id)) : null;
  return { date, today: cairoDate(0), dates, list, snapshot: snap, every: Number(settings.get('spend_every_hours')) || 0, telegram: settings.get('notify_spend_hourly') !== '0' };
}));
app.post('/api/hourly/run', wrap(async () => {
  const id = await require('./jobs/spend').snapshotNow();
  return { id, message: 'التقرير اتحدّث ✅' };
}));

// ───── أنواع إشعارات تليجرام (للإعدادات) ─────
// كل نوع معاه شرح مفصل ومثال لشكل الرسالة (src/notifyExamples.js) — المواعيد بتتملى من الإعدادات الحالية
app.get('/api/notify', wrap(() => {
  const notify = require('./notify'), ex = require('./notifyExamples');
  const fill = (t) => String(t || '').replace(/\{(\w+)\}/g, (_, k) => settings.get(k) || '—');
  return notify.CATEGORIES.map(({ key, group, label, hint, channel, icon, short, short_en, label_en }) => {
    const e = ex[key] || {};
    return { key, group, label, hint, icon, short, short_en, label_en, channels: notify.channelsOf(key), defChannel: channel || 'main', route: notify.routeKey(key), name: notify.settingKey(key), about: (e.about || []).map(fill), when: fill(e.when), ifOff: fill(e.ifOff), messages: e.messages || [] };
  });
}));

app.get('/api/notify/channels', wrap(() => require('./notify').CHANNELS.map((c) => ({ ...c, name: require('./notify').chatKey(c.key) }))));

// 🧪 تجربة قناة: بيبعت للقناة رسالة تعريف + مثال من كل إشعار مربوط بيها (بنفس شكله الحقيقي، والأرقام تجريبية)
// بياخد الرقم والإشعارات من الفورم زي ما هي على الشاشة — فتقدر تجرب قبل ما تحفظ
app.post('/api/notify/channel-test', wrap(async (req) => {
  const notify = require('./notify'), ex = require('./notifyExamples');
  const ch = String(req.body.channel || '');
  const info = ch === 'main' ? { label: '🏠 التشانل الرئيسي' } : notify.CHANNELS.find((c) => c.key === ch);
  if (!info) throw new Error('قناة مش معروفة');
  const chat = String(req.body.chat_id || '').trim() || settings.get(ch === 'main' ? 'telegram_chat_id' : notify.chatKey(ch));
  if (!/^(-?\d{5,20}|@\w{4,})$/.test(chat)) throw new Error('حط رقم القناة الأول (بيبدأ بـ -100)');
  const cats = (Array.isArray(req.body.cats) ? req.body.cats : []).filter((k) => notify.KEYS.includes(k));
  const labels = cats.map((k) => notify.CATEGORIES.find((c) => c.key === k).label);
  const send = (text, kb) => telegram.call('sendMessage', { chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...(kb ? { reply_markup: kb } : {}) });
  await send(`🧪 تجربة — ${info.label}\n\n${cats.length ? `الإشعارات اللي هتيجي هنا (${cats.length}):\n${labels.map((l) => '• ' + l).join('\n')}\n\nتحت مثال من كل واحد — الأرقام تجريبية والأزرار مش شغالة.` : 'مفيش إشعارات مربوطة بالقناة دي لسه.'}`);
  let sent = 0;
  for (const k of cats) {
    const m = (ex[k]?.messages || [])[0];
    if (!m) continue;
    await new Promise((r) => setTimeout(r, 350));
    const head = `🧪 مثال: ${notify.CATEGORIES.find((c) => c.key === k).label}${m.photo ? `\n🖼 [هنا بتبقى ${m.photo}]` : ''}${m.file ? `\n📄 [ومعاها ملف ${m.file}]` : ''}\n────────\n`;
    const kb = m.buttons ? { inline_keyboard: m.buttons.map((row) => row.map((t) => ({ text: t, callback_data: 'demo' }))) } : null;
    await send(head + (m.text || ''), kb);
    sent++;
  }
  const c = await telegram.call('getChat', { chat_id: chat }).catch(() => ({}));
  return { ok: true, title: c.title || chat, sent };
}));

// ───── روبوت Stores Empire ─────
app.post('/api/empire/check', wrap(() => require('./jobs/empire').check()));
app.post('/api/empire/preview', wrap((req) => require('./jobs/empire').preview(req.body.name)));
app.post('/api/empire/push-branch', wrap((req) => require('./jobs/empire').pushToBranch(req.body.name, req.body.branch)));
app.post('/api/empire/push', wrap(async (req) => ({ ok: await require('./jobs/empire').pushOne(req.body.name) })));
// قراءة بس (GET) من Stores Empire — للفحص والمراجعة
app.post('/api/empire/get', wrap((req) => {
  const path = String(req.body.path || '');
  if (!/^\/api\/(invoices|clients|settings\/(districts|invoice-statuses|settings|types))\//.test(path)) throw new Error('مسار مش مسموح');
  return require('./clients/empire').req('GET', path);
}));
app.post('/api/shopify/raw-order', wrap((req) => require('./clients/shopify').rawOrder(req.body.name)));
app.get('/api/empire/branches', wrap(async () => {
  const se = require('./clients/empire');
  return se.list(await se.req('GET', '/api/branches/branches/')).map((b) => ({ id: b.id, name: b.name }));
}));
app.post('/api/empire/describe', wrap((req) => {
  const path = String(req.body.path || '');
  if (!/^\/api\/settings\/(settings|types)\/$/.test(path)) throw new Error('مسار مش مسموح');
  return require('./clients/empire').describe(path);
}));
app.post('/api/empire/audit', wrap((req) => require('./jobs/empire').audit({ dry: req.body.dry !== false })));
app.get('/api/empire/recent', wrap(() => require('./jobs/empire').recent()));

// ───── الإعدادات ─────
app.get('/api/settings', wrap(() => ({ ...settings.publicView(), public_url: process.env.PUBLIC_URL || '' })));
app.post('/api/settings', wrap(async (req) => {
  // روبوت Stores Empire اتشغل دلوقتي → يبدأ من الأوردرات الجديدة بس (مش القديمة)
  if (req.body.se_enabled === '1' && settings.get('se_enabled') !== '1') require('./jobs/util').setState('se_start_at', new Date().toISOString());
  if (req.body.se_username !== undefined || req.body.se_password) require('./clients/empire').reset();
  settings.setMany(req.body);
  // توكن فيسبوك جديد → نعيد محاولة نشر بوستات الإعلانات على الصفحة
  if (req.body.meta_token && !String(req.body.meta_token).startsWith('••')) {
    db.prepare("UPDATE creatives SET feed_tries=0 WHERE meta_post_id IS NULL AND status IN ('live','paused') AND meta_creative_id IS NOT NULL").run();
  }
  if (req.body.telegram_token && !String(req.body.telegram_token).startsWith('••') && process.env.PUBLIC_URL) {
    await registerWebhook().catch((e) => log('error', 'Telegram webhook: ' + e.message));
  }
  return { ok: true };
}));
app.post('/api/settings/test', wrap(async () => {
  const out = {};
  const run = async (k, fn) => { try { out[k] = { ok: true, info: await fn() }; } catch (e) { out[k] = { ok: false, info: e.message }; } };
  await run('meta', async () => {
    const { act, page } = meta.cfg();
    const a = await meta.graph('GET', act, { fields: 'name,currency,account_status' });
    const p = await meta.graph('GET', page, { fields: 'name' });
    return `الحساب: ${a.name} (${a.currency}) — البيدج: ${p.name}`;
  });
  // الحسابات الإضافية (المنتجات / الأثاث) — نفس التوكن لازم يبقى واخد صلاحية عليها
  for (const A of ['2', '3'].map(meta.accInfo).filter((x) => x.id)) await run('meta_' + A.acc, () => meta.withAcc(A.acc, async () => {
    const a = await meta.graph('GET', meta.cfg().act, { fields: 'name,currency,account_status' });
    return `الحساب: ${a.name} (${a.currency})${Number(a.account_status) === 1 ? '' : ` — ⚠️ مش شغال (الحالة ${a.account_status})`}`;
  }));
  await run('claude', async () => (await claude.ask({ messages: [{ role: 'user', content: 'رد بكلمة واحدة: تمام' }], maxTokens: 20 })).trim());
  await run('gemini', async () => {
    const key = settings.get('gemini_key');
    if (!key) throw new Error('مفتاح Gemini مش متسجل');
    const r = await fetch(`${process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'}/v1beta/models/${settings.get('gemini_model')}`, { headers: { 'x-goog-api-key': key } });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error?.message || r.status);
    return d.displayName || d.name;
  });
  for (const A of ['1', '2', '3'].map(meta.accInfo).filter((x) => x.pixel)) await run(A.acc === '1' ? 'pixel' : 'pixel_' + A.acc, async () => {
    const px = await meta.graph('GET', A.pixel, { fields: 'name,last_fired_time' });
    return `${px.name} — ${px.last_fired_time ? 'آخر حدث: ' + px.last_fired_time.slice(0, 16).replace('T', ' ') : '⚠️ لسه مستقبلش أي حدث من المتجر'}`;
  });
  await run('shopify', async () => {
    const sh = await shopify.shopInfo();
    return `الستور: ${sh.name} (${sh.currencyCode})`;
  });
  await run('telegram', async () => {
    const me = await telegram.call('getMe', {});
    await telegram.send('✅ لوحة الإعلانات اتوصلت هنا');
    return '@' + me.username;
  });
  // كل قناة متسجلة بتاخد رسالة تجربة باسمها — علشان تتأكد إن الرقم صح والبوت أدمن فيها
  const notify = require('./notify');
  for (const ch of notify.CHANNELS) {
    const id = settings.get(notify.chatKey(ch.key));
    if (!id) continue;
    await run('tg_' + ch.key, async () => {
      await telegram.call('sendMessage', { chat_id: id, text: `✅ قناة ${ch.label} اتوصلت — الرسايل دي هتيجي هنا:\n${ch.hint}` });
      const info = await telegram.call('getChat', { chat_id: id }).catch(() => ({}));
      return info.title || id;
    });
  }
  return out;
}));

async function registerWebhook() {
  await telegram.call('setWebhook', {
    url: `${process.env.PUBLIC_URL.replace(/\/$/, '')}/telegram/webhook`,
    secret_token: WEBHOOK_SECRET,
    allowed_updates: ['message', 'channel_post', 'callback_query'],
  });
  log('info', 'Telegram webhook اتسجل');
}

// ───── تليجرام: أزرار الموافقة + أوامر ─────
app.post('/telegram/webhook', (req, res) => {
  if (req.get('X-Telegram-Bot-Api-Secret-Token') !== WEBHOOK_SECRET) return res.sendStatus(403);
  res.sendStatus(200);
  // ردود الأوامر والأزرار بتوصل دايمًا حتى لو نوع الإشعار مقفول من الإعدادات
  // أمر اتكتب في التشانل الرئيسي ← الرد يرجع هناك (حتى لو نوع الرسالة ليه قناة تانية)
  const from = (req.body.message || req.body.channel_post)?.chat?.id;
  const replyTo = from != null && String(from) === String(settings.get('telegram_chat_id')) ? String(from) : null;
  require('./notify').forced(() => handleTelegram(req.body), { replyTo }).catch((e) => log('error', 'Telegram: ' + e.message));
});

async function handleTelegram(u) {
  const allowed = String(settings.get('telegram_chat_id'));
  if (u.callback_query) {
    const q = u.callback_query;
    // اختيار فرع الجروب (/branch) — من أي جروب، بشرط اللي داس يكون في جروب الإدارة
    if (String(q.data).startsWith('bg:')) {
      const mem = await telegram.call('getChatMember', { chat_id: allowed, user_id: q.from.id }).catch(() => null);
      if (!mem || ['left', 'kicked'].includes(mem.status)) { await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: 'للأدمن بس', show_alert: true }).catch(() => {}); return; }
      const bg = require('./jobs/branchGroups');
      const v = String(q.data).slice(3);
      if (v === 'all') bg.addAllChat(q.message.chat.id); else bg.addBranchChat(v, q.message.chat.id);
      const nm = v === 'all' ? 'كل الأوردرات (مجمّع)' : `فرع ${(await bg.branchNames())[v] || v}`;
      await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: '✅' }).catch(() => {});
      await telegram.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text: `✅ الجروب ده بقى جروب ${nm}.\nأي أوردر جديد هيتبعت هنا أول ما يتسجل في Stores Empire.\n\nلوقف الإرسال هنا: /stopgroup` }).catch(() => {});
      await telegram.send(`👥 جروب «${q.message.chat.title || q.message.chat.id}» اتسجل جروب ${nm}`);
      return;
    }
    // جروب مكتب شحن (/office) — نفس شرط الفروع
    if (String(q.data).startsWith('of:')) {
      const mem = await telegram.call('getChatMember', { chat_id: allowed, user_id: q.from.id }).catch(() => null);
      if (!mem || ['left', 'kicked'].includes(mem.status)) { await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: 'للأدمن بس', show_alert: true }).catch(() => {}); return; }
      const o = require('./op/ship').linkChat(Number(String(q.data).slice(3)), q.message.chat.id);
      await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: o ? '✅' : 'المكتب مش موجود' }).catch(() => {});
      if (!o) return;
      await telegram.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text: `✅ الجروب ده بقى جروب مكتب «${o.name}».\nشيت الأوردرات هيتبعت هنا مع كل تسليمة.\n\nلوقف الإرسال: /stopgroup` });
      await telegram.send(`🚚 جروب «${q.message.chat.title || q.message.chat.id}» اتسجل جروب مكتب الشحن ${o.name}`);
      return;
    }
    if (q.data === 'demo') { await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: 'ده مثال بس 🧪' }).catch(() => {}); return; }
    // أزرار الموافقة بتشتغل من التشانل الرئيسي أو أي قناة من قنوات الأنواع (الإعلانات، الأوردرات…)
    if (!require('./notify').allChats().includes(String(q.message?.chat?.id))) return;
    const [kind, id, ans] = String(q.data).split(':');
    if (!['dec', 'shp', 'os', 'rv', 'rva'].includes(kind)) return;
    // في التشانل أي مشترك يقدر يدوس الزرار — فبنقبل الموافقة من أدمن التشانل بس
    const member = await telegram.call('getChatMember', { chat_id: q.message.chat.id, user_id: q.from.id }).catch(() => null);
    if (!member || !['creator', 'administrator'].includes(member.status)) {
      await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: 'الموافقة للأدمن بس', show_alert: true }).catch(() => {});
      return;
    }
    if (kind === 'os') { // شيت الأوردرات: اختيار الوقت بالزراير
      await telegram.call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
      await require('./jobs/ordersPicker').handle(q);
      return;
    }
    if (kind === 'rv' || kind === 'rva') { // موافقة الصور: صورة واحدة أو الباقي كله
      const review = require('./jobs/review');
      const yes = ans === 'yes';
      let pid = Number(id);
      if (kind === 'rv') pid = db.prepare('SELECT product_id FROM creatives WHERE id=?').get(Number(id))?.product_id;
      const r = !pid ? null : kind === 'rv' ? await review.decide(pid, { [Number(id)]: yes }) : await review.decideRest(pid, yes);
      const done = r && (r.ok || r.no);
      await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: !done ? 'اتحسمت قبل كده' : r.started ? 'اتحسمت كلها — بكمّل النشر' : `${yes ? 'تمام ✅' : 'اتمسحت 🗑'} — فاضل ${r.left}` }).catch(() => {});
      await telegram.call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id,
        reply_markup: { inline_keyboard: [[{ text: !done ? '— اتحسمت —' : kind === 'rva' ? (yes ? '✅ اتوافق على الباقي' : '🗑 الباقي اترفض') : yes ? '✅ اتوافق عليها' : '🗑 اترفضت', callback_data: 'noop' }]] } }).catch(() => {});
      return;
    }
    await telegram.call('answerCallbackQuery', { callback_query_id: q.id, text: ans === 'yes' ? 'جاري التنفيذ...' : 'اتلغى' });
    await telegram.call('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    const who = q.from?.first_name || '';
    // نتيجة الزرار بترجع في نفس القناة اللي اتداس فيها (مش التشانل الرئيسي)
    const here = (t) => require('./notify').forced(() => telegram.send(t), { replyTo: String(q.message.chat.id) });
    if (kind === 'shp') {
      const msg = ans === 'yes' ? await shopifyProduct.approve(Number(id)).catch((e) => '❌ ' + e.message) : await shopifyProduct.reject(Number(id)).catch((e) => '❌ ' + e.message);
      await here(`${ans === 'yes' ? '👌' : '🚫'} ${who}: ${msg}`);
      return;
    }
    if (ans === 'yes') {
      const result = await executeDecision(Number(id));
      await here(`👌 ${who} وافق على القرار #${id}\n${result}`);
    } else {
      rejectDecision(Number(id));
      await here(`🚫 ${who} رفض القرار #${id} — مفيش حاجة اتغيرت`);
    }
    return;
  }
  // رسايل الجروب بتيجي message، وبوستات التشانل بتيجي channel_post (والتشانل مفيهاش غير الأدمن بيكتبوا)
  const m = u.message || u.channel_post;
  if (!m) return;
  // جروب المتابعة: الشيت اليومي (Excel) ← مواقف الأوردرات
  const fchat = String(settings.get('followup_chat_id') || '');
  const sheetFile = m.document || (m.photo && m.photo[m.photo.length - 1]);
  if (sheetFile && fchat && String(m.chat.id) === fchat) {
    await telegram.call('sendMessage', { chat_id: m.chat.id, text: '⏳ بقرا الشيت...' }).catch(() => {});
    await require('./jobs/followup').fromTelegram(sheetFile, m.chat.id).catch((e) => telegram.call('sendMessage', { chat_id: m.chat.id, text: '❌ مقدرتش أقرا الشيت: ' + e.message }));
    return;
  }
  if (!m.text) return;
  // كلمات من غير «/» كمان: top up / شحن / رصيد / امبارح …
  const ALIAS = { 'top up': '/topup', topup: '/topup', 'شحن': '/topup', 'اشحن': '/topup', 'رصيد': '/balance', 'الرصيد': '/balance', 'امبارح': '/yesterday', 'تقرير امبارح': '/yesterday', 'الخسرانين': '/check', 'شيت': '/sheet', 'الشيت': '/sheet', 'شيت الاوردرات': '/sheet', 'شيت الأوردرات': '/sheet', 'شيت اوردرات': '/sheet', 'sheet': '/sheet' };
  const plain = m.text.trim().toLowerCase().replace(/\s+/g, ' ');
  const first = m.text.trim().split(/[\s@]/)[0].toLowerCase();
  const WORDS = { 'اوردرات': '/orders', 'أوردرات': '/orders', 'الاوردرات': '/orders', 'الأوردرات': '/orders', 'طلبات': '/orders', 'الطلبات': '/orders' };
  const cmd = ALIAS[plain] || WORDS[first] || first;
  const args = m.text.trim().split(/\s+/).slice(1).join(' ').replace(/^@\S+\s*/, '');
  // /id بيشتغل في أي جروب أو تشانل عشان تعرف رقمه قبل ما تربطه — مبيكشفش أي بيانات
  if (cmd === '/id') {
    await telegram.call('sendMessage', { chat_id: m.chat.id, text: `رقم ${m.chat.type === 'channel' ? 'التشانل' : 'الجروب'} ده (Chat ID):\n${m.chat.id}\n\nانسخه وحطه في الإعدادات: «تليجرام ← Chat ID» للتشانل الرئيسي، أو في خانة القناة بتاعته في «📢 قنوات تليجرام»، ودوس حفظ.` });
    return;
  }
  // جروبات الفروع: /branch (يختار الفرع بأزرار) · /allorders (مجمّع) · /stopgroup
  if (['/branch', '/allorders', '/stopgroup', '/office', 'فرع', 'مجمع'].includes(cmd)) {
    if (String(m.chat.id) === allowed) { await telegram.send('ابعت الأمر ده في جروب الفرع نفسه (مش هنا)'); return; }
    const mem = m.from ? await telegram.call('getChatMember', { chat_id: allowed, user_id: m.from.id }).catch(() => null) : null;
    if (!mem || ['left', 'kicked'].includes(mem.status)) { await telegram.call('sendMessage', { chat_id: m.chat.id, text: 'الأمر ده لأدمن البراند بس' }); return; }
    const bg = require('./jobs/branchGroups');
    if (cmd === '/office') {
      const list = require('./op/ship').offices().filter((o) => o.active);
      await telegram.call('sendMessage', { chat_id: m.chat.id, text: list.length ? 'الجروب ده لأنهي مكتب شحن؟' : 'مفيش مكاتب شحن لسه — ضيفها من الأوبريشن ← تسليم لمكتب الشحن ← المكاتب', ...(list.length ? { reply_markup: { inline_keyboard: list.map((o) => [{ text: o.name, callback_data: 'of:' + o.id }]) } } : {}) });
      return;
    }
    if (cmd === '/stopgroup') { require('./op/ship').unlinkChat(m.chat.id); bg.removeChat(m.chat.id); await telegram.call('sendMessage', { chat_id: m.chat.id, text: '⏹ الأوردرات مش هتتبعت هنا تاني' }); return; }
    if (cmd === '/allorders' || cmd === 'مجمع') {
      bg.addAllChat(m.chat.id);
      await telegram.call('sendMessage', { chat_id: m.chat.id, text: '✅ الجروب ده بقى جروب مجمّع — كل الأوردرات من كل الفروع هتتبعت هنا.\n\nلوقف الإرسال: /stopgroup' });
      await telegram.send(`👥 جروب «${m.chat.title || m.chat.id}» اتسجل جروب مجمّع (كل الأوردرات)`);
      return;
    }
    const names = await bg.branchNames();
    const rows = Object.entries(names).map(([id, n]) => [{ text: n, callback_data: 'bg:' + id }]);
    rows.push([{ text: '📦 كل الفروع (مجمّع)', callback_data: 'bg:all' }]);
    await telegram.call('sendMessage', { chat_id: m.chat.id, text: 'الجروب ده لأنهي فرع؟', reply_markup: { inline_keyboard: rows } });
    return;
  }
  // /followup من جروب جديد: يبقى جروب المتابعة — بشرط اللي كتبه يكون عضو في جروب الإدارة
  if (cmd === '/followup' || plain === 'متابعة' || plain === 'جروب المتابعة') {
    if (String(m.chat.id) === allowed) { await telegram.send('ابعت /followup في جروب المتابعة نفسه (مش هنا)'); return; }
    const mem = m.from ? await telegram.call('getChatMember', { chat_id: allowed, user_id: m.from.id }).catch(() => null) : null;
    if (!mem || ['left', 'kicked'].includes(mem.status)) { await telegram.call('sendMessage', { chat_id: m.chat.id, text: 'الأمر ده لأدمن البراند بس' }); return; }
    settings.setMany({ followup_chat_id: String(m.chat.id) });
    await telegram.call('sendMessage', { chat_id: m.chat.id, text: '✅ الجروب ده بقى جروب المتابعة.\nابعتوا الشيت اليومي هنا (ملف Excel) وأنا هلاقي أوردراتنا وأحط موقف كل واحد في اللوحة، وأرد بملخص.\n\nمهم: خلّوا البوت «أدمن» في الجروب علشان يشوف الملفات.' });
    await telegram.send(`👥 جروب «${m.chat.title || m.chat.id}» اتسجل جروب المتابعة`);
    return;
  }
  if (String(m.chat.id) !== allowed) return;
  if (cmd === '/report') { await telegram.send('⏳ بجهز التقرير...'); await dailyReport(); }
  else if (cmd === '/decide') { await telegram.send('⏳ بحلل وبجهز القرار...'); await decide(); }
  else if (cmd === '/balance') {
    const b = await require('./jobs/balance').check();
    await telegram.send(b ? require('./jobs/balance').line(b) : '❌ مقدرتش أقرا الرصيد — شوف السجل', require('./jobs/balance').topupButton());
  }
  else if (cmd === '/topup' || cmd === '/charge') await require('./jobs/balance').sendTopup();
  else if (cmd === '/spend' || cmd === '/yesterday' || cmd === '/profit') {
    // /spend = النهارده لحد دلوقتي · /yesterday (أو /spend 1) = امبارح كامل · /spend 3 = من ٣ أيام
    const back = cmd === '/yesterday' ? 1 : Math.min(30, Math.max(0, Number(m.text.split(/\s+/)[1]) || 0));
    await telegram.send(back ? '⏳ بجهز تقرير اليوم ده...' : '⏳ بسحب الأرقام...');
    await require('./jobs/analyze').syncInsights(back + 1).catch(() => {});
    await require('./jobs/analyze').syncOrders(back + 2).catch(() => {});
    if (back) await require('./jobs/spend').sendDay(back); else await require('./jobs/spend').sendSoFar({ kind: 'manual' });
  }
  else if (cmd === '/losers' || cmd === '/check') {
    // /losers = راجع ووقّف الخسرانين دلوقتي · /check = وريني مين هيتوقف من غير ما توقف
    await telegram.send('⏳ بحسب ربح كل كريتف...');
    await require('./jobs/losers').run({ dry: cmd === '/check' });
  }
  else if (cmd === '/sheet') await require('./jobs/ordersPicker').start();
  else if (cmd === '/orders' && args) {
    // /orders <بداية> <نهاية> — أوردرات فترة بالظبط في ملف إكسيل
    const tr = require('./jobs/timerange');
    const r = tr.parse(args);
    if (r.error) {
      await telegram.send(`❌ ${r.error}\n\nأمثلة:\n/orders 10 14 ← النهارده من 10 الصبح لـ 2 الضهر\n/orders امبارح 8 النهارده 8\n/orders 2/12 10:00 3/12 9:00\n/orders 1/12 2/12 ← يومين كاملين\n/orders 10م 2ص ← من 10 بالليل لـ 2 الصبح\nوممكن تكتب «اوردرات» بدل /orders`);
      return;
    }
    await telegram.send(`⏳ بسحب الأوردرات من Shopify (${tr.show(r.since)} ← ${tr.show(r.until)})...`);
    const days = Math.min(60, Math.ceil((Date.now() - r.since.getTime()) / 86400000) + 1);
    await require('./jobs/analyze').syncOrders(days).catch((e) => log('warn', 'سحب الطلبات: ' + e.message));
    await require('./jobs/excel').sendNewOrders(r.since.toISOString(), r.until.toISOString(), { title: '🛒 أوردرات الفترة', mark: false, full: true });
  }
  else if (cmd === '/excel' || cmd === '/orders') {
    // /excel 30 = آخر ٣٠ يوم · /orders = أوردرات النهارده
    const days = cmd === '/orders' ? 0 : Math.min(90, Math.max(1, Number(m.text.split(/\s+/)[1]) || 7));
    await telegram.send('⏳ بجهز ملف الإكسيل...');
    await syncInsights(Math.max(days, 1)).catch((e) => log('warn', e.message));
    await require('./jobs/excel').sendReport({ days: Math.max(days, 7), ordersFrom: cairoDate(-days), ordersTo: cairoDate(0) });
  }
  else if (cmd === '/status') {
    const live = db.prepare("SELECT COUNT(*) n FROM creatives WHERE status='live'").get().n;
    const prods = db.prepare('SELECT name, mode FROM products WHERE deleted_at IS NULL').all().map((p) => `• ${p.name}: ${{ active: '🟢 نشط', analyze_only: '🟡 تحليل بس', off: '🔴 مقفول' }[p.mode]}`);
    await telegram.send(`📌 الحالة\nإعلانات شغالة: ${live}\nإجمالي الميزانية اليومية: ${Math.round(committedBudget())} ج\n\n${prods.join('\n')}`);
  }
}

app.use((req, res) => (req.method === 'GET' && !req.path.startsWith('/api') ? res.sendFile(path.join(__dirname, '..', 'public', 'index.html')) : res.sendStatus(404)));

app.listen(PORT, '127.0.0.1', () => {
  let version = '';
  try { version = fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim(); } catch { /* أول تشغيل */ }
  log('info', `اللوحة شغالة على ${PORT}${version ? ` — النسخة: ${version}` : ''}`);
  if (process.env.NO_SCHEDULER !== '1') require('./scheduler').start();
  // Shopify يبعتلنا الأوردرات لحظة ما تتعمل (webhook) — بنسجله مرة مع كل تشغيل لو مش متسجل
  if (process.env.PUBLIC_URL && require('./jobs/analyze').shopifyReady()) {
    const uri = `${process.env.PUBLIC_URL.replace(/\/$/, '')}/shopify/webhook`;
    shopify.ensureWebhooks(uri)
      .then((made) => { require('./jobs/util').setState('ops_webhooks', `✅ ${uri}`); if (made.length) log('info', `Shopify webhooks اتسجلت: ${made.join(', ')}`); })
      .catch((e) => { require('./jobs/util').setState('ops_webhooks', `❌ ${e.message}`); log('warn', 'Shopify webhooks: ' + e.message + ' — الأوردرات هتتسحب كل دقيقتين بدلها'); });
  }
  // لو النت لسه مقامش بعد الـ restart نحاول تاني بعد دقيقة (الـ webhook القديم بيفضل شغال لأن السر ثابت)
  if (settings.get('telegram_token') && process.env.PUBLIC_URL) registerWebhook().catch(() => setTimeout(() => registerWebhook().catch((e) => log('error', 'Telegram webhook: ' + e.message)), 60000));
});
