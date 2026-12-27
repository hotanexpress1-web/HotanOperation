const { db } = require('./db');

// القيم الافتراضية — كلها تتغير من صفحة الإعدادات
const DEFAULTS = {
  anthropic_key: '',
  claude_model: 'claude-sonnet-5-5',
  gemini_key: '',
  gemini_model: 'gemini-3.1-flash-image',
  meta_token: '',
  meta_ad_account: '',        // رقم الحساب الإعلاني بدون act_
  meta_page_id: '',
  meta_ad_account_2: '1689072825699114', // الحساب الإعلاني التاني (Hotan Ads Products 1) — للمنتجات غير الملابس
  meta_pixel_id_2: '1536156021659485',   // بيكسل الحساب التاني (Hotan Pixel Products 1)
  meta_ad_account_3: '1161214503190861', // حساب الأثاث (Furniture) — بيتختار للمنتج يدوي بس
  meta_pixel_id_3: '2463606684469914',   // بيكسل الأثاث
  meta_graph_version: 'v26.0',
  destination: 'MESSENGER',   // MESSENGER | WHATSAPP
  whatsapp_number: '',
  publish_to_feed: '1',
  advantage_audience: '0',    // 0 = استهداف دقيق زي ما إنت محدده، 1 = فيسبوك يوسّع (Advantage+)       // ينشر البوست على تايم لاين البيدج كمان
  meta_pixel_id: '',          // اختياري: بيكسل فيسبوك على Shopify عشان إعلانات الموقع تتحسن على المشتريات
  shopify_store: '',          // xxxx.myshopify.com
  shopify_client_id: '',
  shopify_client_secret: '',
  shopify_api_version: '2026-10',
  telegram_token: '',
  telegram_chat_id: '',
  daily_spend_cap: '20000',   // سقف أمان: إجمالي ميزانيات الإعلانات الشغالة في اليوم (جنيه)
  generate_time: '09:00',
  report_time: '10:00',
  decision_every_hours: '48',
  image_approval: '1',        // الصور الجديدة بتستنى موافقتك قبل ما تتنشر (Shopify + إعلانات) — 0 = يكمّل لوحده
  color_check: '1',           // Claude يراجع إن كل الألوان في كل كريتف ويعيد الصورة لو ناقصة
  auto_pause_losers: '1',     // وقف الكريتفات الخسرانة أوتوماتيك
  loss_check_hours: '20',     // كل كام ساعة (من آخر مراجعة)
  loss_rate: '50',            // نسبة التسليم اللي بنحكم عليها (%)
  loss_min_hours: '24',       // أقل مدة تشغيل قبل الحكم
  loss_min_spend_x: '1',      // أقل صرف قبل الحكم = كام مرة من ميزانية يومه
  max_budget_increase_pct: '50',
  brand_name: '',
  brand_notes: '',            // ملاحظات للهجة البوستات (مثلاً: الدفع عند الاستلام، شحن لكل المحافظات)
  orders_every_hours: '8',    // ملف الأوردرات الجديدة على تليجرام كل كام ساعة (0 = مقفول) — بيشتغل حتى لو الأتمتة مقفولة
  spend_every_hours: '1',     // تقرير السحب لحد دلوقتي كل كام ساعة (0 = مقفول)
  day_end_time: '23:55',      // ميعاد تقرير آخر اليوم
  balance_alert_egp: '100',   // تنبيه لما رصيد الحساب الإعلاني يوصل للمبلغ ده (جنيه)
  balance_remind_min: '30',   // تذكير بالشحن كل كام دقيقة لحد ما الرصيد يتشحن (0 = مرة واحدة بس)
  automation_enabled: '1',    // مفتاح رئيسي لإيقاف كل الأتمتة
  // ───── نظام الأوبريشن (operation.) ─────
  bosta_api_key: '',          // من داشبورد بوسطة ← Settings ← API Integration
  bosta_base_url: 'https://app.bosta.co',
  bosta_package_desc: 'ملابس',// وصف الشحنة على البوليصة
  ops_low_stock: '3',         // تنبيه لما المتاح من أي صنف يوصل للعدد ده (لو مفيش حد خاص بالصنف)
  ops_recall_hours: '2',      // «مردش» ← نفكّر بإعادة الاتصال بعد كام ساعة
  // ───── سيستم الأوبريشن الجديد (src/op) ─────
  op_work_days: '26',         // أيام الشغل في الشهر (سعر الساعة = المرتب ÷ (الأيام × ساعات اليوم))
  op_ot_rate: '1',            // الأوفر تايم = الساعة الزيادة × سعر الساعة × الرقم ده
  op_low_stock: '3',          // تنبيه لما صنف يوصل للعدد ده
  op_inv_address: '',         // سطر العنوان تحت الاسم في البوليصة والفاتورة
  op_inv_phone: '',
  product_defaults: '{}',     // الافتراضي في «منتج جديد» (JSON) — بيتعدل من صفحة «افتراضيات المنتج»
  code_opts: '{}',            // «خيارات الكود»: كل خانة ask (اسألني) / ai (يختار هو) / def (الافتراضي) — JSON
  op_branch_name: '',         // «اسم الفرع» فوق شيت الطباعة (فاضي = اسم البراند)
  op_follow_block: 'all',     // انصراف موظف المتابعة: all = ممنوع وعنده أي أوردر مفتوح · today = ممنوع لو فيه مفتوح متحدّثش النهارده · off
  op_follow_alert_time: '22:00', // تنبيه تليجرام بالمفتوح آخر اليوم (فاضي = مقفول)
  op_opening_balance: '0',    // رصيد الخزنة الافتتاحي
  op_recall_hours: '2',       // «لا يرد» و«مغلق» يرجعوا في «لم يتم التأكيد» بعد كام ساعة
  // ───── واتساب العملاء (Green API) — HOTAN OPERATION بس ─────
  wa_api_url: 'https://api.green-api.com',
  wa_instance: '',
  wa_token: '',
  wa_new: 'off',              // مع كل أوردر جديد: off | info (رسالة تسجيل بس) | confirm (تفاصيل + تأكيد/إلغاء)
  wa_buttons: '1',            // 1 = أزرار (تجريبية عند Green API) · 0 = العميل يرد بـ 1 أو 2
  wa_no_action: 'cancel',     // العميل اختار إلغاء: cancel = لاغي · flag = يفضل في التأكيد وعليه تنبيه
  wa_text_order: 'أهلًا {الاسم} 👋\nتم تسجيل الأوردر الخاص بك في {البراند} ✅\n\n🧾 رقم الأوردر: {رقم_الأوردر}\n{المنتجات}\n🚚 الشحن: {الشحن}\n💰 الإجمالي: {الإجمالي}\n📍 {المحافظة} - {العنوان}',
  wa_text_yes: 'شكرًا {الاسم} 🌹\nالأوردر {رقم_الأوردر} اتأكد ✅ وهنجهزه للشحن.',
  wa_text_no: 'تمام، الأوردر {رقم_الأوردر} اتلغى.\nلو حصل غلط كلّمنا هنا.',
  wa_text_wait: 'وصلنا ردك على الأوردر {رقم_الأوردر} 🌹\nهنكلمك في أقرب وقت.',
  // ───── روبوت Stores Empire (أوردرات Shopify ← فواتير) ─────
  se_enabled: '0',
  se_base_url: 'https://empirestores.group',
  se_username: '',
  se_password: '',            // صاحب المشروع بيكتبه بنفسه في الإعدادات
  se_branch: '3',             // Dabbour Empire
  se_delivery: '80',          // تكلفة الشحن في الفاتورة
  se_invoice_status: '2',     // الحالة الافتراضية (لم يتم التأكيد)
  se_color_map: 'مينت جرين=منت جرين\nزيتي فاتح=زيتي',   // اسم اللون في Shopify=اسمه في Stores Empire
  se_district_map: '',
  se_check_gov: '1',
  followup_chat_id: '',
  tg_branch_chats: '{}',      // جروبات الفروع { "3": ["chat id"] } — بتتسجل بـ /branch من الجروب
  tg_all_chats: '[]',         // الجروبات المجمّعة (كل الأوردرات) — /allorders       // جروب تليجرام المتابعة (الشيت اليومي) — بيتسجل بـ /followup من الجروب          // Claude يراجع المحافظة من العنوان ويصلحها لو العميل اختار غلط        // اسم المحافظة في Shopify=اسمها في Stores Empire
  // إشعارات تليجرام: notify_<نوع> = '1' شغال / '0' مقفول (القايمة في src/notify.js)
  ...require('./notify').DEFAULTS,
  // قنوات تليجرام لكل نوع: tg_chat_orders / ads / reports / alerts / ops (فاضي = التشانل الرئيسي)
  ...require('./notify').CHAT_DEFAULTS,
};

const SECRET_KEYS = ['anthropic_key', 'gemini_key', 'meta_token', 'telegram_token', 'shopify_client_secret', 'bosta_api_key', 'se_password', 'wa_token'];

function get(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value !== null && row.value !== '' ? row.value : DEFAULTS[key] ?? '';
}

function all() {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = get(k);
  return out;
}

// نسخة آمنة للعرض في اللوحة: المفاتيح السرية تظهر متغطية
function publicView() {
  const s = all();
  for (const k of SECRET_KEYS) s[k] = s[k] ? '••••••' + String(s[k]).slice(-4) : '';
  return s;
}

function setMany(obj) {
  const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(obj)) {
    if (!(k in DEFAULTS)) continue;
    // لو المفتاح السري جاي متغطي أو فاضي، نسيب القديم
    if (SECRET_KEYS.includes(k) && (!v || String(v).startsWith('••••'))) continue;
    stmt.run(k, String(v).trim());
  }
}

module.exports = { get, all, publicView, setMany, DEFAULTS, SECRET_KEYS };
