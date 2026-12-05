// أنواع إشعارات تليجرام — كل نوع ليه مفتاح في الإعدادات (notify_<key>) يتقفل ويتفتح من اللوحة
// الرسايل اللي بترد على أمر إنت كتبته في التشانل (/spend، /report…) بتوصل دايمًا حتى لو النوع مقفول
const { AsyncLocalStorage } = require('async_hooks');

const CATEGORIES = [
  { key: 'spend_hourly', group: 'التقارير', label: 'تقرير السحب والربح كل ساعة', hint: 'بيتحفظ دايمًا في صفحة «تقرير الساعة» في اللوحة', def: '0' },
  { key: 'day_end', group: 'التقارير', label: 'تقرير آخر اليوم', hint: 'بيتحفظ كمان في صفحة «تقرير الساعة»', def: '1' },
  { key: 'daily_report', group: 'التقارير', label: 'التقرير اليومي (تحليل Claude)', hint: 'بيتحفظ في صفحة «التقارير»', def: '1' },
  { key: 'daily_excel', group: 'التقارير', label: 'ملف الإكسيل مع التقرير اليومي', hint: 'تقدر تنزّله من صفحة «التقارير»', def: '1' },
  { key: 'orders_file', group: 'التقارير', label: 'ملف الأوردرات الجديدة كل كام ساعة', hint: 'الطلبات موجودة في صفحة «الطلبات»', def: '1' },

  { key: 'decision', group: 'القرارات والموافقات', label: 'قرارات الـ ٤٨ ساعة (بزرار موافقة)', hint: 'لو قفلته وافق أو ارفض من صفحة «التقارير»', def: '1' },
  { key: 'review', group: 'القرارات والموافقات', label: 'صور جديدة مستنية موافقتك', hint: 'لو قفلته وافق من كارت المنتج في اللوحة', def: '1' },
  { key: 'shopify', group: 'القرارات والموافقات', label: 'صفحات Shopify (اتعملت / مستنية موافقة)', hint: 'لو قفلته وافق من كارت المنتج', def: '1' },

  { key: 'publishing', group: 'النشر والإعلانات', label: 'خطوات النشر والكريتفات', hint: 'بدأت ← تم الإعلان X من N ← الملخص، وكريتفات النهارده', def: '1' },
  { key: 'losers_paused', group: 'النشر والإعلانات', label: 'رسالة لكل حملة بتتوقف علشان خسرانة', hint: '', def: '1' },
  { key: 'losers_summary', group: 'النشر والإعلانات', label: 'ملخص مراجعة الخسرانين', hint: '', def: '1' },
  { key: 'ad_status', group: 'النشر والإعلانات', label: 'إعلان اترفض أو فيه مشكلة على فيسبوك', hint: 'السبب بيظهر كمان تحت الكريتف في اللوحة', def: '1' },
  { key: 'feed_posts', group: 'النشر والإعلانات', label: 'نشر البوستات على صفحة الفيس', hint: '', def: '1' },

  { key: 'empire', group: 'التنبيهات', label: 'Stores Empire: اتسجل أوردر / فشل', hint: 'كل أوردر Shopify بيتسجل فاتورة هناك لوحده', def: '1' },
  { key: 'balance', group: 'التنبيهات', label: 'رصيد الحساب الإعلاني قرب يخلص / اتشحن', hint: '', def: '1' },
  { key: 'service_balance', group: 'التنبيهات', label: 'رصيد Claude / Gemini / فيسبوك خلص', hint: '', def: '1' },
  { key: 'ops_stock', group: 'التنبيهات', label: 'الأوبريشن: صنف قرب يخلص من الستوك', hint: 'الستوك كامل في لوحة الأوبريشن', def: '1' },
  { key: 'system', group: 'التنبيهات', label: 'تنبيهات السيستم (restart قطع نشر…)', hint: '', def: '1' },
  { key: 'updates', group: 'التنبيهات', label: 'تحديثات اللوحة (بدأ / خلص وكان عبارة عن إيه)', hint: 'التحديث بينزل أوتوماتيك من GitHub', def: '1' },
];

const KEYS = CATEGORIES.map((c) => c.key);
const settingKey = (cat) => 'notify_' + cat;
const DEFAULTS = Object.fromEntries(CATEGORIES.map((c) => [settingKey(c.key), c.def]));

// الشغل اللي جاي من أمر في التشانل بيتعلّم «force» فرسايله توصل مهما كانت الإعدادات
const ctx = new AsyncLocalStorage();
const forced = (fn) => ctx.run({ force: true }, fn);
const isForced = () => !!ctx.getStore()?.force;

// هل نبعت الرسالة دي؟ (رسالة من غير نوع = دايمًا)
function allowed(cat) {
  if (!cat || isForced()) return true;
  if (!KEYS.includes(cat)) return true;
  return require('./settings').get(settingKey(cat)) !== '0';
}

module.exports = { CATEGORIES, KEYS, DEFAULTS, settingKey, forced, isForced, allowed };
