// Meta Marketing API — كل التعامل مع فيسبوك هنا
const settings = require('../settings');

const { AsyncLocalStorage } = require('async_hooks');

const BASE = process.env.META_BASE_URL || 'https://graph.facebook.com';

// ───── 3 حسابات إعلانية على نفس البيزنس ─────
// «1» = الحساب القديم + البيكسل القديم (الملابس) · «2» = الحساب الجديد + البيكسل الجديد (المنتجات غير الملابس) · «3» = الأثاث ببيكسل لوحده
// كل منتج ليه حساب (products.meta_acc): '1' / '2' / '3' (يدوي بس) / '' = تلقائي (فيه مقاسات أو بيسأل عن الوزن ← ملابس، غير كده ← منتجات)
const ACC_KEYS = { 1: ['meta_ad_account', 'meta_pixel_id'], 2: ['meta_ad_account_2', 'meta_pixel_id_2'], 3: ['meta_ad_account_3', 'meta_pixel_id_3'] };
const ACC_NAMES = { 1: '👕 الملابس', 2: '📦 المنتجات', 3: '🛋 الأثاث' };
// نوع المنتج على Shopify — كل بيكسل إضافي بيتتبع النوع بتاعه بس (docs/SHOPIFY_PIXEL_*.md)
const SHOP_TYPES = { 1: 'ملابس', 2: 'منتجات', 3: 'أثاث' };
const ctx = new AsyncLocalStorage();
// «0» أو «-» = مقفول (لأن الخانة الفاضية في الإعدادات بترجع للقيمة الافتراضية)
const cleanId = (v) => { const t = String(v || '').trim().replace(/^act_/, ''); return t === '0' || t === '-' ? '' : t; };
function accInfo(acc) {
  const k = ACC_KEYS[acc] || ACC_KEYS[1];
  return { acc: ACC_KEYS[acc] ? String(acc) : '1', id: cleanId(settings.get(k[0])), pixel: cleanId(settings.get(k[1])), name: ACC_NAMES[acc] || ACC_NAMES[1] };
}
// الحسابات المتسجلة (اللي ليها رقم)
function accounts() { return Object.keys(ACC_KEYS).map(accInfo).filter((a) => a.id); }
const isClothes = (p) => String(p?.sizes || '').split(/[-–,،/|\n]+/).some((x) => x.trim()) || String(p?.ask_weight) === '1';
// حساب المنتج: الاختيار اليدوي، أو تلقائي. لو الحساب التاني مش متسجل بيرجع للأول
// الأثاث مبيرجعش لحساب تاني: لو رقمه مش متسجل النشر بيقف برسالة، علشان ميصرفش من حساب غلط
function accOf(product) {
  const want = ACC_KEYS[String(product?.meta_acc || '')] ? String(product.meta_acc) : (isClothes(product) ? '1' : '2');
  return want === '2' && !accInfo('2').id ? '1' : want;
}
const curAcc = () => ctx.getStore() || '1';
// شغّل fn على حساب معيّن — كل طلبات فيسبوك جواها بتروح للحساب ده
const withAcc = (acc, fn) => ctx.run(accInfo(acc).acc, fn);
const forProduct = (product, fn) => withAcc(accOf(product), fn);
// بيكسل الحساب الحالي (أو حساب المنتج)
const pixelId = (product) => accInfo(product ? accOf(product) : curAcc()).pixel;

function cfg() {
  const token = settings.get('meta_token');
  const { id: account, acc } = accInfo(curAcc());
  const page = settings.get('meta_page_id');
  if (!token || !account || !page) throw new Error(`بيانات فيسبوك ناقصة (التوكن / الحساب الإعلاني${acc === '1' ? '' : ' ' + ACC_NAMES[acc]} / البيدج)`);
  return { token, act: `act_${account}`, acc, page, v: settings.get('meta_graph_version') };
}

// نفس الطلب على كل الحسابات المتسجلة ونجمع النتايج
// لو الحساب التاني وقع (مثلاً التوكن لسه مش واخد صلاحية عليه) الحساب الأول بيكمّل عادي، والخطأ بيتسجل مرة كل ساعة
const accWarned = {};
async function eachAcc(fn) {
  const out = [];
  for (const a of accounts()) {
    try { out.push(...(await withAcc(a.acc, fn))); }
    catch (e) {
      if (a.acc === '1') throw e;
      if (!accWarned[a.acc] || Date.now() - accWarned[a.acc] > 3600000) {
        accWarned[a.acc] = Date.now();
        try { require('../db').log('warn', `الحساب الإعلاني ${a.name} (${a.id}): ${e.message}`); } catch {}
      }
    }
  }
  return out;
}

async function graph(method, path, params = {}, tokenOverride) {
  const { token, v } = cfg();
  const url = new URL(`${BASE}/${v}/${path}`);
  const body = new URLSearchParams();
  const all = { ...params, access_token: tokenOverride || token };
  for (const [k, val] of Object.entries(all)) {
    if (val === undefined || val === null) continue;
    const s = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (method === 'GET') url.searchParams.set(k, s);
    else body.set(k, s);
  }
  const res = await fetch(url, method === 'GET' ? {} : { method, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    require('../alerts').check('meta', res.status, `${e.message || ''} ${e.error_user_msg || ''} ${e.error_user_title || ''}`);
    throw new Error(`Meta: ${e.error_user_msg || e.message || res.status}${e.error_user_title ? ' — ' + e.error_user_title : ''}`);
  }
  return data;
}

// الميزانية بالقروش (Meta بتستخدم أصغر وحدة للعملة)
const toMinor = (egp) => Math.round(Number(egp) * 100);
const fromMinor = (minor) => Number(minor) / 100;

async function uploadImage(buffer) {
  const { act } = cfg();
  const data = await graph('POST', `${act}/adimages`, { bytes: buffer.toString('base64') });
  const first = Object.values(data.images)[0];
  return first.hash;
}

// فيديو slideshow من صور (Meta بتعمله على سيرفراتها)
// لينك ملف الفيديو الجاهز على فيسبوك (عشان نبعته على تليجرام) — null لو مش متاح
async function videoSource(id) {
  try { return (await graph('GET', id, { fields: 'source' })).source || null; } catch { return null; }
}

// onCreated(id) بيتنده أول ما الفيديو يتعمل، عشان لو التجهيز اتأخر نستخدم نفس الفيديو بعدين بدل ما نعمل واحد جديد
async function createSlideshow(imageUrls, { onCreated, existingId } = {}) {
  const { act } = cfg();
  // فيسبوك مبيعملش slideshow بأقل من ٣ صور («Too Few Images»): لو الصور أقل (مثلاً ٣ كريتف في اليوم = صورتين + الفيديو) بنكررهم لحد ٣
  const urls = imageUrls.filter(Boolean);
  if (!urls.length) throw new Error('مفيش صور للفيديو');
  while (urls.length < 3) urls.push(urls[urls.length % imageUrls.filter(Boolean).length]);
  let id = existingId;
  if (!id) {
    const data = await graph('POST', `${act}/advideos`, {
      slideshow_spec: { images_urls: urls, duration_ms: 1800, transition_ms: 250 },
    });
    id = data.id;
    if (onCreated) onCreated(id);
  }
  return waitVideo(id);
}

// بيستنى فيسبوك يجهّز الفيديو (لحد 6 دقايق)
async function waitVideo(id) {
  for (let i = 0; i < 60; i++) {
    const st = await graph('GET', id, { fields: 'status' });
    const s = st.status?.video_status;
    if (s === 'ready') return id;
    if (s === 'error') {
      const why = st.status?.processing_phase?.errors?.[0]?.message || st.status?.uploading_phase?.errors?.[0]?.message || '';
      throw new Error('Meta: فشل تجهيز الفيديو' + (why ? ' — ' + why : ''));
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
  throw new Error('Meta: الفيديو اتأخر في التجهيز — هحاول أنشره تاني لوحدي بعد ربع ساعة');
}

// فيديو صاحب المشروع (اترفع على اللوحة): فيسبوك بيسحبه من اللينك العام بتاعه
async function uploadVideoUrl(fileUrl, { name, onCreated, existingId } = {}) {
  const { act } = cfg();
  let id = existingId;
  if (!id) {
    const data = await graph('POST', `${act}/advideos`, { file_url: fileUrl, name: name || undefined });
    id = data.id;
    if (onCreated) onCreated(id);
  }
  return waitVideo(id);
}

// صورة الغلاف اللي فيسبوك اختارها للفيديو (null لو لسه مفيش)
async function videoThumb(id) {
  try {
    const d = await graph('GET', `${id}/thumbnails`, { fields: 'uri,is_preferred' });
    const list = d.data || [];
    return (list.find((t) => t.is_preferred) || list[0])?.uri || null;
  } catch { return null; }
}

// حملة لكل منتج لكل هدف: رسايل (ENGAGEMENT) أو موقع Shopify (SALES بالبيكسل / TRAFFIC من غيره)
function webKind() { return pixelId() ? 'sales' : 'traffic'; }

async function createCampaign(name, objective) {
  const { act } = cfg();
  const data = await graph('POST', `${act}/campaigns`, {
    name, objective, status: 'ACTIVE', special_ad_categories: [], is_adset_budget_sharing_enabled: false,
  });
  return data.id;
}

// الحملة لازم تبقى على نفس الحساب: لو المنتج اتنقل لحساب تاني بتتعمل حملة جديدة هناك (القديمة بتفضل زي ما هي)
async function ensureCampaign(product, goal = 'messages') {
  const acc = curAcc();
  if (goal === 'website') {
    const kind = webKind();
    if (product.meta_web_campaign_id && product.meta_web_campaign_kind === kind && String(product.meta_web_campaign_acc || '1') === acc) return { id: product.meta_web_campaign_id, kind, acc };
    const id = await createCampaign(`[Claude] ${product.name} · Shopify`, kind === 'sales' ? 'OUTCOME_SALES' : 'OUTCOME_TRAFFIC');
    return { id, kind, acc };
  }
  if (product.meta_campaign_id && String(product.meta_campaign_acc || '1') === acc) return { id: product.meta_campaign_id, acc };
  return { id: await createCampaign(`[Claude] ${product.name}`, 'OUTCOME_ENGAGEMENT'), acc };
}

// الاستهداف:
// - دقيق (الافتراضي): مصر + السن والنوع بالظبط + الاهتمامات (أي واحد منهم يكفي)، و Advantage+ مقفول عشان فيسبوك ميوسّعش.
// - Advantage+: فيسبوك بيوسّع؛ السن الأدنى لازم ≤ 25 والأقصى 65، والسن اللي إنت محدده بيبقى اقتراح (age_range).
// المكان: مصر كلها، أو المحافظات اللي اتختارت (لو اتلاقى لها keys في فيسبوك)
function geoFor(product) {
  const keys = parseInterests(product.geo_keys).filter((k) => k.key);
  const wanted = require('../geo').list(product.geo_regions);
  if (wanted.length && keys.length) return { regions: keys.map((k) => ({ key: String(k.key) })) };
  return { countries: ['EG'] };
}

// بيدوّر على محافظة مصرية في قاعدة أماكن فيسبوك
async function searchRegion(q) {
  const d = await graph('GET', 'search', { type: 'adgeolocation', q, location_types: ['region'], country_code: 'EG', limit: 5 });
  return (d.data || []).filter((x) => x.type === 'region' && (!x.country_code || x.country_code === 'EG'));
}

function advantageOn(product) {
  const v = product && product.advantage_audience;
  return (v === null || v === undefined || v === '' ? settings.get('advantage_audience') : String(v)) === '1';
}

function targetingFor(product) {
  const ageMin = Number(product.age_min) || 18;
  const ageMax = Number(product.age_max) || 45;
  const interests = parseInterests(product.interests);
  const t = { geo_locations: geoFor(product) };
  if (advantageOn(product)) {
    t.age_min = Math.min(ageMin, 25);
    t.age_max = 65;
    t.age_range = [ageMin, ageMax];
    t.targeting_automation = { advantage_audience: 1 };
    return t;
  }
  t.age_min = ageMin;
  t.age_max = ageMax;
  if (product.genders === 'male') t.genders = [1];
  if (product.genders === 'female') t.genders = [2];
  if (interests.length) t.flexible_spec = [{ interests: interests.map((i) => ({ id: i.id, name: i.name })) }];
  t.targeting_automation = { advantage_audience: 0 };
  return t;
}

function parseInterests(v) {
  try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a : []; } catch { return []; }
}

// بيدوّر على اهتمام في قاعدة فيسبوك ويرجّع الـ ID الحقيقي بتاعه
async function searchInterest(q) {
  const d = await graph('GET', 'search', { type: 'adinterest', q, limit: 5, locale: 'en_US' });
  return (d.data || []).map((x) => ({
    id: String(x.id), name: x.name,
    size: Number(x.audience_size_upper_bound || x.audience_size || 0),
    path: Array.isArray(x.path) ? x.path.join(' > ') : '',
  }));
}

// حجم الجمهور المتوقع للاستهداف ده (عشان نتأكد إنه مش ضيق أوي)
async function audienceEstimate(targeting) {
  const { act } = cfg();
  const d = await graph('GET', `${act}/delivery_estimate`, { targeting_spec: targeting, optimization_goal: 'REACH' });
  const e = (d.data || [])[0] || {};
  return { lower: Number(e.estimate_mau_lower_bound || 0), upper: Number(e.estimate_mau_upper_bound || 0) };
}

function ctaFor(link) {
  if (link) return { type: 'SHOP_NOW', value: { link } };
  const dest = settings.get('destination');
  if (dest === 'WHATSAPP') return { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } };
  return { type: 'MESSAGE_PAGE', value: { app_destination: 'MESSENGER' } };
}

// ───── المواضع الثابتة لكل إعلان جديد (اختيار صاحب المشروع — 24 ديسمبر 2026) ─────
// موبايل بس (أي نوع، ومش شرط Wi-Fi) · فيسبوك وInstagram بس. من غير Marketplace / العمود الجانبي / الإشعارات / Threads / واتساب / Audience Network.
// مبنبعتش placement_soft_opt_out (يعني مفيش صرف 5% على المستبعد)، ومبنحددش عملاء جدد (يعني تحويلات من كل الجماهير).
// explore القديم اتلغى من v26 — المتاح «explore_home» بس.
const PLACEMENTS = {
  device_platforms: ['mobile'],
  publisher_platforms: ['facebook', 'instagram'],
  facebook_positions: ['feed', 'profile_feed', 'story', 'facebook_reels', 'facebook_reels_overlay', 'instream_video', 'search'],
  instagram_positions: ['stream', 'profile_feed', 'explore_home', 'story', 'reels', 'ig_search'],
};
// لو فيسبوك رفض موضع: 1 = من غير اللي عليهم قيود (in-stream واستكشاف Instagram)، 2 = الأساسي بس. دايمًا موبايل + فيسبوك وInstagram
const DROP = [[], ['instream_video', 'explore_home'], ['instream_video', 'explore_home', 'facebook_reels_overlay', 'profile_feed', 'search', 'ig_search']];
const placements = (level = 0) => Object.fromEntries(Object.entries(PLACEMENTS).map(([k, v]) => [k, v.filter((x) => !DROP[level].includes(x))]));
const withPlacements = (t, level = 0) => ({ ...t, ...placements(level) });
const isPlacementError = (msg) => /placement|_positions|\bposition|instream|in-stream|explore|موضع|مواضع/i.test(String(msg || ''));
const PLACEMENT_KEYS = /^(device_platforms|publisher_platforms|\w+_positions|user_os|user_device|excluded_user_device|wireless_carrier)$/;

// بيجرب المواضع كلها، ولو فيسبوك رفض موضع بيقلل واحدة واحدة بدل ما الإعلان يفشل
async function postAdSet(act, params) {
  for (let level = 0; ; level++) {
    try {
      const data = await graph('POST', `${act}/adsets`, { ...params, targeting: withPlacements(params.targeting, level) });
      if (level) reportDropped(params.name, level);
      return data.id;
    } catch (e) { if (level >= DROP.length - 1 || !isPlacementError(e.message)) throw e; }
  }
}
function reportDropped(name, level) {
  const msg = `⚠️ ${name}: فيسبوك رفض بعض المواضع، فالإعلان نزل من غير: ${DROP[level].join('، ')}`;
  require('../db').log('warn', msg);
  require('./telegram').send(msg, { cat: 'publishing' }).catch(() => {});
}
// المواضع اترفضت وقت عمل الإعلان نفسه (نوع الكريتف مش مناسب) ← نقلل درجة (1 وبعدها 2)
async function reducePlacements(adsetId, product, name, level) {
  await graph('POST', adsetId, { targeting: withPlacements(targetingFor(product), level) });
  reportDropped(name, level);
}

async function createAdSet({ campaignId, product, name, dailyBudget, goal = 'messages', webKind: kind }) {
  const { act, page } = cfg();
  if (goal === 'website') {
    const params = {
      name,
      campaign_id: campaignId,
      daily_budget: toMinor(dailyBudget),
      billing_event: 'IMPRESSIONS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      destination_type: 'WEBSITE',
      targeting: targetingFor(product), // المواضع بتتضاف في postAdSet
      status: 'ACTIVE',
    };
    if (kind === 'sales') {
      params.optimization_goal = 'OFFSITE_CONVERSIONS';
      params.promoted_object = { pixel_id: pixelId(), custom_event_type: 'PURCHASE' };
    } else {
      params.optimization_goal = 'LINK_CLICKS';
    }
    return postAdSet(act, params);
  }
  const dest = settings.get('destination');
  const promoted = { page_id: page };
  if (dest === 'WHATSAPP' && settings.get('whatsapp_number')) promoted.whatsapp_phone_number = settings.get('whatsapp_number');
  return postAdSet(act, {
    name,
    campaign_id: campaignId,
    daily_budget: toMinor(dailyBudget),
    billing_event: 'IMPRESSIONS',
    optimization_goal: 'CONVERSATIONS',
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    destination_type: dest === 'WHATSAPP' ? 'WHATSAPP' : 'MESSENGER',
    promoted_object: promoted,
    targeting: targetingFor(product), // المواضع بتتضاف في postAdSet
    status: 'ACTIVE',
  });
}

// link = لينك المنتج على Shopify (بالـ UTM) لإعلانات الموقع، أو فاضي لإعلانات الرسايل
// cards = [{ imageHash, headline }] → إعلان كاروسيل (من 2 لـ 10 كروت)
async function createCreative({ name, message, headline, description, igUser, imageHash, videoId, thumbUrl, link, cards }) {
  const { act, page } = cfg();
  const cta = ctaFor(link);
  const spec = { page_id: page };
  if (igUser) spec.instagram_user_id = igUser;
  const desc = description || undefined; // وصف الإعلان (تحت العنوان)
  const dest = link || (settings.get('destination') === 'WHATSAPP' ? 'https://api.whatsapp.com/send' : `https://www.facebook.com/${page}`);
  if (cards && cards.length) {
    if (cards.length < 2) throw new Error('الكاروسيل محتاج صورتين على الأقل');
    spec.link_data = {
      message,
      link: dest,
      child_attachments: cards.slice(0, 10).map((c) => ({ link: dest, image_hash: c.imageHash, name: String(c.headline || headline || '').slice(0, 80), description: desc, call_to_action: cta })),
      multi_share_optimized: true,
      multi_share_end_card: false,
      call_to_action: cta,
    };
  } else if (videoId) {
    spec.video_data = { video_id: videoId, image_url: thumbUrl, message, title: headline, link_description: desc, call_to_action: cta };
  } else {
    spec.link_data = {
      image_hash: imageHash,
      message,
      name: headline,
      description: desc,
      link: dest,
      call_to_action: cta,
    };
  }
  const data = await graph('POST', `${act}/adcreatives`, { name, object_story_spec: spec });
  return data.id;
}

async function createAd({ adsetId, creativeId, name }) {
  const { act } = cfg();
  const data = await graph('POST', `${act}/ads`, { name, adset_id: adsetId, creative: { creative_id: creativeId }, status: 'ACTIVE' });
  return data.id;
}

// ينشر بوست الإعلان على تايم لاين البيدج (محاولة — لو فشلت الإعلان بيفضل شغال عادي)
async function publishCreativePost(creativeId) {
  const { page } = cfg();
  const c = await graph('GET', creativeId, { fields: 'effective_object_story_id' });
  const postId = c.effective_object_story_id;
  if (!postId) return null; // فيسبوك لسه مجهّزش البوست — هنحاول تاني بعد شوية
  const p = await graph('GET', page, { fields: 'access_token' });
  await graph('POST', postId, { is_published: true }, p.access_token);
  return postId;
}

const setStatus = (id, status) => graph('POST', id, { status });
const setDailyBudget = (adsetId, egp) => graph('POST', adsetId, { daily_budget: toMinor(egp) });
// تغيير الجمهور لإعلان موجود: مواضعه بتفضل زي ما هي (فيسبوك بيستبدل الـ targeting كله)
async function setTargeting(adsetId, targeting) {
  const cur = (await graph('GET', adsetId, { fields: 'targeting' })).targeting || {};
  const keep = Object.fromEntries(Object.entries(cur).filter(([k]) => PLACEMENT_KEYS.test(k)));
  return graph('POST', adsetId, { targeting: { ...targeting, ...keep } });
}
// حساب Instagram بتاع البيدج — بنحتاجه بس لو فيسبوك طلبه صراحة
async function pageInstagram() {
  const { page } = cfg();
  const d = await graph('GET', page, { fields: 'instagram_business_account' });
  return d.instagram_business_account?.id || null;
}

// إحصائيات كل إعلان يوم بيوم — القمع كامل
const sumActions = (list, types) => (list || []).filter((a) => types.includes(a.action_type)).reduce((n, a) => n + Number(a.value || 0), 0);
const A = {
  messages: ['onsite_conversion.messaging_conversation_started_7d'],
  link_clicks: ['link_click'],
  lpv: ['landing_page_view', 'omni_landing_page_view'],
  atc: ['offsite_conversion.fb_pixel_add_to_cart', 'omni_add_to_cart'],
  checkout: ['offsite_conversion.fb_pixel_initiate_checkout', 'omni_initiated_checkout'],
  purchase: ['offsite_conversion.fb_pixel_purchase', 'omni_purchase'],
  video_3s: ['video_view'],
  engagements: ['post_engagement'],
};
// "omni_*" و "offsite_*" بيعدّوا نفس الحدث — ناخد الأكبر منهم مش المجموع
const pick = (list, types) => Math.max(0, ...types.map((t) => sumActions(list, [t])));

async function paged(path, params) {
  let res = await graph('GET', path, params);
  const rows = [...(res.data || [])];
  while (res.paging?.next) {
    res = await (await fetch(res.paging.next)).json();
    if (res.error) throw new Error('Meta: ' + res.error.message);
    rows.push(...(res.data || []));
  }
  return rows;
}

async function adInsights(since, until) {
  const rows = await eachAcc(() => paged(`${cfg().act}/insights`, {
    level: 'ad',
    fields: 'ad_id,spend,impressions,reach,clicks,ctr,cpm,frequency,actions,action_values,video_thruplay_watched_actions',
    time_range: { since, until },
    time_increment: 1,
    limit: 500,
  }));
  return rows.map((r) => ({
    ad_id: r.ad_id,
    date: r.date_start,
    spend: Number(r.spend || 0),
    impressions: Number(r.impressions || 0),
    reach: Number(r.reach || 0),
    clicks: Number(r.clicks || 0),
    ctr: Number(r.ctr || 0),
    cpm: Number(r.cpm || 0),
    frequency: Number(r.frequency || 0),
    messages: pick(r.actions, A.messages),
    link_clicks: pick(r.actions, A.link_clicks),
    lpv: pick(r.actions, A.lpv),
    atc: pick(r.actions, A.atc),
    checkout: pick(r.actions, A.checkout),
    px_purchases: pick(r.actions, A.purchase),
    px_value: pick(r.action_values, A.purchase),
    video_3s: pick(r.actions, A.video_3s),
    video_thruplay: sumActions(r.video_thruplay_watched_actions, ['video_view']),
    engagements: pick(r.actions, A.engagements),
  }));
}

// تقسيم الأداء (سن ونوع / منصة ومكان) لآخر كام يوم — لكل إعلان
async function adBreakdown(since, until, breakdowns) {
  const rows = await eachAcc(() => paged(`${cfg().act}/insights`, {
    level: 'ad', fields: 'ad_id,spend,impressions,clicks,actions,action_values',
    time_range: { since, until }, breakdowns, limit: 500,
  }));
  return rows.map((r) => ({
    ad_id: r.ad_id, age: r.age, gender: r.gender, platform: r.publisher_platform, position: r.platform_position,
    spend: Number(r.spend || 0), impressions: Number(r.impressions || 0), clicks: Number(r.clicks || 0),
    messages: pick(r.actions, A.messages), px_purchases: pick(r.actions, A.purchase), px_value: pick(r.action_values, A.purchase),
  }));
}

// حالة كل إعلان من فيسبوك (مراجعة/شغال/مرفوض...) — 50 إعلان في الطلب الواحد
async function adStatuses(adIds) {
  const out = {};
  for (let i = 0; i < adIds.length; i += 50) {
    const ids = adIds.slice(i, i + 50);
    // ?ids= اتلغى في v26 — بنجيبهم من إعلانات الحساب بفلتر على الـ ids (من الحسابين)
    const found = await eachAcc(async () => (await graph('GET', `${cfg().act}/ads`, {
      fields: 'id,effective_status,ad_review_feedback,issues_info,adset{daily_budget,issues_info}',
      filtering: JSON.stringify([{ field: 'id', operator: 'IN', value: ids }]),
      limit: 100,
    })).data || []);
    const byId = Object.fromEntries(found.map((a) => [String(a.id), a]));
    for (const id of ids) {
      const a = byId[String(id)];
      if (!a) continue;
      const fb = a.ad_review_feedback?.global || a.ad_review_feedback || null;
      const bud = Number(a.adset?.daily_budget);
      // «With issues»: سبب المشكلة من فيسبوك (على الإعلان أو مجموعته)
      const issues = [...(a.issues_info || []), ...(a.adset?.issues_info || [])].map((i) => i.error_summary || i.error_message).filter(Boolean);
      const rev = fb && typeof fb === 'object' ? Object.entries(fb).map(([k, v]) => `${k}: ${v}`).join(' | ') : null;
      out[id] = { budget: bud > 0 ? bud / 100 : null, status: a.effective_status || null, review: [rev, ...new Set(issues)].filter(Boolean).join(' | ') || null };
    }
  }
  return out;
}

// حالة الحساب الإعلاني: 1 شغال، 2 متقفل، 3 عليه فلوس متدفعتش (UNSETTLED)، 9 فترة سماح
async function accountStatus() {
  const { act } = cfg();
  return graph('GET', act, { fields: 'account_status,disable_reason,amount_spent,spend_cap,balance,currency' });
}

async function adsetBudget(adsetId) {
  const d = await graph('GET', adsetId, { fields: 'daily_budget' });
  return fromMinor(d.daily_budget);
}

// تفاصيل مشكلة إعلان واحد (للفحص)
const adIssues = (adId) => graph('GET', adId, { fields: 'effective_status,issues_info,ad_review_feedback,adset{effective_status,daily_budget,issues_info}' });
module.exports = { adIssues, videoSource, accInfo, accounts, accOf, curAcc, withAcc, forProduct, pixelId, isClothes, ACC_NAMES, SHOP_TYPES,
  graph, cfg, uploadImage, createSlideshow, uploadVideoUrl, videoThumb, waitVideo, ensureCampaign, createAdSet, reducePlacements, isPlacementError, pageInstagram, createCreative, createAd,
  publishCreativePost, setStatus, setDailyBudget, adInsights, adBreakdown, adStatuses, adsetBudget, accountStatus,
  targetingFor, searchInterest, audienceEstimate, parseInterests, advantageOn, setTargeting, searchRegion, geoFor,
};
