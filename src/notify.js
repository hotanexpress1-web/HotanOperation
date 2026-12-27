// أنواع إشعارات تليجرام — كل نوع ليه مفتاح في الإعدادات (notify_<key>) يتقفل ويتفتح من اللوحة
// الرسايل اللي بترد على أمر إنت كتبته في التشانل (/spend، /report…) بتوصل دايمًا حتى لو النوع مقفول
const { AsyncLocalStorage } = require('async_hooks');

const CATEGORIES = [
  { key: 'spend_hourly', group: 'التقارير', channel: 'reports', icon: '⏱', short: 'السحب كل ساعة', short_en: 'Hourly spend', label_en: 'Hourly spend & profit report', label: 'تقرير السحب والربح كل ساعة', hint: 'بيتحفظ دايمًا في صفحة «تقرير الساعة» في اللوحة', def: '0' },
  { key: 'day_end', group: 'التقارير', channel: 'reports', icon: '🌙', short: 'آخر اليوم', short_en: 'Day end', label_en: 'End-of-day report', label: 'تقرير آخر اليوم', hint: 'بيتحفظ كمان في صفحة «تقرير الساعة»', def: '1' },
  { key: 'daily_report', group: 'التقارير', channel: 'reports', icon: '📈', short: 'التقرير اليومي', short_en: 'Daily report', label_en: 'Daily report (Claude analysis)', label: 'التقرير اليومي (تحليل Claude)', hint: 'بيتحفظ في صفحة «التقارير»', def: '1' },
  { key: 'daily_excel', group: 'التقارير', channel: 'reports', icon: '📊', short: 'إكسيل التقرير', short_en: 'Report Excel', label_en: 'Excel file with the daily report', label: 'ملف الإكسيل مع التقرير اليومي', hint: 'تقدر تنزّله من صفحة «التقارير»', def: '1' },
  { key: 'orders_file', group: 'التقارير', channel: 'orders', icon: '🛒', short: 'ملف الأوردرات', short_en: 'Orders file', label_en: 'New orders file every few hours', label: 'ملف الأوردرات الجديدة كل كام ساعة', hint: 'الطلبات موجودة في صفحة «الطلبات»', def: '1' },

  { key: 'decision', group: 'القرارات والموافقات', channel: 'ads', icon: '🧠', short: 'قرار ٤٨ ساعة', short_en: '48h decision', label_en: '48-hour decisions (with approve button)', label: 'قرارات الـ ٤٨ ساعة (بزرار موافقة)', hint: 'لو قفلته وافق أو ارفض من صفحة «التقارير»', def: '1' },
  { key: 'review', group: 'القرارات والموافقات', channel: 'ads', icon: '👀', short: 'موافقة الصور', short_en: 'Image approval', label_en: 'New images awaiting your approval', label: 'صور جديدة مستنية موافقتك', hint: 'لو قفلته وافق من كارت المنتج في اللوحة', def: '1' },
  { key: 'shopify', group: 'القرارات والموافقات', channel: 'ads', icon: '🛍', short: 'صفحات Shopify', short_en: 'Shopify pages', label_en: 'Shopify pages (created / awaiting approval)', label: 'صفحات Shopify (اتعملت / مستنية موافقة)', hint: 'لو قفلته وافق من كارت المنتج', def: '1' },

  { key: 'targeting', group: 'النشر والإعلانات', channel: 'ads', inherit: 'publishing', icon: '🎯', short: 'الاستهداف', short_en: 'Targeting', label_en: 'Targeting for each product (audience, interests, removed interests)', label: 'الاستهداف لكل منتج (الجمهور، الاهتمامات، اهتمام فيسبوك لغاه)', hint: 'بيتحفظ في المنتج — شوفه من «تعديل»', def: '1' },
  { key: 'publishing', group: 'النشر والإعلانات', channel: 'ads', icon: '🚀', short: 'النشر', short_en: 'Publishing', label_en: 'Publishing steps & creatives', label: 'خطوات النشر والكريتفات', hint: 'بدأت ← تم الإعلان X من N ← الملخص، وكريتفات النهارده', def: '1' },
  { key: 'losers_paused', group: 'النشر والإعلانات', channel: 'ads', icon: '⛔', short: 'وقف خسران', short_en: 'Loser paused', label_en: 'A message for each campaign paused as a loser', label: 'رسالة لكل حملة بتتوقف علشان خسرانة', hint: '', def: '1' },
  { key: 'losers_summary', group: 'النشر والإعلانات', channel: 'ads', icon: '📉', short: 'ملخص الخسرانين', short_en: 'Losers summary', label_en: 'Losers review summary', label: 'ملخص مراجعة الخسرانين', hint: '', def: '1' },
  { key: 'ad_status', group: 'النشر والإعلانات', channel: 'ads', icon: '🚫', short: 'إعلان مرفوض', short_en: 'Ad rejected', label_en: 'Ad rejected or has an issue on Facebook', label: 'إعلان اترفض أو فيه مشكلة على فيسبوك', hint: 'السبب بيظهر كمان تحت الكريتف في اللوحة', def: '1' },
  { key: 'feed_posts', group: 'النشر والإعلانات', channel: 'ads', icon: '📌', short: 'بوستات الصفحة', short_en: 'Page posts', label_en: 'Posts published on the Facebook page', label: 'نشر البوستات على صفحة الفيس', hint: '', def: '1' },

  { key: 'empire', group: 'التنبيهات', channel: 'orders', icon: '🧾', short: 'Stores Empire', short_en: 'Stores Empire', label_en: 'Stores Empire: order registered / failed', label: 'Stores Empire: اتسجل أوردر / فشل', hint: 'كل أوردر Shopify بيتسجل فاتورة هناك لوحده', def: '1' },
  { key: 'balance', group: 'التنبيهات', channel: 'alerts', icon: '💳', short: 'الرصيد الإعلاني', short_en: 'Ad balance', label_en: 'Ad account balance running low / topped up', label: 'رصيد الحساب الإعلاني قرب يخلص / اتشحن', hint: '', def: '1' },
  { key: 'service_balance', group: 'التنبيهات', channel: 'alerts', icon: '🔋', short: 'رصيد Claude / Gemini', short_en: 'AI credits', label_en: 'Claude / Gemini / Facebook credit ran out', label: 'رصيد Claude / Gemini / فيسبوك خلص', hint: '', def: '1' },
  { key: 'ops_stock', group: 'التنبيهات', channel: 'ops', icon: '📦', short: 'الستوك', short_en: 'Stock', label_en: 'Operations: item running low in stock', label: 'الأوبريشن: صنف قرب يخلص من الستوك', hint: 'الستوك كامل في لوحة الأوبريشن', def: '1' },
  { key: 'ops_follow', group: 'التنبيهات', channel: 'ops', icon: '🚚', short: 'متابعة الشحن', short_en: 'Shipping follow-up', label_en: 'Operations: open orders per follow-up employee (end of day)', label: 'الأوبريشن: الأوردرات المفتوحة عند موظفين المتابعة آخر اليوم', hint: 'المفتوح كامل في «متابعة الشحن» في لوحة الأوبريشن', def: '1' },
  { key: 'whatsapp', group: 'التنبيهات', channel: 'ops', icon: '💬', short: 'واتساب العملاء', short_en: 'Customer WhatsApp', label_en: 'Customer WhatsApp: messages failing or a customer needs a follow-up', label: 'واتساب العملاء: الرسايل واقفة أو عميل محتاج متابعة', hint: 'زي عميل طلب إلغاء بعد ما الأوردر اتأكد', def: '1' },
  { key: 'system', group: 'التنبيهات', channel: 'alerts', icon: '⚙️', short: 'السيستم', short_en: 'System', label_en: 'System alerts (restart interrupted publishing…)', label: 'تنبيهات السيستم (restart قطع نشر…)', hint: '', def: '1' },
  { key: 'updates', group: 'التنبيهات', channel: 'alerts', icon: '🔄', short: 'التحديثات', short_en: 'Updates', label_en: 'Panel updates (started / finished and what changed)', label: 'تحديثات اللوحة (بدأ / خلص وكان عبارة عن إيه)', hint: 'التحديث بينزل أوتوماتيك من GitHub', def: '1' },
];

// قنوات تليجرام: كل نوع بيروح للقناة بتاعته (tg_chat_<key> في الإعدادات).
// لو القناة فاضية الرسالة بتروح للتشانل الرئيسي (telegram_chat_id) زي الأول — مفيش رسالة بتضيع
const CHANNELS = [
  { key: 'orders', label: '🛒 الأوردرات', label_en: '🛒 Orders', hint: 'ملف الأوردرات الجديدة، تسجيل الأوردرات في Stores Empire' },
  { key: 'ads', label: '📸 الإعلانات والنشر', label_en: '📸 Ads & publishing', hint: 'الصور المستنية موافقتك، صفحات Shopify، خطوات النشر، الاستهداف، الخسرانين، الإعلانات المرفوضة، قرارات الـ ٤٨ ساعة' },
  { key: 'reports', label: '💰 التقارير والصرف', label_en: '💰 Reports & spend', hint: 'السحب كل ساعة، تقرير آخر اليوم، التقرير اليومي وملف الإكسيل' },
  { key: 'alerts', label: '⚠️ التنبيهات والأخطاء', label_en: '⚠️ Alerts & errors', hint: 'الرصيد الإعلاني، رصيد Claude / Gemini، تنبيهات السيستم، تحديثات اللوحة' },
  { key: 'ops', label: '📦 المخزون والأوبريشن', label_en: '📦 Stock & operations', hint: 'صنف قرب يخلص من الستوك (وأي تنبيه أوبريشن جاي)' },
];
const chatKey = (ch) => 'tg_chat_' + ch;
// كل نوع إشعار تقدر تحطه في قناة أو أكتر من الإعدادات: notify_ch_<نوع> = «orders,alerts» (main = التشانل الرئيسي)
// فاضي = القناة الافتراضية بتاعته (channel في CATEGORIES) · none = مش متضاف في أي قناة (مبيتبعتش)
const routeKey = (cat) => 'notify_ch_' + cat;
const CHAT_DEFAULTS = Object.fromEntries([
  ...CHANNELS.map((c) => [chatKey(c.key), '']),
  ...CATEGORIES.map((c) => [routeKey(c.key), '']),
]);

const KEYS = CATEGORIES.map((c) => c.key);
const settingKey = (cat) => 'notify_' + cat;
const DEFAULTS = Object.fromEntries(CATEGORIES.map((c) => [settingKey(c.key), c.def]));

// الشغل اللي جاي من أمر في التشانل بيتعلّم «force» فرسايله توصل مهما كانت الإعدادات
const ctx = new AsyncLocalStorage();
// replyTo: لو الأمر اتكتب في التشانل الرئيسي، الرد يرجع هناك حتى لو نوعه ليه قناة تانية
const forced = (fn, opts = {}) => ctx.run({ force: true, ...opts }, fn);
const isForced = () => !!ctx.getStore()?.force;

// هل نبعت الرسالة دي؟ (رسالة من غير نوع = دايمًا)
function allowed(cat) {
  if (!cat || isForced()) return true;
  if (!KEYS.includes(cat)) return true;
  return require('./settings').get(settingKey(cat)) !== '0';
}

const VALID = (k) => k === 'main' || CHANNELS.some((ch) => ch.key === k);

// النوع ده متضاف في أنهي قنوات دلوقتي (["orders","alerts"] — [] = مش متضاف في حتة)
function channelsOf(cat) {
  const c = CATEGORIES.find((x) => x.key === cat);
  if (!c) return ['main'];
  const v = String(require('./settings').get(routeKey(cat)) || '').trim();
  if (v === 'none') return [];
  const list = [...new Set(v.split(',').map((x) => x.trim()).filter(VALID))];
  if (list.length) return list;
  // نوع اتقسم من نوع تاني (زي الاستهداف من النشر): لحد ما تحطه في قناة بإيدك بيمشي ورا القناة القديمة
  if (c.inherit && String(require('./settings').get(routeKey(c.inherit)) || '').trim()) return channelsOf(c.inherit);
  return [c.channel || 'main'];
}
const channelOf = (cat) => channelsOf(cat)[0] || 'main';

// إشعار متضاف في قناة رقمها فاضي ← بيروح للتشانل الرئيسي. بنكتبها في «السجل» (مرة كل ٦ ساعات لكل نوع) علشان تبقى واضحة
const warned = new Map();
function warnEmpty(cat, chans) {
  const k = cat + ':' + chans.join(',');
  if (Date.now() - (warned.get(k) || 0) < 6 * 3600000) return;
  warned.set(k, Date.now());
  const names = chans.map((ch) => CHANNELS.find((x) => x.key === ch)?.label || ch).join('، ');
  try { require('./db').log('warn', `إشعار «${CATEGORIES.find((x) => x.key === cat)?.short || cat}» متضاف في قناة ${names} بس رقمها فاضي في الإعدادات ← راح للتشانل الرئيسي`); } catch {}
}

// أرقام القنوات اللي الرسالة دي تروحلها (من غير تكرار) — قناة رقمها فاضي = التشانل الرئيسي
function chatsFor(cat) {
  const settings = require('./settings');
  const main = settings.get('telegram_chat_id');
  const reply = ctx.getStore()?.replyTo;
  if (reply) return [String(reply)];
  const chans = channelsOf(cat);
  const empty = chans.filter((ch) => ch !== 'main' && !settings.get(chatKey(ch)));
  if (empty.length && cat) warnEmpty(cat, empty);
  const ids = chans.map((ch) => (ch !== 'main' && settings.get(chatKey(ch))) || main).filter(Boolean).map(String);
  return [...new Set(ids)];
}
const chatFor = (cat) => chatsFor(cat)[0] || require('./settings').get('telegram_chat_id');

// كل القنوات المربوطة (الرئيسي + القنوات) — أزرار الموافقة بتشتغل من أي واحدة فيهم
function allChats() {
  const settings = require('./settings');
  return [settings.get('telegram_chat_id'), ...CHANNELS.map((c) => settings.get(chatKey(c.key)))].filter(Boolean).map(String);
}

module.exports = { CATEGORIES, CHANNELS, KEYS, DEFAULTS, CHAT_DEFAULTS, chatKey, routeKey, channelOf, channelsOf, chatsFor, settingKey, forced, isForced, allowed, chatFor, allChats };
