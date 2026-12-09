// أنواع إشعارات تليجرام — كل نوع ليه مفتاح في الإعدادات (notify_<key>) يتقفل ويتفتح من اللوحة
// الرسايل اللي بترد على أمر إنت كتبته في التشانل (/spend، /report…) بتوصل دايمًا حتى لو النوع مقفول
const { AsyncLocalStorage } = require('async_hooks');

const CATEGORIES = [
  { key: 'spend_hourly', group: 'التقارير', channel: 'reports', label: 'تقرير السحب والربح كل ساعة', hint: 'بيتحفظ دايمًا في صفحة «تقرير الساعة» في اللوحة', def: '0' },
  { key: 'day_end', group: 'التقارير', channel: 'reports', label: 'تقرير آخر اليوم', hint: 'بيتحفظ كمان في صفحة «تقرير الساعة»', def: '1' },
  { key: 'daily_report', group: 'التقارير', channel: 'reports', label: 'التقرير اليومي (تحليل Claude)', hint: 'بيتحفظ في صفحة «التقارير»', def: '1' },
  { key: 'daily_excel', group: 'التقارير', channel: 'reports', label: 'ملف الإكسيل مع التقرير اليومي', hint: 'تقدر تنزّله من صفحة «التقارير»', def: '1' },
  { key: 'orders_file', group: 'التقارير', channel: 'orders', label: 'ملف الأوردرات الجديدة كل كام ساعة', hint: 'الطلبات موجودة في صفحة «الطلبات»', def: '1' },

  { key: 'decision', group: 'القرارات والموافقات', channel: 'ads', label: 'قرارات الـ ٤٨ ساعة (بزرار موافقة)', hint: 'لو قفلته وافق أو ارفض من صفحة «التقارير»', def: '1' },
  { key: 'review', group: 'القرارات والموافقات', channel: 'ads', label: 'صور جديدة مستنية موافقتك', hint: 'لو قفلته وافق من كارت المنتج في اللوحة', def: '1' },
  { key: 'shopify', group: 'القرارات والموافقات', channel: 'ads', label: 'صفحات Shopify (اتعملت / مستنية موافقة)', hint: 'لو قفلته وافق من كارت المنتج', def: '1' },

  { key: 'publishing', group: 'النشر والإعلانات', channel: 'ads', label: 'خطوات النشر والكريتفات', hint: 'بدأت ← تم الإعلان X من N ← الملخص، وكريتفات النهارده', def: '1' },
  { key: 'losers_paused', group: 'النشر والإعلانات', channel: 'ads', label: 'رسالة لكل حملة بتتوقف علشان خسرانة', hint: '', def: '1' },
  { key: 'losers_summary', group: 'النشر والإعلانات', channel: 'ads', label: 'ملخص مراجعة الخسرانين', hint: '', def: '1' },
  { key: 'ad_status', group: 'النشر والإعلانات', channel: 'ads', label: 'إعلان اترفض أو فيه مشكلة على فيسبوك', hint: 'السبب بيظهر كمان تحت الكريتف في اللوحة', def: '1' },
  { key: 'feed_posts', group: 'النشر والإعلانات', channel: 'ads', label: 'نشر البوستات على صفحة الفيس', hint: '', def: '1' },

  { key: 'empire', group: 'التنبيهات', channel: 'orders', label: 'Stores Empire: اتسجل أوردر / فشل', hint: 'كل أوردر Shopify بيتسجل فاتورة هناك لوحده', def: '1' },
  { key: 'balance', group: 'التنبيهات', channel: 'alerts', label: 'رصيد الحساب الإعلاني قرب يخلص / اتشحن', hint: '', def: '1' },
  { key: 'service_balance', group: 'التنبيهات', channel: 'alerts', label: 'رصيد Claude / Gemini / فيسبوك خلص', hint: '', def: '1' },
  { key: 'ops_stock', group: 'التنبيهات', channel: 'ops', label: 'الأوبريشن: صنف قرب يخلص من الستوك', hint: 'الستوك كامل في لوحة الأوبريشن', def: '1' },
  { key: 'system', group: 'التنبيهات', channel: 'alerts', label: 'تنبيهات السيستم (restart قطع نشر…)', hint: '', def: '1' },
  { key: 'updates', group: 'التنبيهات', channel: 'alerts', label: 'تحديثات اللوحة (بدأ / خلص وكان عبارة عن إيه)', hint: 'التحديث بينزل أوتوماتيك من GitHub', def: '1' },
];

// قنوات تليجرام: كل نوع بيروح للقناة بتاعته (tg_chat_<key> في الإعدادات).
// لو القناة فاضية الرسالة بتروح للتشانل الرئيسي (telegram_chat_id) زي الأول — مفيش رسالة بتضيع
const CHANNELS = [
  { key: 'orders', label: '🛒 الأوردرات', hint: 'ملف الأوردرات الجديدة، تسجيل الأوردرات في Stores Empire' },
  { key: 'ads', label: '📸 الإعلانات والنشر', hint: 'الصور المستنية موافقتك، صفحات Shopify، خطوات النشر، الخسرانين، الإعلانات المرفوضة، قرارات الـ ٤٨ ساعة' },
  { key: 'reports', label: '💰 التقارير والصرف', hint: 'السحب كل ساعة، تقرير آخر اليوم، التقرير اليومي وملف الإكسيل' },
  { key: 'alerts', label: '⚠️ التنبيهات والأخطاء', hint: 'الرصيد الإعلاني، رصيد Claude / Gemini، تنبيهات السيستم، تحديثات اللوحة' },
  { key: 'ops', label: '📦 المخزون والأوبريشن', hint: 'صنف قرب يخلص من الستوك (وأي تنبيه أوبريشن جاي)' },
];
const chatKey = (ch) => 'tg_chat_' + ch;
// كل نوع إشعار تقدر تنقله لقناة تانية من الإعدادات: notify_ch_<نوع> = orders/ads/reports/alerts/ops أو main (التشانل الرئيسي)
// فاضي = القناة الافتراضية بتاعته (channel في CATEGORIES)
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

// النوع ده مربوط بأنهي قناة دلوقتي (orders/ads/… أو main)
function channelOf(cat) {
  const c = CATEGORIES.find((x) => x.key === cat);
  if (!c) return 'main';
  const v = require('./settings').get(routeKey(cat));
  if (v === 'main' || CHANNELS.some((ch) => ch.key === v)) return v;
  return c.channel || 'main';
}

// رقم القناة اللي الرسالة دي تروحلها
function chatFor(cat) {
  const settings = require('./settings');
  const main = settings.get('telegram_chat_id');
  const reply = ctx.getStore()?.replyTo;
  if (reply) return String(reply);
  const ch = channelOf(cat);
  return (ch !== 'main' && settings.get(chatKey(ch))) || main;
}

// كل القنوات المربوطة (الرئيسي + القنوات) — أزرار الموافقة بتشتغل من أي واحدة فيهم
function allChats() {
  const settings = require('./settings');
  return [settings.get('telegram_chat_id'), ...CHANNELS.map((c) => settings.get(chatKey(c.key)))].filter(Boolean).map(String);
}

module.exports = { CATEGORIES, CHANNELS, KEYS, DEFAULTS, CHAT_DEFAULTS, chatKey, routeKey, channelOf, settingKey, forced, isForced, allowed, chatFor, allChats };
