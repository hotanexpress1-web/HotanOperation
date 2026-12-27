/* ═══════════ Hotan — اللغة (عربي / English) ═══════════
   مشترك بين لوحة الإعلانات (/) والأوبريشن (/ops).
   - الاختيار بيتحفظ في localStorage («hx_lang») فبيفضل زي ما هو في أي جلسة جديدة على نفس المتصفح.
   - العربي هو الأصل: الصفحات مكتوبة عربي، وفي الإنجليزي الملف ده بيترجم النصوص وهي بتظهر
     (القاموس EN تحت) ويقلب الاتجاه لـ LTR. البيانات نفسها (أسماء المنتجات، العملاء، العناوين) بتفضل زي ما هي.
   - أي نص مش في القاموس بيفضل عربي، وبيتسجل في window.HX_MISSING علشان يتضاف بعدين.
   - لو عنصر مش عايزه يتترجم: حط عليه translate="no" أو class="notranslate". */
(function () {
  'use strict';
  var KEY = 'hx_lang';
  var lang = 'ar';
  try { lang = localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch (e) {}
  var EN = lang === 'en';
  var root = document.documentElement;
  root.lang = lang;
  root.dir = EN ? 'ltr' : 'rtl';
  window.HX_LANG = lang;
  window.HX_LOCALE = EN ? 'en-GB' : 'ar-EG';
  window.hxSetLang = function (l) {
    try { localStorage.setItem(KEY, l === 'en' ? 'en' : 'ar'); } catch (e) {}
    location.reload();
  };

  // زرار اللغة فوق: أي عنصر عليه data-lang-toggle
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-lang-toggle]');
    if (!b) return;
    e.preventDefault();
    window.hxSetLang(EN ? 'ar' : 'en');
  });
  function paintToggle() {
    var els = document.querySelectorAll('.js-lang-lbl');
    for (var i = 0; i < els.length; i++) { els[i].textContent = EN ? 'عربي' : 'English'; els[i].setAttribute('data-short', EN ? 'ع' : 'EN'); }
    var bs = document.querySelectorAll('[data-lang-toggle]');
    for (var j = 0; j < bs.length; j++) {
      bs[j].setAttribute('aria-label', EN ? 'التحويل للعربي' : 'Switch to English');
      bs[j].setAttribute('lang', EN ? 'ar' : 'en');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paintToggle); else paintToggle();

  window.HX_T = function (s) { return s; };
  if (!EN) return;

  // ═══════════ القاموس ═══════════
  // المفتاح = الجملة العربي زي ما بتظهر (الأرقام مكانها {n})، والقيمة = الإنجليزي.
  var D = {
    // ── عام ──
    'مدير الإعلانات': 'Ads Manager', 'الأوبريشن': 'Operations', 'الأوبريشن القديم': 'Old operations',
    'الرئيسية': 'Home', 'الإعلانات': 'Ads', 'الإعلانات الحالية': 'Live ads', 'تقرير الساعة': 'Hourly report',
    'الطلبات': 'Orders', 'تتبع الأوردرات': 'Order tracking', 'الكريتفات': 'Creatives', 'التقارير': 'Reports',
    'الإعدادات': 'Settings', 'السجل': 'Log', 'المزيد': 'More', 'خروج': 'Log out', 'القايمة': 'Menu',
    'المستخدمين': 'Users', 'المخزون': 'Inventory', 'الأقسام': 'Sections', 'الأتمتة': 'Automation',
    'دخول': 'Sign in', 'كلمة السر': 'Password', 'اسم المستخدم': 'Username', 'سجّل دخول': 'Please sign in',
    'اسم المستخدم أو كلمة السر غلط': 'Wrong username or password', 'محاولات كتير': 'Too many attempts',
    'حفظ': 'Save', 'إلغاء': 'Cancel', 'تأكيد': 'Confirm', 'تعديل': 'Edit', 'مسح': 'Delete', 'امسح': 'Delete',
    'شيل': 'Remove', 'شيلها': 'Remove it', 'تمام': 'OK', 'أيوه': 'Yes', 'لأ': 'No', 'كمّل': 'Continue',
    'أيوه، كمّل': 'Yes, continue', 'متأكد': 'Are you sure', 'تنبيه': 'Notice', 'بحث': 'Search',
    'السابق': 'Previous', 'التالي': 'Next', 'الكل': 'All', 'لا يوجد': 'None', 'فاضي': 'Empty', 'فاضية': 'empty',
    'اختياري': 'optional', 'افتراضي': 'default', 'تلقائي': 'Automatic', 'مثال': 'Example',
    'مثلاً': 'e.g.', 'مثلًا': 'e.g.', 'مثلاً {n}': 'e.g. {n}', 'مثلًا B-{n}': 'e.g. B-{n}',
    'حصل خطأ': 'Something went wrong', 'حصلت مشكلة': 'There was a problem', 'مش موجود': 'Not found',
    '🗑 امسح': '🗑 Delete', '💬 ضيف كومنت': '💬 Add comment', 'ضيف كومنت': 'Add comment', '💬 الكومنتات': '💬 Comments', '✅ اتحل': '✅ Resolved', '💬 الكومنت اتضاف': '💬 Comment added', '✅ الكومنت اتحل': '✅ Comment resolved', 'اكتب الكومنت': 'Write the comment', '💬 عليه كومنت مفتوح': '💬 Has an open comment', 'عدد الفيديوهات': 'Number of videos', 'كل الفيديوهات': 'Any video count', 'القيمة': 'Value', 'قطع': 'Pieces', 'ضيف صور': 'Add photos', 'مونتاج كلود': 'Claude montage', 'صور وفيديوهات المنتج': 'Product photos & videos', 'اسمحله ينصرف': 'Allow check-out', 'فيديو أو أكتر': 'or more videos', 'موافق': 'Approve', 'ارفض': 'Reject', 'راجعهم': 'Review', 'منتجه بكلود': 'Edit with Claude', 'مونتاج تاني': 'New montage', 'جرّب تاني': 'Try again', 'اللي اترفعلهم فيديوهات الأول': 'With uploaded videos first', 'اللي عليهم كومنت الأول': 'With comments first', 'عليه كومنت مفتوح': 'Has an open comment', '0 فيديو': '0 videos', '1 فيديو': '1 video', '2 فيديو': '2 videos', '3 فيديو': '3 videos', '4 فيديو أو أكتر': '4 or more videos', '🤖 مونتاج كلود': '🤖 Claude montage', '📦 صور وفيديوهات المنتج': '📦 Product photos & videos', 'في الدور — هيبدأ حالًا': 'Queued — starting soon', 'في الدور — قبله': 'Queued — ahead:', 'بينزّل الملفات': 'Downloading files', 'بيولّد صور للمنتج': 'Generating product images', 'بيقص خلفية الصور': 'Removing backgrounds', 'كلود بيشوف اللقطات وبيكتب الخطة': 'Claude is planning the edit', 'بيسجّل الصوت': 'Recording the voiceover', 'كلود بيراجع النتيجة': 'Claude is reviewing', 'بيرفع الفيديوهات': 'Uploading videos', '🎬 مونتاج مستني موافقتك': '🎬 Montage awaiting approval', 'مستني موافقتك': 'awaiting your approval', 'راجعهم': 'Review', '⏳ في دور المونتاج': '⏳ In montage queue', '🎬 منتجه بكلود': '🎬 Edit with Claude', '🔁 مونتاج تاني': '🔁 Edit again', '🔁 جرّب تاني': '🔁 Retry', '✅ اتمنتج': '✅ Edited', '✅ موافق': '✅ Approve', '❌ ارفض': '❌ Reject', '📝 ابعته درافت للرئيسية': '📝 Send to home as draft', '✏️ كمّل بياناته': '✏️ Complete its data', 'درافت': 'Draft', 'راجع بياناته واحفظ علشان تقدر تنشره': 'Review and save to be able to publish', 'سيستم الأوردرات': 'Order system', '🚫 لسه مترفعلوش فيديوهات': '🚫 No uploaded videos yet', '🎬 اترفعله من 1 لـ 3 فيديوهات': '🎬 1 to 3 uploaded videos', '🎬 أقل من 4 فيديوهات (أو مفيش)': '🎬 Fewer than 4 videos (or none)', '🎬 اللي اترفعلهم فيديوهات الأول': '🎬 Uploaded videos first', '💬 اللي عليهم كومنت الأول': '💬 Commented first', 'اتمسح 🗑': 'Deleted 🗑', '🎬 كل الفيديوهات': '🎬 Any video count', 'صور صفحة Shopify': 'Shopify page photos', 'للصفحة بس': 'Page only', 'مش هتنزل في الإعلانات': "won't be used in ads", 'ولّد صورة واحدة بـ Gemini': 'Generate one image with Gemini', 'ولّد صورة تانية بدالها': 'Generate another instead', 'امسح الصورة': 'Delete image', 'الصورة اتبدلت': 'Image replaced', 'الصورة اتمسحت': 'Image deleted', 'الصورة اتولدت': 'Image generated', 'راجعها قبل النشر': 'review it before publishing', 'بيولّد صورة واحدة…': 'Generating one image…', 'بيولّد صورة واحدة': 'Generating one image', 'اتمنتج': 'Edited', 'اعمله إعلان جديد': 'New ad', 'درافت في الرئيسية': 'draft on home', 'فيه فلتر شغال': 'A filter is active', 'امسح الفلاتر': 'Clear filters', '🔎 فيه فلتر شغال': '🔎 A filter is active', '✕ امسح الفلاتر': '✕ Clear filters', '📝 اعمله إعلان جديد — درافت في الرئيسية': '📝 New ad — draft on home', '📝 نزّله درافت في الرئيسية': '📝 Create draft on home', 'تكلفة الأوردر': 'Cost per order', 'في السلة': 'in Trash', '🗑 في السلة': '🗑 In trash', 'المرة اللي فاتت': 'Previous run', '🎬 فيديوهات الإعلان': '🎬 Ad videos', '🖼 صور الإعلان': '🖼 Ad images', '✨ ولّد صورة بـ Gemini': '✨ Generate with Gemini',
    'اتحفظ': 'Saved', 'اتمسح': 'Deleted', 'اتضاف': 'Added', 'اتسجل': 'Recorded', 'اترفع': 'Uploaded',
    'اتشالت': 'Removed', 'اتملى': 'Filled', 'اتوقف': 'Paused', 'اشتغل': 'Started', 'اتأكد': 'Confirmed',
    'اتحسمت': 'Decided', 'اترفضت': 'Rejected', 'اتصرف': 'Paid', 'الإعدادات اتحفظت': 'Settings saved',
    'دلوقتي': 'now', 'النهارده': 'Today', 'امبارح': 'Yesterday', 'الإجمالي': 'All time', 'الأيام': 'days',
    'آخر {n} أيام': 'Last {n} days', 'آخر {n} يوم': 'Last {n} days', 'آخر تحديث': 'Last updated',
    'يوم': 'day', 'أيام': 'days', '{n} يوم': '{n} days', '{n} أيام': '{n} days', 'ساعة': 'hour', 'ساعات': 'hours',
    'دقيقة': 'min', 'س': 'h', 'س/يوم': 'h/day', '{n} م': '{n} PM', 'من': 'from', 'لحد': 'to', 'لحد يوم': 'until',
    'بعد': 'after', 'أو': 'or', 'فيه': 'has', 'عليه': 'has', 'جوه': 'In', 'جوه من': 'in since', 'من غير': 'without',
    'ج': 'EGP', 'جنيه': 'EGP', '{n} جنيه': '{n} EGP', 'جنيه/يوم': 'EGP/day', 'ج/يوم': 'EGP/day',
    'ج/أوردر': 'EGP/order', 'ج/يوم لكل واحد': 'EGP/day each', 'قطعة': 'pcs', 'رقم': 'No.',
    'رقم من {n} لـ {n}': 'a number from {n} to {n}', 'من {n} لـ {n}': 'from {n} to {n}',
    'تليجرام': 'Telegram', 'فيسبوك': 'Facebook', 'واتساب': 'WhatsApp', 'ماسنجر': 'Messenger',
    'ماسنجر/واتساب': 'Messenger/WhatsApp', 'إكسيل': 'Excel', 'شيت Excel': 'Excel sheet', 'ملف Excel': 'Excel file',
    'صباح الخير': 'Good morning', 'مساء الخير': 'Good evening', 'لسه': 'not yet', 'مين': 'Who', 'لمين': 'For whom',
    'الأحد': 'Sunday', 'الاتنين': 'Monday', 'التلات': 'Tuesday', 'الأربع': 'Wednesday', 'الخميس': 'Thursday',
    'الجمعة': 'Friday', 'السبت': 'Saturday', 'اضغط مطوّل': 'long-press', 'دوس': 'tap',
    'قريبًا': 'Coming soon', 'مفيش أقسام': 'No sections', 'كل الأقسام': 'All sections', 'الأدمن': 'Admin',
    'English': 'English', 'عربي': 'عربي', 'بالإنجليزي': 'in English',
    'الحالة': 'Status', 'حالة': 'Status', 'التاريخ': 'Date', 'الوقت': 'Time', 'الساعة': 'Time', 'اليوم': 'Day',
    'النوع': 'Type', 'السبب': 'Reason', 'المبلغ': 'Amount', 'الكمية': 'Qty', 'السعر': 'Price', 'التكلفة': 'Cost',
    'الاسم': 'Name', 'الوصف': 'Description', 'ملاحظة': 'Note', 'النتيجة': 'Result', 'نتيجة': 'Result',
    'المصدر': 'Source', 'الهدف': 'Goal', 'السقف': 'Cap', 'الباقي': 'Remaining', 'باقي': 'Remaining',
    'زيادة': 'Extra', 'ناقص': 'Short', 'النهائي': 'Final', 'الثابت': 'Base', 'شهري': 'My month',
    'فلتر الأيام': 'Date filter', 'الصرف': 'Spend', 'صرف': 'Spend', 'خانة': 'field', 'سطر': 'Line',
    'مفيش جديد': 'nothing new', 'في الصفحة': 'per page', 'العرض الحالي': 'Current offer',

    // ── فلتر الأيام + الرئيسية (الإعلانات) ──
    'صرف امبارح': 'Spend yesterday', 'تكلفة الرسالة امبارح': 'Cost per message (yesterday)',
    'طلبات Shopify امبارح': 'Shopify orders yesterday', 'صرف آخر {n} أيام': 'Spend, last {n} days',
    'إعلانات شغالة': 'Live ads', 'رصيد الحساب الإعلاني': 'Ad account balance', 'تنبيه عند': 'Alert at',
    'الميزانية اليومية الحالية': 'Current daily budget', 'مفيش قرارات مستنية': 'No pending decisions',
    'قرار مستني موافقتك': 'decision awaiting your approval', 'تكلفة الطلب': 'Cost per order',
    'أوردر': 'orders', '{n} أوردر': '{n} orders', 'رسالة': 'messages', 'رسايل': 'Messages', 'طلب': 'orders',
    'تحديث الأرقام': 'Refresh numbers', 'حدّث الأرقام': 'Refresh numbers', 'حدّث دلوقتي': 'Refresh now',
    'منتج جديد': 'New product', 'المنتجات': 'Products', 'منتج': 'Product',
    'الصور الجديدة هتتضاف لصفحة Shopify الموجودة': 'New images will be added to the existing Shopify page',
    '🛒 صور صفحة Shopify': '🛒 Shopify page photos', 'للصفحة بس — مش هتنزل في الإعلانات': "Page only — won't be used in ads",
    'اختياري — الصفحة هتاخد صور الإعلانات': 'Optional — the page will use the ad photos', 'اختياري — الصفحة موجودة': 'Optional — the page already exists',
    '⚠️ مفيش صور إعلانات — ارفع هنا صور للصفحة': '⚠️ No ad photos — upload page photos here', 'رفع صور لصفحة Shopify بس': 'Upload photos for the Shopify page only',
    '🛒 صور صفحة Shopify بس (اختياري — مش هتنزل في الإعلانات، مفيدة لو الإعلان فيديو بس)': "🛒 Shopify page photos only (optional — won't be used in ads; handy for video-only ads)",
    'المكان ده للصور بس (jpg / png / webp)': 'Images only here (jpg / png / webp)', 'بيرفع صور Shopify...': 'Uploading Shopify photos...',
    'اترفعت واتضافت لصفحة Shopify ✅': 'Uploaded and added to the Shopify page ✅', 'اترفعت ✅ وهتنزل على الصفحة مع النشر': 'Uploaded ✅ — will be added to the page when you publish',
    'ضيف أول منتج وارفع صوره الأساسية': 'Add your first product and upload its main photos',
    'نشط': 'Active', 'تحليل بس': 'Analyze only', 'مقفول': 'Off',
    'Claude بيعمل كريتف جديد كل يوم وبيحلل': 'Claude makes a new creative every day and analyzes',
    'الإعلانات الحالية شغالة وبتتحلل': 'Current ads keep running and get analyzed',
    'من غير كريتف جديد': 'no new creative', 'مفيش كريتف جديد ولا تحليل': 'No new creatives and no analysis',
    'كريتف/يوم': 'creatives/day', 'كريتف جديد': 'New creative', 'كريتف جديد لـ': 'New creative for',
    'كريتف في اليوم': 'Creatives per day', 'كريتفات النهارده': "Today's creatives",
    'رفع صور أو فيديوهات': 'Upload photos or videos', 'نشر': 'Publish', 'تقرير دلوقتي': 'Report now',
    'قرار دلوقتي': 'Decide now', 'موّل': 'Boost', 'موّل كريتف جاهز': 'Boost a ready creative',
    'امسح المنتج': 'Delete product', 'يتنقل للسلة 30 يوم وتقدر ترجّعه': 'Moves to trash for 30 days — you can restore it',
    'السلة': 'Trash', 'بيتمسح نهائي بعد 30 يوم': 'Deleted forever after 30 days', 'رجّعه': 'Restore', 'امسح نهائي': 'Delete forever',
    'بيتمسح نهائي بعد {n} يوم': 'Deleted forever in {n} days', 'بيتمسح نهائي النهارده': 'Deleted forever today',
    'هيتنقل للسلة وتقدر ترجّعه خلال 30 يوم': 'It moves to trash — you can restore it within 30 days',
    'إعلاناته الشغالة هتتوقف': 'Its running ads will be paused', 'صفحته على Shopify هتتحول مسودة': 'Its Shopify page will become a draft',
    'كل كريتفاته وأرقامه وصوره هتتمسح ومش هتقدر ترجّعه.': "All its creatives, numbers and photos will be deleted and can't be restored.",
    'اتنقل للسلة — تقدر ترجّعه خلال {n} يوم': 'moved to trash — you can restore it within {n} days',
    'صفحته على Shopify بقت مسودة': 'Its Shopify page is now a draft', 'صفحته على Shopify اتنشرت تاني': 'Its Shopify page is published again',
    'رجع للرئيسية — مقفول، والإعلانات متوقفة لحد ما تشغلها بنفسك': 'is back on Home — off, ads stay paused until you turn them on',
    'اتمسح نهائي': 'deleted forever', 'المنتج في السلة بالفعل': 'The product is already in the trash', 'المنتج مش في السلة': 'The product is not in the trash',
    'حط المنتج في السلة الأول': 'Move the product to the trash first',
    'يتمسح، وصورك اللي اتعمل بيها ترجع جديدة عشان تستخدمها تاني': 'Deletes it — your photos used in it become new again so you can reuse them',
    'لو اتعمل من صورك أو فيديوهاتك، هترجع «جديدة» وتقدر تعمل بيها إعلان تاني.': 'If it was made from your photos or videos, they become "new" again and you can make another ad with them.',
    'من صورك/فيديوهاتك رجعت جديدة وتقدر تعمل بيها إعلان تاني': 'of your photos/videos are new again and can be used for another ad',
    'تمسح الإعلان': 'Delete ad', 'الإعلان مش موجود': 'Ad not found', 'ينفع تمسح الإعلان اللي فشل أو اللي لسه منشرش بس': 'You can only delete failed or unpublished ads',
    'وقّف كل إعلاناته': 'Pause all its ads', 'توقف كل إعلانات': 'Pause all ads of',
    'صفحة Shopify': 'Shopify page', 'صفحة Shopify مستنية موافقتك': 'Shopify page awaiting your approval',
    'مفيش صفحة على Shopify لسه': 'No Shopify page yet', 'صورة جديدة': 'new photos', 'صورة': 'Image',
    'فيديو': 'Video', 'فيديوك': 'Your video', 'فيديو من عندك': 'Your own video', 'كاروسيل': 'Carousel',
    'جوه كاروسيل': 'In a carousel', 'صوري بس': 'My photos only', 'Gemini يعمل صور جديدة': 'Gemini makes new images',
    'Gemini يعمل صور جديدة من صوري': 'Gemini makes new images from my photos',
    'كل صورة إعلان لوحدها': 'Each image is its own ad', 'الصور في إعلان كاروسيل واحد': 'All images in one carousel ad',
    'كل الصور في إعلان واحد': 'All images in one ad', 'فيديو السيستم': 'System video', 'فيديوهاتي': 'My videos',
    'كل فيديو إعلان': 'each video an ad', 'كل فيديو إعلان لوحده': 'Each video is its own ad',
    'الاتنين': 'Both', 'من غير فيديو': 'No video', 'فيديو slideshow من صورك': 'Slideshow video from your photos',
    'فيديوهاتي أو الاتنين': 'My videos or Both', 'مفيش جديد — ارفع': 'Nothing new — upload',
    'ارفع': 'Upload', 'ارفع جديد': 'Upload new', 'إعلان': 'Ad', 'إعلان لوحده': 'its own ad',
    'إعلان دلوقتي': 'ad now', 'إعلان بس': 'ad only', 'إعلان لـ': 'ad for', 'بميزانية': 'with budget',
    'لو اتعمل بيه إعلان': 'once used in an ad', 'كل {n} صور كاروسيل': 'every {n} images = one carousel',

    // ── الحالات (الإعلانات) ──
    'شغال': 'Live', 'متوقف': 'Paused', 'فشل': 'Failed', 'مسودة': 'Draft', 'بيتنشر': 'Publishing',
    'بيتنشر..': 'Publishing…', 'مستني موافقتك': 'Awaiting your approval', 'مرفوض': 'Rejected',
    'شغال على فيسبوك': 'Active on Facebook', 'قيد المراجعة': 'In review', 'بيتجهز': 'Processing',
    'متوافق عليه مبدئيًا': 'Pre-approved', 'فيه مشكلة': 'Has issues', 'مستني بيانات الدفع': 'Pending billing info',
    'المجموعة متوقفة': 'Ad set paused', 'الحملة متوقفة': 'Campaign paused', 'متأرشف': 'Archived',
    'الشغالة': 'Running', 'الموقوفة': 'Paused', 'الشغالة بس': 'Running only', 'الشغالة على فيسبوك': 'Running on Facebook',
    'حسب المنتج': 'By product', 'كل مجموعة لوحدها': 'Each ad set', 'دوّر باسم المنتج أو رقم C': 'Search by product name or C number',
    'إلغاء التحديد': 'Clear selection', 'وقّف المختارين': 'Pause selected', 'وقّف': 'Pause', 'اتوقف ⏸': 'Paused ⏸',
    'كل حملة فيها مجموعات إعلانية': 'Each campaign has ad sets', 'وكل مجموعة': 'and each ad set',
    'كريتف واحد بميزانيته': 'one creative with its own budget',
    'اختار الفترة من فلتر الأيام': 'pick the period from the date filter', 'الأرقام من آخر تحديث': 'numbers are from the last refresh',
    'الحملات': 'Campaigns', 'الميزانية': 'Budget', 'الميزانية اتغيرت': 'Budget changed',
    'الميزانية اليومية الجديدة لـ C': 'New daily budget for C', 'توقف الإعلان C': 'Pause ad C', 'تنشر C': 'Publish C',
    'تشيل صورة C': 'Remove image C', 'شغّل الكل': 'Activate all', 'تحديد الكل': 'Select all',
    'اتحدثت الأرقام وحالة الإعلانات': 'Numbers and ad statuses refreshed',
    'مفيش إعلانات شغالة أو صرف في اليوم ده': 'No live ads or spend on this day',

    // ── تقرير الساعة ──
    'تقرير السحب والربح': 'Spend & profit report', 'وقت التقرير': 'Report time',
    'تقرير السحب والربح المتوقع كل': 'Spend & expected profit report every',
    'حكم السيستم من أول ما كل إعلان اشتغل': "System verdict since each ad started",
    'متحكمش على كريتف قبل': "Don't judge a creative before", 'الحكم على نسبة تسليم': 'Judge assuming a delivery rate of',
    'للربح المتوقع في التقارير': 'for expected profit in reports', 'الناجحة النهارده': "Today's winners",

    // ── الطلبات / التتبع ──
    'طلبات Shopify': 'Shopify orders', 'اسحب من Shopify': 'Pull from Shopify', 'أو اسحب من Shopify': 'or pull from Shopify',
    'كل المنتجات': 'All products', 'كل الحالات': 'All statuses', 'كل الأوردرات': 'All orders',
    'اعرض كل الأوردرات': 'Show all orders', 'اعرضهم كلهم': 'Show them all', 'رقم الأوردر': 'Order No.',
    'اكتب رقم الأوردر الأول': 'Type the order number first', 'مفيش أوردرات بالفلتر ده': 'No orders match this filter',
    'العميل': 'Customer', 'التليفون': 'Phone', 'التليفون في البحث': 'phone in search', 'المحافظة': 'Governorate',
    'الفاتورة': 'Invoice', 'رقم الفاتورة': 'Invoice No.', 'مش لاقي فاتورة': 'No invoice found',
    'الحالة في Stores Empire': 'Status in Stores Empire', 'تتبع الأوردرات في Stores Empire': 'Order tracking in Stores Empire',
    'اتأكدت في Stores Empire': 'Confirmed in Stores Empire', 'لم يتم التأكيد': 'Not confirmed', 'ملغي': 'Cancelled',
    'مش ملغي': 'Not cancelled', 'الموقف': 'Outcome', 'موقف': 'Outcome', 'من غير موقف': 'No outcome',
    'اتشال الموقف': 'Outcome removed', 'استلم': 'Delivered', 'استلم جزئي': 'Partially delivered',
    'استلم بقيمة أقل': 'Delivered for less', 'رفض': 'Refused', 'رفض ودفع الشحن': 'Refused, paid shipping',
    'ورفض ودفع الشحن': 'and refused-paid-shipping', 'رفض/تهرب': 'refused/evaded', 'وتهرب': 'and evaded',
    'لاغي': 'Void', 'تسليم': 'Delivery', 'خرج للتوصيل': 'Out for delivery', 'قيد التسليم': 'In delivery',
    'المتابعة': 'Follow-up', 'محتاجة متابعة': 'Needs follow-up', 'اتسلّم': 'Delivered', 'اتشحن': 'Shipped',
    'اتشحن جزئي': 'Partially shipped', 'مرتجع': 'Returned', 'مرتجع جزئي': 'Partially returned', 'مدفوع': 'Paid',
    'اتلغت قبل الشحن': 'Cancelled before shipping', 'لسه متشحنش': 'Not shipped yet', 'متعلّق': 'Pending',
    'أو لم يتم الرد': 'or no answer', 'أو تدوير ليوم تالي': 'or rescheduled to the next day', 'موقفها مغلق': 'outcome is closed',
    'شيت المتابعة': 'Follow-up sheet', 'من اللوحة أو شيت المتابعة': 'from the panel or the follow-up sheet',
    'القطع المتسلّمة': 'Pieces delivered', 'المبلغ اللي اتدفع': 'Amount paid', 'وقت التوصيل': 'Delivery time',
    'صرف الإعلانات': 'Ad spend', 'المحصّل': 'Collected', 'تكلفة البضاعة': 'Cost of goods', 'الشحن': 'Shipping',
    'ربح قبل الإعلانات': 'Profit before ads', 'نسبة التسليم': 'Delivery rate', 'عدد القطع': 'Pieces',
    'الفلوس اللي اتحصّلت فعلًا من الأوردرات اللي خلصت': 'Money actually collected from completed orders',
    'شامل الشحن اللي العميل دفعه': 'including shipping the customer paid', 'شامل الشحن': 'including shipping',
    'تكلفة القطع اللي اتسلّمت بس': 'Cost of delivered pieces only', 'اللي بندفعه لشركة الشحن': 'What we pay the courier',
    'على كل أوردر اتسلّم وعلى كل رفض': 'on every delivered order and every refusal',
    'التهرب واللاغي مفيش عليهم شحن': 'evaded and void orders have no shipping',
    'للأوردرات اللي خلصت بس': 'for completed orders only', 'ده الربح قبل ما نخصم الإعلانات': 'this is profit before ad spend',
    'ده الكسبان أو الخسران الحقيقي في الفترة دي': 'this is the real profit or loss for the period',
    'كل اللي اتصرف على إعلانات فيسبوك في الفترة اللي مختارها': 'Everything spent on Facebook ads in the selected period',
    'قيمة الأوردرات اللي لسه ماخلصتش': 'Value of orders still in progress',
    'فلوس متوقعة ومش داخلة في الربح لسه': 'expected money, not counted in profit yet',
    'الأوردرات اللي اتسلّمت': 'Delivered orders', 'الأوردرات اللي خرجت ومتسلّمتش': 'Orders shipped but not delivered',
    'الأوردرات اللي متسجّل لها موقف': 'Orders with a recorded outcome', 'عدد كل الأوردرات اللي في الفلتر الحالي': 'Count of all orders in the current filter',
    'لسه متأكدتش في Stores Empire ومفيش لها أي موقف': 'not yet confirmed in Stores Empire and no outcome',
    'في Stores Empire أو المنطقة Cancelled': 'in Stores Empire or the Cancelled area', 'مفيش عليها شحن': 'no shipping on these',
    'ولسه مستنية نتيجة التسليم': 'still waiting for the delivery result', 'الكارت ده بيعمل إيه': 'What does this card show',
    'أو دوس على أي رقم فوق': 'or tap any number above', 'التاريخ والحالة والموقف': 'date, status and outcome',
    'أو موقفها': 'or its outcome', 'اتلغى في التأكيد': 'Cancelled at confirmation',

    // ── الكريتفات / التقارير / السجل ──
    'مفيش كريتفات لسه': 'No creatives yet', 'مفيش حاجة اتنشرت لسه': 'Nothing published yet',
    'التقارير والقرارات': 'Reports & decisions', 'ارفض الكل': 'Reject all', 'علّم الكل تمام': 'Mark all OK',
    'صورة مستنية موافقتك': 'images awaiting your approval', 'تأكيد وكمّل النشر': 'Confirm and continue publishing',
    'على الصور الأول': 'on the images first', 'مفيش حاجة هتتنشر قبلها': 'nothing gets published before that',
    'الصور هتستنى موافقتك هنا': 'Images will wait for your approval here', 'أو على تليجرام': 'or on Telegram',
    'تمسح الصورة دي': 'Delete this image', 'تمسح الفيديو ده': 'Delete this video', 'تمسح المسودة من Shopify': 'Delete the draft from Shopify',
    'الصور مترفعتش': 'Images were not uploaded', 'الفيديو مترفعش': 'Video was not uploaded',
    'بيرفع': 'Uploading', 'بيرفع الصور..': 'Uploading images…', 'فيديو..': 'video…',
    'ممكن ياخد دقايق': 'may take a few minutes', 'متقفلش الصفحة': "don't close the page",
    'أقل من {n} ميجا': 'under {n} MB', 'أكبر من {n} ميجا': 'larger than {n} MB', 'صغّره الأول': 'compress it first',
    'الأتمتة اتوقفت': 'Automation paused', 'الأتمتة اشتغلت': 'Automation on',
    'لو مقفولة مفيش أي حاجة بتتعمل لوحدها': 'When off, nothing runs automatically',
    'مفيش أي حاجة هتتعمل لوحدها': 'Nothing will run automatically', 'تخرج من اللوحة': 'Log out of the panel',
    'كل الصرف': 'all spend', 'لو مفيش تاريخ': 'if no date',

    // ── نافذة المنتج ──
    'تعديل المنتج': 'Edit product', 'اسم المنتج': 'Product name', 'الخامة': 'Material', 'المميزات': 'Features',
    'الألوان': 'Colors', 'المقاسات': 'Sizes', 'اللون': 'Color', 'المقاس': 'Size', 'عروض الكمية': 'Quantity offers',
    'سطر لكل عرض': 'one line per offer', 'سطر لكل لون': 'one line per color', 'سطر لكل واحدة': 'one per line',
    'واحد في كل سطر': 'one per line', 'مفصولة بفاصلة': 'comma-separated', 'قطع بـ': 'pcs for',
    'السعر الإجمالي': 'total price', 'السعر قبل الخصم': 'Price before discount', 'تكلفة القطعة': 'Unit cost',
    'حط تكلفة القطعة عشان تقرير الربح': 'Set the unit cost for the profit report',
    'تعليمات للكريتف': 'Creative instructions', 'Claude وGemini بيلتزموا بيها': 'Claude and Gemini follow them',
    'دي دفاية بتتلبس تحت الهدوم': "it's a thermal layer worn under clothes", 'مش لبس خروج': 'not outerwear',
    'متعملش موديل لابسها لوحدها في الشارع': "don't show a model wearing it alone outdoors",
    'الشحن مجاني لحد الخميس': 'Free shipping until Thursday', 'استبدال خلال {n} يوم..': 'Exchange within {n} days…',
    '⬇️ أو اسحب الملفات من الجهاز وسيبها هنا': '⬇️ or drag files from your computer and drop them here', 'اسحب صور (jpg / png / webp) أو فيديوهات (mp4 / mov) بس': 'Drop images (jpg / png / webp) or videos (mp4 / mov) only', 'صور المنتج الأساسية': 'Main product photos', 'فيديوهات المنتج': 'Product videos', 'بتترفع مع الحفظ': 'uploaded on save',
    'كود المنتج': 'Product code', 'لصق من Claude': 'Paste from Claude', 'لصق': 'Paste',
    'ابعت صور المنتج لـ Claude واطلب': 'Send the product photos to Claude and ask for',
    'انسخه ودوس هنا': 'copy it and tap here', 'الصق الكود هنا': 'Paste the code here',
    'الصق الكود في الخانة اللي ظهرت': 'Paste the code in the box that appeared',
    'لو المتصفح مسمحش باللصق الأوتوماتيك': "If the browser didn't allow automatic paste",
    'كل الخانات هتتملى وتقدر تعدّل قبل الحفظ': 'All fields will be filled and you can edit before saving',
    'متعلّمين بالأخضر': 'highlighted in green', 'راجع وعدّل اللي محتاجه وبعدين دوس': 'review and edit, then tap',
    'الكود ده مش كامل أو اتنسخ ناقص': 'This code is incomplete or was copied partially',
    'انسخه تاني من Claude كله': 'copy it again from Claude in full', 'مفيش كود منتج في اللي اتنسخ': 'No product code in the copied text',
    'الكود مفيهوش ولا خانة أعرفها': "The code has no field I recognize",
    'الإعلان يودّي على': 'Ad leads to', 'موقع Shopify': 'Shopify store', 'الرسايل تروح على': 'Messages go to',
    'رقم الواتساب': 'WhatsApp number', 'لو اخترت واتساب': 'if you chose WhatsApp',
    'لينك المنتج على Shopify': 'Product link on Shopify', 'سيبه فاضي والسيستم هيعمل الصفحة على Shopify': 'Leave empty and the system will create the Shopify page',
    'السيستم بيعملها صفحة على Shopify': 'the system creates a Shopify page for it', 'على Shopify كمسودة': 'on Shopify as a draft',
    'هتتعمل صفحة على Shopify بصور الكريتف وهتتنشر في المتجر على طول': 'A Shopify page will be created with the creative images and published right away',
    'مش هتظهر في المتجر لحد ما توافق': "won't appear in the store until you approve",
    'صور الكريتف هتتضاف لصفحة Shopify الموجودة': 'Creative images will be added to the existing Shopify page',
    'هعمل صفحة لـ': 'Create a page for', 'ويستنى موافقتك': 'and wait for your approval',
    'الطلبات بتتربط بالكريتف من اللينك': 'orders are linked to the creative via the link',
    'اسأل العميل عن وزنه في صفحة المنتج': 'Ask the customer for their weight on the product page',
    'الوزن إجباري': 'Weight required', 'متسألش': "Don't ask", 'زي الإعدادات العامة': 'Same as global settings',
    'ميزانية الإعلان': 'Ad budget', 'صور الإعلانات': 'Ad images', 'إعلانات الصور': 'Image ads', 'الفيديو': 'Video',
    'صورة من صورك هتتعمل إعلانات': 'of your photos will become ads',
    'كل صورك وفيديوهاتك اتعمل بيها إعلانات قبل كده': 'All your photos and videos have already been used in ads',
    'فيديو من فيديوهاتك': 'of your videos', 'كل فيديو بيبقى إعلان لوحده لو': 'each video becomes its own ad if',
    'اهتمامات الاستهداف': 'Targeting interests', 'سيبها فاضية و Claude هيختارها': 'leave empty and Claude will pick them',
    'نوع الاستهداف': 'Targeting type', 'نوع الاستهداف للمنتج ده': 'Targeting type for this product',
    'دقيق': 'Precise', 'فيسبوك يوسّع الجمهور': 'Facebook expands the audience', 'السن من': 'Age from',
    'رجالة': 'Men', 'ستات': 'Women', 'الإعلانات تظهر في': 'Ads show in', 'مصر كلها': 'All of Egypt',
    'محافظات معينة': 'Specific governorates', 'اختار محافظة واحدة على الأقل': 'Pick at least one governorate',
    'محافظة': 'governorates', 'إلغاء الكل': 'Clear all', 'السن والنوع والاهتمامات زي ما هي': 'age, gender and interests stay as they are',
    'الإعلان بيفضل زي ما هو': 'the ad stays as it is', 'للمنتج ده بس': 'for this product only',
    'ارفع صور المنتج الأول': 'Upload the product photos first', 'ارفع صور أو فيديوهات المنتج الأول': 'Upload product photos or videos first',
    'ضيف منتج الأول': 'Add a product first', 'ارفع صورة إعلان جاهزة وهتتنشر بميزانية المنتج من غير ما يتعمل كريتف جديد': 'Upload a ready ad image; it will be published with the product budget without generating a new creative',
    'عنوان الإعلان': 'Ad headline', 'نص البوست': 'Post text', 'سيبه فاضي وClaude يكتبه': 'leave empty and Claude writes it',
    'سيبه فاضي وClaude يكتبه من الصورة': 'leave empty and Claude writes it from the image',
    'من الصور دي بميزانية': 'from these images with a budget of', 'ويتنشروا بميزانية': 'and publish with a budget of',
    'من غير ما يتعمل كريتف جديد': 'without making a new creative', 'تكمل': 'Continue',
    'علّم على خطوة واحدة على الأقل': 'Tick at least one step', 'زي ما هي': 'as is',
    'من غير موافقة': 'without approval', 'الصور تستناني': 'images wait for me',
    'الصور الجديدة هتستنى موافقتك قبل النشر': 'New images will wait for your approval before publishing',
    'الصور هتتنشر على طول من غير موافقة': 'Images will be published right away without approval',
    'الصور بتتنشر على Shopify والإعلانات على طول من غير ما تستناك': "Images go to Shopify and ads right away without waiting for you",
    'استنى موافقتي على الصور': 'Wait for my image approval', 'استنى موافقتي على الصور قبل النشر': 'Wait for my approval on images before publishing',
    'كمّل لوحدك': 'Continue automatically', 'استنى ربع ساعة': 'wait 15 minutes', 'جرّب أوردر': 'Test an order',
    'ج/يوم لكل إعلان': 'EGP/day per ad',

    // ── الإعدادات (الإعلانات) ──
    'المواعيد والأمان': 'Schedule & safety', 'ميعاد عمل الكريتفات كل يوم': 'Daily creative generation time',
    'ميعاد التقرير اليومي': 'Daily report time', 'ميعاد تقرير آخر اليوم': 'End-of-day report time',
    'القرار كل': 'Decision every', 'مراجعة الخسرانين كل': 'Review losers every', 'ملف الأوردرات على تليجرام كل': 'Orders file on Telegram every',
    'سقف إجمالي الميزانيات اليومية': 'Total daily budget cap', 'أقصى زيادة ميزانية في القرار': 'Max budget increase per decision',
    // ── بنك المنتجات ──
    'تراجع': 'Undo',
    'رجع زي ما كان': 'Restored',
    'اتنقل لـ «{n}»': 'Moved to «{n}»',
    'ضيف صور أو فيديوهات': 'Add photos or videos',
    'إضافاتنا': 'Our uploads', 'ضيف صور / فيديو': 'Add photo / video', 'صور المورد': 'Supplier media',
    'السعر النهائي': 'Final price',
    'بيظهر للموظف، وبيتنقل بيه المنتج': 'shown to the employee, used when moving',
    'السعر النهائي: لسه متحددش': 'Final price: not set yet',
    'السعر النهائي: {n} ج': 'Final price: {n} EGP',
    'السعر {n} ج': 'Price {n} EGP',
    'المقترح {n} ج': 'Suggested {n} EGP',
    'اكتب السعر النهائي': 'Enter the final price',
    'تمسحه؟': 'Delete it?',
    'الصورة أو الفيديو ده هيتمسح من المنتج.': 'This photo or video will be removed from the product.',
    'بيرفع {n}…': 'Uploading {n}…',
    'بيرفع {n} ملفات': 'Uploading {n} files', 'بيرفع {n} ملف': 'Uploading {n} files', 'بيرفع ملفين': 'Uploading 2 files', 'بيرفع الملف': 'Uploading file', 'إخفاء': 'Hide', 'مستني دوره': 'Waiting', 'بيتحفظ': 'saving',
    'مترفعش': 'Not uploaded', 'الرفع اتلغى': 'Upload cancelled', 'الملفات مترفعتش': 'Files were not uploaded',
    'الملفات أكبر من المسموح': 'Files are too large', 'النت قطع أو السيرفر مردش': 'Connection lost or the server did not respond', 'الرفع': 'Upload',
    'اتضاف {n}': 'Added {n}',
    'يشوف أسعار المورد والتكلفة': 'can see supplier prices and cost',
    'بنك المنتجات: يشوف أسعار المورد والتكلفة': 'Product bank: can see supplier prices and cost',
    'كبّر': 'Enlarge', 'كل الصور والفيديوهات': 'All photos and videos', 'صورة {n}': 'Image {n}', 'فيديو {n}': 'Video {n}', 'الفيديو لسه مترفعش': 'Video not uploaded yet', 'المتصفح مش قادر يشغّل الفيديو ده': "The browser can't play this video", 'نزّله': 'download it',
    '{n} ملف مكرر اتشال': '{n} duplicate files removed',
    'مفيش تكلفة من المورد علشان المكسب يتحسب': 'No supplier cost to calculate profit',
    '{n} بياناته كملت': '{n} completed',
    'كل التصنيفات': 'All categories',
    'التصنيف': 'Category',
    'لسه بياناته مكملتش': 'Data not completed',
    'بياناته كملت': 'Data completed',
    'الكامل من المورد': 'Complete from supplier',
    'مثلًا: مطبخ، أطفال، إضاءة': 'e.g. Kitchen, Kids, Lighting',
    'سعر البيع المقترح': 'Suggested selling price',
    'الخامة والمميزات': 'material and features',
    'بيتستخدم إزاي ولمين': 'How it is used and who for',
    'بيساعد في عمل الإعلان': 'helps create the ad',
    'ملاحظة داخلية': 'Internal note',
    'مبتظهرش للعميل': 'not shown to customers',
    'للنقل لمنتجات الإعلانات': 'Move to ad products',
    'اتنقل لمنتجات الإعلانات': 'Moved to ad products',
    'خلصت': 'Done',
    'اللي بعده': 'next',
    'اتحفظ وخلصت بياناته': 'Saved and completed',
    'خلصت منتجات الصفحة دي': 'this page is finished',
    'البيع {n} ج': 'Sells for {n} EGP',
    '{n} من {n}': '{n} of {n}',
    'بيرفع المعاينات': 'Uploading previews',
    'بيرفع الصور': 'Uploading images',
    'بيرفع الفيديوهات': 'Uploading videos',
    'الفرز شغال عادي': 'You can keep sorting',
    'بنك المنتجات': 'Product bank',
    'كتالوج المورد للفرز': 'Supplier catalog for sorting',
    'مفيش حاجة هنا بتتنشر غير لما تنقلها بنفسك': 'nothing here is published until you move it yourself',
    'ارفع فولدر الكتالوج': 'Upload catalog folder',
    'هنجربه': 'Try',
    'بعدين': 'Later',
    'اتنقل': 'Moved',
    'دوّر بالاسم أو الكود أو رقم السجل…': 'Search by name, code or record no.…',
    'دوّر بالاسم أو الكود أو رقم السجل': 'Search by name, code or record no.',
    'آخر ظهور': 'Last seen',
    'أي وقت': 'any time',
    'البيانات': 'Data',
    'كل البيانات': 'All data',
    'اسم وسعر وصورة': 'name, price and image',
    'ناقصه اسم': 'Missing name',
    'ناقصه سعر': 'Missing price',
    'ناقصه صورة': 'Missing image',
    'الترتيب': 'Sort',
    'الأحدث ظهورًا': 'Most recent',
    'الأكتر تكرارًا عند المورد': 'Most reposted by supplier',
    'الأرخص': 'Cheapest',
    'الأغلى': 'Most expensive',
    'محتاج اسم': 'Needs a name',
    'من غير سعر': 'No price',
    'الكرتونة {n}': 'Carton of {n}',
    '{n} صورة': '{n} images',
    '{n} فيديو': '{n} videos',
    'اتكرر {n} مرات': 'posted {n} times',
    '{n} – {n} من {n}': '{n} – {n} of {n}',
    'الصورة لسه مترفعتش': 'Image not uploaded yet',
    'الملف لسه مترفعش': 'File not uploaded yet',
    'الباقي في الصفحة لأ': 'Mark the rest of this page No',
    'الباقي كله لأ؟': 'Mark all the rest No?',
    'أيوه، كلهم لأ': 'Yes, all No',
    'كلهم لأ': 'all No',
    'أسعار المورد': 'Supplier prices',
    'المورد مكتبش سعر في البوست': 'The supplier did not write a price',
    'بوستات المورد': 'Supplier posts',
    'يتنقل مع المنتج': 'Moves with the product',
    'فرع Stores Empire': 'Stores Empire branch',
    'انقله للمنتجات': 'Move to products',
    'اكتب سعر البيع علشان تشوف مكسب القطعة': 'Enter the selling price to see profit per unit',
    'مكسب القطعة {n} ج': 'Profit per unit {n} EGP',
    'مكسب القطعة': 'Profit per unit',
    'قبل الإعلان والشحن والمرتجع': 'before ads, shipping and returns',
    'اكتب سعر البيع': 'Enter the selling price',
    'اختار فرع Stores Empire': 'Choose a Stores Empire branch',
    'لسه متجربش': 'Not tested yet',
    'بيجيب أوردرات': 'Getting orders',
    'الإعلان أغلى من المكسب': 'Ad costs more than profit',
    'صرف من غير أوردرات': 'Spend without orders',
    'راجع المبيعات بنفسك': 'check sales yourself',
    'إعلانات شغالة': 'Live ads',
    'مفيش منتجات بالفلتر ده': 'No products match this filter',
    'البنك فاضي': 'The bank is empty',
    'واختار الفولدر من جهازك': 'and choose the folder on your computer',
    'الرفع خلص': 'Upload finished',
    'الرفع وقف': 'Upload stopped',
    'بيقرا الفولدر…': 'Reading the folder…',
    'بيرفع البيانات': 'Uploading data',
    'بس متقفلش الصفحة': 'just keep this page open',
    '{n} منتج جديد': '{n} new products',
    '{n} اتحدّث': '{n} updated',
    '{n} ملف': '{n} files',
    '{n} من {n} ملف': '{n} of {n} files',
    '{n} ميجا من {n} ميجا': '{n} MB of {n} MB',
    '{n} من {n} منتج': '{n} of {n} products',
    'اختار نفس الفولدر تاني وهيكمّل من مكانه': 'choose the same folder again to continue',
    'منتجات الموقع': 'Store products', 'الظاهرة': 'Visible', 'المخفية': 'Hidden', 'اخفي': 'Hide', 'اظهر': 'Show',
    'دوّر باسم المنتج…': 'Search by product name…',
    'نبّهني لما رصيد الحساب الإعلاني يوصل لـ': 'Alert me when the ad account balance reaches',
    'فكّرني بالشحن لحد ما أشحن كل': 'Remind me to top up until I do, every',
    'نص ساعة (افتراضي)': '30 minutes (default)',
    'لأ — مرة واحدة بس': 'No — just once',
    'وقف الكريتفات الخسرانة أوتوماتيك': 'Auto-pause losing creatives', 'نفس قاعدة وقف الخسرانين': 'same rule as pausing losers',
    'نشر البوست على تايم لاين البيدج كمان': "Also post to the Page's timeline",
    'رقم الحساب الإعلاني التاني': 'Second ad account ID', 'رقم بيكسل الحساب التاني': 'Second account Pixel ID',
    'المنتجات غير الملابس': 'non-clothing products', 'اكتب 0 علشان كل المنتجات تبقى على الحساب الأول': 'type 0 to keep all products on the first account',
    'الحساب الإعلاني والبيكسل': 'Ad account & Pixel', 'الحساب والبيكسل القديم': 'old account & Pixel',
    'تلقائي (فيه مقاسات أو بيسأل عن الوزن ← ملابس، غير كده ← منتجات)': 'Auto (has sizes or asks for weight → Clothing, otherwise → Products)',
    'الملابس': 'Clothing', 'حساب المنتجات': 'Products account', 'حساب الملابس': 'Clothing account',
    'فيسبوك — حساب المنتجات': 'Facebook — Products account', 'بيكسل المنتجات': 'Products Pixel',
    'رقم حساب الأثاث الإعلاني': 'Furniture ad account ID', 'رقم بيكسل الأثاث': 'Furniture Pixel ID', 'الأثاث': 'Furniture', 'حساب الأثاث': 'Furniture account',
    'فيسبوك — حساب الأثاث': 'Facebook — Furniture account', 'بيكسل الأثاث': 'Furniture Pixel', 'حساب وبيكسل لوحدهم': 'its own account & Pixel',
    'رقم الحساب الإعلاني': 'Ad account ID', 'رقم البيدج': 'Page ID', 'رقم بيكسل فيسبوك': 'Facebook Pixel ID',
    'البيكسل': 'Pixel', 'مع البيكسل الإعلانات بتبقى Conversion': 'with a Pixel, ads run as Conversion',
    'ومن غيره Traffic': 'and without it, Traffic', 'الإعلانات بتتحسن على المشتريات': 'ads optimize for purchases',
    'إصدار Graph API': 'Graph API version', 'إصدار Shopify API': 'Shopify API version', 'عنوان الستور': 'Store URL',
    'للمنتجات اللي إعلانها بيودّي على الموقع': 'for products whose ads lead to the website',
    'المنتجات اللي هدفها الموقع ومفيهاش لينك': 'products targeting the website with no link',
    'بتتعمل خصم أوتوماتيك في سلة Shopify': 'become an automatic discount in the Shopify cart',
    'الذكاء الاصطناعي': 'AI', 'مفتاح Anthropic': 'Anthropic key', 'مفتاح Google Gemini': 'Google Gemini key',
    'موديل Claude': 'Claude model', 'موديل الصور': 'Image model', 'لـ Gemini': 'for Gemini',
    'قنوات تليجرام (كل نوع في قناة لوحده)': 'Telegram channels (one channel per type)',
    '🛒 قناة الأوردرات': '🛒 Orders channel', '📸 قناة الإعلانات والنشر': '📸 Ads & publishing channel',
    '💰 قناة التقارير والصرف': '💰 Reports & spend channel', '⚠️ قناة التنبيهات والأخطاء': '⚠️ Alerts & errors channel',
    '📦 قناة المخزون والأوبريشن': '📦 Stock & operations channel',
    '🏠 التشانل الرئيسي': '🏠 Main channel', '🧪 جرّب': '🧪 Test', 'جرّب': 'Test', 'كل الإشعارات': 'All notifications', 'شد إشعار من فوق وحطه هنا': 'Drag a notification here', '⚠️ رقم القناة فاضي — الإشعارات دي بتروح للتشانل الرئيسي لحد ما تحط الرقم': '⚠️ Channel ID is empty — these notifications go to the main channel until you add it', 'الاستهداف': 'Targeting', 'الاستهداف لكل منتج (الجمهور، الاهتمامات، اهتمام فيسبوك لغاه)': 'Targeting for each product (audience, interests, removed interests)', 'بيتحفظ في المنتج — شوفه من «تعديل»': 'Saved on the product — see it from «Edit»', 'متضاف في': 'Added in', 'مش متضاف في أي قناة': 'Not added to any channel', 'شده لقناة تحت علشان يتبعت': 'Drag it into a channel below to send it', 'الرقم بتاعه في خانة': 'Its ID is in the', 'اللي فوق': 'field above', 'مفيش إشعارات هنا': 'No notifications here',
    'الرقم بتاعه في خانة «Chat ID» اللي فوق': 'Its ID is in the «Chat ID» field above',
    'اتنقل — متنساش تدوس «حفظ»': 'Moved — remember to press «Save»',
    '🛒 الأوردرات': '🛒 Orders', '📸 الإعلانات والنشر': '📸 Ads & publishing', '💰 التقارير والصرف': '💰 Reports & spend',
    '⚠️ التنبيهات والأخطاء': '⚠️ Alerts & errors', '📦 المخزون والأوبريشن': '📦 Stock & operations',
    'تليجرام (الرئيسي)': 'Telegram (main)', 'قناة الأوردرات': 'Orders channel', 'قناة الإعلانات': 'Ads channel',
    'قناة التقارير': 'Reports channel', 'قناة التنبيهات': 'Alerts channel', 'قناة المخزون': 'Stock channel',
    'توكن البوت': 'Bot token', 'Chat ID للتشانل أو الجروب': 'Chat ID of the channel or group',
    'وبعدين ضيف البوت': 'then add the bot', 'بصلاحية نشر الرسايل': 'with permission to post messages',
    'التشانل بتاعك': 'your channel', 'في التشانل': 'in the channel', 'واكتب فيها': 'and type in it',
    'هيرد بالرقم': 'it replies with the ID', 'أزرار الموافقة بتقبل من أدمن التشانل بس': 'approval buttons only accept channel admins',
    'اختبار الاتصال': 'Test connection', 'احفظ التوكن الأول': 'Save the token first',
    'إشعارات تليجرام': 'Telegram notifications', 'اقفل الكل': 'Turn all off',
    'اقفل أي نوع مش عايزه يوصلك على التشانل': "Turn off any type you don't want on the channel",
    'التقارير بتتحفظ في اللوحة برضو حتى لو مقفولة': 'reports are still saved in the panel even when off',
    'شوف شكل الرسالة والشرح': 'See the message preview and explanation', 'الرسالة دي فيها إيه': "What's in this message",
    'بيوصل إمتى': 'When it arrives', 'لو قفلته': 'If you turn it off', 'شرح': 'Explanation',
    'الأوامر اللي بتكتبها في التشانل': 'Commands you type in the channel', 'بترد دايمًا': 'always replies',
    'التفاصيل على تليجرام': 'details on Telegram', 'السبب على تليجرام وفي السجل': 'reason on Telegram and in the log',
    'شكل الرسالة على التليجرام': 'Message preview on Telegram', 'لو مقفول': 'If off', 'لو موجود': 'if present',
    'الأرقام تجريبية': 'sample numbers', 'ملاحظات للبوستات': 'Notes for posts', 'اسم البراند': 'Brand name',
    'البراند': 'Brand', 'الدفع عند الاستلام': 'Cash on delivery', 'عند الاستلام': 'on delivery',
    'شحن لكل المحافظات': 'Shipping to all governorates', 'أسماء الألوان': 'Color names', 'أسماء المحافظات': 'Governorate names',
    'لو مختلفة': 'if different', 'بالـ variant': 'by variant', 'لو المنتج فيه مقاسات': 'if the product has sizes',
    'تسجيل الأوردرات أوتوماتيك': 'Automatic order registration', 'يوزر الروبوت': 'Robot username', 'باسورد الروبوت': 'Robot password',
    'الروبوت بيعمل نفس خطوات الموظف': 'the robot does the same steps as an employee', 'الروبوت مسجلهوش': 'The robot did not register it',
    'فحص الدخول': 'Check login', 'الفرع الافتراضي': 'Default branch', 'رقم الفرع': 'Branch No.',
    'أوردراته تتسجل في فرع': 'its orders are registered in branch', 'كل أوردر جديد يتسجل على طول': 'every new order is registered right away',
    'والوزن في الملاحظات': 'and the weight in the notes', 'بيبدأ من الأوردرات اللي تيجي': 'starts from incoming orders',
    'أسجّل الأوردر': 'Register the order', 'سجّله فعلًا': 'Register it for real', 'متسجلش': 'Not registered',
    'من غير تسجيل': 'without registering', 'فاتورة في Stores Empire فعلًا': 'an actual invoice in Stores Empire',
    'تسجيل أوردرات Shopify لوحدها كفواتير': 'Register Shopify orders automatically as invoices',
    'فاتورة بنفس إجمالي Shopify': 'an invoice with the same total as Shopify', 'الشحن في الفاتورة': 'Shipping on the invoice',
    'علشان الأوردرات تظهر': 'so the orders show up', 'من صفحة المنتج على Shopify': 'from the product page on Shopify',
    'ابعت الإكسيل على تليجرام': 'Send the Excel to Telegram', 'إكسيل {n} أيام': 'Excel, {n} days', 'إكسيل {n} يوم': 'Excel, {n} days',
    'صرف {n} أيام': 'Spend, {n} days', 'من الإعلانات بس': 'from ads only', 'لحد ما الجديد يخلص': 'until the new one is done',
    'الأوبريشن القديم لسه شغال على': 'The old operations system still runs at',

    // ── المحافظات + الألوان ──
    'القاهرة': 'Cairo', 'الجيزة': 'Giza', 'الإسكندرية': 'Alexandria', 'القليوبية': 'Qalyubia', 'الدقهلية': 'Dakahlia',
    'الشرقية': 'Sharqia', 'الغربية': 'Gharbia', 'المنوفية': 'Monufia', 'البحيرة': 'Beheira', 'كفر الشيخ': 'Kafr El Sheikh',
    'دمياط': 'Damietta', 'بورسعيد': 'Port Said', 'الإسماعيلية': 'Ismailia', 'السويس': 'Suez', 'الفيوم': 'Faiyum',
    'بني سويف': 'Beni Suef', 'المنيا': 'Minya', 'أسيوط': 'Asyut', 'سوهاج': 'Sohag', 'قنا': 'Qena', 'الأقصر': 'Luxor',
    'أسوان': 'Aswan', 'البحر الأحمر': 'Red Sea', 'الوادي الجديد': 'New Valley', 'مطروح': 'Matrouh',
    'شمال سيناء': 'North Sinai', 'جنوب سيناء': 'South Sinai',
    'أسود': 'Black', 'بيج': 'Beige', 'رمادي': 'Grey', 'منت جرين': 'Mint green', 'مينت جرين': 'Mint green',

    // ── الأوبريشن: الحضور والمستخدمين ──
    'الأقسام اللي يشوفها': 'Sections they can see', 'الصلاحيات': 'Permissions', 'الموظفين': 'Employees', 'الموظف': 'Employee',
    'موظف جديد': 'New employee', 'كل الموظفين': 'All employees', 'مفيش موظفين': 'No employees', 'مفيش موظفين لسه': 'No employees yet',
    'كل موظف بيوزر وكلمة سر': 'Each employee has a username and password',
    'والأدمن بيعلّم الأقسام اللي يشوفها': 'and the admin ticks the sections they can see',
    'رقم الموظف': 'Employee No.', 'بيتكتب في عمود': 'is written in the column', 'في شيت الطباعة': 'in the print sheet',
    'شركة': 'Company', 'عمود': 'column', 'أدمن': 'Admin', 'محاسب': 'Accountant', 'اعمل اليوزر': 'Create user',
    'حروف إنجليزي صغيرة وأرقام بس': 'lowercase English letters and numbers only', '{n} حروف على الأقل': 'at least {n} characters',
    'كلمة السر {n} حروف على الأقل': 'Password must be at least {n} characters',
    'ساعات الشغل': 'Working hours', 'ساعات الشغل المطلوبة في اليوم': 'Required working hours per day',
    'ساعات الشغل في اليوم': 'Working hours per day', 'ساعات اليوم': 'hours per day', 'المرتب الثابت الشهري': 'Fixed monthly salary',
    'المرتب': 'Salary', 'يوم الإجازة الأسبوعي': 'Weekly day off', 'مفيش إجازة ثابتة': 'No fixed day off',
    'أول يوم شغل': 'First working day', 'الحضور': 'Attendance', 'المرتبات': 'Payroll', 'حضور': 'Present',
    'حضر': 'Present', 'غياب': 'Absent', 'إجازة': 'Day off', 'إجازة رسمية': 'Public holiday', 'إذن': 'Permission',
    'مش غياب': 'not absence', 'اللي قبله مش غياب': 'days before it are not absences', 'يوم إجازة': 'Day off',
    'تسجيل حضور يدوي': 'Manual attendance entry', 'تسجيل يدوي': 'Manual entry', 'تعديل حضور': 'Edit attendance',
    'سجّل حضور': 'Check in', 'سجّل انصراف': 'Check out', 'تسجيل انصراف': 'Check out', 'سجّل انصراف الأول': 'check out first',
    'هتسجل انصراف دلوقتي': 'Check out now', 'داخل من': 'In since', 'مش مسجل حضور دلوقتي': 'Not checked in right now',
    'الحضور والانصراف من أي مكان بزرار': 'Check in and out from anywhere with one tap',
    'إنت داخل كأدمن رئيسي': "You're signed in as the main admin", 'مالوش حضور ولا مرتب': 'no attendance or salary',
    'لو بتشتغل كموظف اعمل لنفسك يوزر من': 'If you work as an employee, create a user for yourself from',
    'مفيش أقسام متاحة ليك': 'No sections available to you', 'كلّم الأدمن': 'contact the admin',
    'القسم ده مش من صلاحياتك': "You don't have access to this section",
    'الدخول': 'In', 'الخروج': 'Out', 'دخل': 'In', 'مشي': 'Out', 'نسي الانصراف': 'Forgot to check out',
    'مسجلش النهارده': 'not checked in today', 'أيام غياب': 'Absent days', 'ساعات ناقصة': 'Short hours',
    'أوفر تايم': 'Overtime', 'الأوفر تايم': 'Overtime', 'المطلوب': 'Required', 'الأيام × ساعات اليوم': 'days × daily hours',
    'السلف والحوافز والمصروف': 'Advances, bonuses & payouts', 'سلفة': 'Advance', 'سلف': 'Advances', 'السلف': 'advances',
    'حافز': 'Bonus', 'حوافز': 'Bonuses', 'الحوافز': 'bonuses', 'صرف مرتب': 'Salary payout', 'الخصم': 'Deduction', 'خصم': 'Deduction',
    'المرتب النهائي': 'Final salary', 'المطلوب صرفه': 'Due', 'المرتبات الثابتة': 'Fixed salaries',
    'مفيش سلف أو حوافز الشهر ده': 'No advances or bonuses this month', 'حسبة المرتب': 'Salary calculation',
    'أيام الشغل': 'Working days', 'أيام الشغل في الشهر': 'Working days per month', 'سعر الساعة': 'Hourly rate',
    'الساعة الزيادة': 'extra hour', 'معامل الأوفر تايم': 'Overtime multiplier', 'كل ساعة ناقصة': 'each missing hour',
    'واليوم الغياب': 'and an absent day', 'خصم يوم كامل': 'a full day deduction',
    'اليوم بيتحسب بالساعات المطلوبة': 'the day counts as the required hours',
    'السلفة وصرف المرتب بيتسجلوا': 'Advances and salary payouts are recorded as',
    'في الحسابات على اسم الموظف أوتوماتيك': "in accounts under the employee's name automatically",
    'الحافز بيتضاف على المرتب النهائي': 'bonuses are added to the final salary',
    'السلف والحوافز وصرف المرتبات وتعديل الحضور': 'advances, bonuses, salary payouts and attendance edits',
    'تعديل الموظفين': 'edit employees', 'بيتحسب على شهر': 'counted for month', 'محسوبة من': 'calculated from',
    'مع الغياب': 'with absences', 'ده للأدمن بس': 'Admins only', 'ده للأدمن أو المحاسب بس': 'Admins or accountants only',
    'اختار الموظف': 'Choose an employee', 'اختار اليوم': 'Choose a day', 'اختار النوع': 'Choose a type',
    'اكتب اسم الموظف': "Enter the employee's name", 'اكتب المبلغ': 'Enter the amount',
    'اكتب اليوم ووقت الدخول': 'Enter the day and check-in time', 'وقت الخروج غلط': 'Invalid check-out time',
    'تاريخ البداية غلط': 'Invalid start date', 'يوم الإجازة غلط': 'Invalid day off', 'الشهر غلط': 'Invalid month',
    'السجل مش موجود': 'Record not found', 'الموظف مش موجود': 'Employee not found', 'اسم المستخدم ده موجود': 'This username already exists',
    'الاسم ده محجوز للأدمن الرئيسي': 'This name is reserved for the main admin', 'الأدمن الرئيسي مالوش حضور': 'The main admin has no attendance',
    'اعمل لنفسك يوزر موظف': 'create an employee user for yourself', 'إنت مسجل حضور بالفعل': "You're already checked in",
    'إنت مش مسجل حضور': "You're not checked in", 'متاخد لـ': 'is taken by', 'ساعات الشغل في اليوم: رقم من 1 لـ 24': 'Working hours per day: a number from 1 to 24',
    'اتسجل حضورك': "You're checked in", 'اتسجل انصرافك': "You're checked out", 'اتعمل يوزر': 'User created',
    'واتسجل صادر في الحسابات': 'and recorded as an expense in accounts',

    // ── الأوبريشن: الأقسام ──
    'الداشبورد': 'Dashboard', 'تسجيل الأوردر': 'Order entry', 'تأكيد الأوردرات': 'Order confirmation',
    'طباعة الأوردرات': 'Order printing', 'متابعة الشحن': 'Shipping follow-up', 'استلام المرتجع': 'Returns intake',
    'تسليم لمكتب الشحن': 'Courier handover', 'تقارير الموظفين': 'Employee reports', 'الحسابات': 'Accounts',

    'رجّعه من مكتب الشحن': 'Take back from courier', 'حالة الأوردر': 'Order status', 'ملاحظة المتابعة': 'Follow-up note', 'سبب الإلغاء': 'cancellation reason', 'بوليصة': 'Label', 'ورق': 'Paper',
    'الأوردرات المؤكدة': 'Confirmed orders', 'أوردرات اتأكدت': 'Confirmed orders', 'منهم توصيل': 'incl. shipping', 'متوسط الأوردر': 'Average order', 'بالموظف': 'By employee', 'بالمحافظة': 'By governorate', 'بالمنتج': 'By product', 'باليوم': 'By day', 'الشهر اللي فات': 'Last month', 'الشهر ده': 'This month', 'الفترة': 'Period', 'مفيش أوردرات اتأكدت في الفترة دي': 'No orders confirmed in this period', 'اختار محافظة': 'Choose a governorate', 'وقت التأكيد': 'Confirmation time', 'وقت التسجيل': 'Registration time', 'بيحمّل': 'Loading', 'السيرفر مردش': 'The server did not respond', 'اتأكد من النت وجرّب تاني': 'check your connection and try again',
    // ── HOTAN OPERATION: الطباعة · التسليم · المتابعة · التقفيل · الحسابات ──
    'مكتب جديد': 'New courier',
    'وارد': 'Income',
    'نثرية': 'Petty cash',
    'للمكتب': 'to courier',
    'اللي اتحصّل': 'collected',
    'المبلغ اللي اتحصّل': 'Amount collected',
    'اختار الشيت اللي اتسلم للمكتب': 'Choose the sheet handed to the courier',
    'اختار مكتب الشحن': 'Choose a courier',
    'تسليم الشغل لمكتب الشحن': 'Courier handover',
    'صادر الشهر': 'Expenses this month',
    'تنبيه تليجرام بالمفتوح الساعة': 'Telegram alert of open orders at',
    'الأوبريشن القديم لسه موجود على': 'The old operations panel is still at',
    'أوردرات الشهر': 'Orders this month',
    'اللي لسه ما اتسلمتش': 'not handed over yet',
    'الشيت بيتبعت على جروب تليجرام المكتب': 'The sheet is sent to the courier\'s Telegram group',
    'المرتبات المطلوبة': 'Salaries due',
    'المنتجات اللي متعلّم عليها': 'Only products set to',
    'في لوحة الإعلانات بس أوردراتها بتتسجل هنا لوحدها': 'in the ads panel have their orders recorded here automatically',
    'استلام جزئي': 'Partial delivery',
    'سجّل الاستلام': 'Save receipt',
    'سجّل فواتير': 'Invoices created',
    'استلام المرتجع والتقفيل': 'Returns & settlement',
    'مرتبات الشهر': 'Salaries this month',
    'قيمة البضاعة اللي عندي': 'Stock value',
    'اللي مش هتكتبه بيتسجل': 'anything you leave out is recorded as',
    'أكّد فواتير': 'Invoices confirmed',
    'أمين المخزن يسجل اللي وصل فعلًا': 'The storekeeper records what actually arrived',
    'السليم بيرجع لنفس الباتش': 'Good items go back to the same batch',
    'إجمالي الأوردرات': 'Total orders',
    'اتستلم': 'Received',
    'اتسلم': 'Handed over',
    'اتسلم لمكتب': 'With courier',
    'اتقفل': 'Settled',
    'اتقفل مع المكتب': 'Settled with courier',
    'اسم الفرع فوق شيت الطباعة': 'Branch name on the print sheet',
    'اسم المكتب': 'Courier name',
    'افتتاحي': 'Opening',
    'الأكثر مبيعًا': 'Best sellers',
    'الأوردر بيفضل ظاهر بعد الطباعة وجنبه': 'Orders stay listed after printing, marked',
    'اتطبع': 'Printed',
    'قيد التحضير': 'Being prepared',
    'الاستلام': 'Receipt',
    'البضاعة الراجعة': 'Returned goods',
    'البند': 'Item',
    'التأكيد': 'Confirmation',
    'التقفيل': 'Settlement',
    'التقفيلات': 'Settlements',
    'الرصيد الافتتاحي': 'Opening balance',
    'الرصيد الافتتاحي للخزنة': 'Cash opening balance',
    'من سعر المحافظة': 'of the governorate price',
    'أسعار': 'Prices for',
    'الساحل الشمالي': 'North Coast',
    'الشيت': 'Sheet',
    'الشيتات': 'Sheets',
    'كل الشيتات': 'All sheets',
    'الغي': 'Undo',
    'الفرق': 'Difference',
    'الفلوس اللي كانت في الخزنة قبل السيستم': 'Cash on hand before the system',
    'القطع': 'Pieces',
    'القطع اللي استلمها': 'Pieces received by customer',
    'المحافظات': 'Governorates',
    'المفروض': 'Expected',
    'المفروض تستلم': 'You should receive',
    'المفروض تدفع': 'You should pay',
    'المفروض يرجع': 'Should come back',
    'المكتب': 'Courier',
    'املا الفاضي': 'Fill the blanks',
    'انصراف موظف المتابعة': 'Follow-up staff clock-out',
    'بايظ': 'Damaged',
    'تقفيل مكتب شحن': 'Courier settlement',
    'تم التسليم': 'Delivered',
    'تم التواصل بعد إبلاغ مكتب الشحن': 'Contacted after courier report',
    'جاهز للتقفيل': 'Ready to settle',
    'بضاعة مستنية استلام': 'Goods awaiting receipt',
    'حالات الأوردرات': 'Order statuses',
    'حط موقف': 'Set status',
    'غيّر الموقف': 'Change status',
    'حط مواقف على': 'Statuses set on',
    'راجع': 'Returning',
    'رصيد الخزنة': 'Cash balance',
    'سعر واحد لكل الفاضي': 'One price for all blanks',
    'سليم': 'Good',
    'سلّم': 'Hand over',
    'عند خدمة العملاء': 'With customer service',
    'قيمة اللي اتسلّم': 'Value delivered',
    'قيمة اللي جه': 'Value ordered',
    'كل البنود': 'All categories',
    'كل المكاتب': 'All couriers',
    'كل المواقف': 'All statuses',
    'لكل مكتب سعر لكل محافظة ونسبة على الرفض': 'Each courier has a price per governorate and a refusal percentage',
    'لربط جروب تليجرام': 'To link a Telegram group',
    'ضيف البوت في الجروب واكتب /office': 'add the bot to the group and type /office',
    'لم يتم الإبلاغ عنه من قبل مكاتب الشحن': 'Not reported by courier',
    'لينا': 'to us',
    'متبعتش': 'Not sent',
    'اتبعت': 'Sent',
    'مستني التقفيل': 'Awaiting settlement',
    'مسموح دايمًا': 'Always allowed',
    'مصروفات الإعلانات': 'Ad spend',
    'مصروفات غير مستردة': 'Non-recoverable expenses',
    'مصروفات نثرية غير مستردة': 'Petty expenses',
    'مفتوح': 'Open',
    'مفيش جروب': 'No group',
    'جروب مربوط': 'Group linked',
    'مفيش أسعار': 'no prices',
    'مكاتب الشحن': 'Couriers',
    'مكتب الشحن': 'Courier',
    'البوليصة والفاتورة': 'Label & invoice', 'غيّر اللوجو': 'Change logo', 'رجّع الافتراضي': 'Restore default', 'الاسم على البوليصة وشيت Excel': 'Name on label and Excel sheet', 'اختياري': 'optional', 'بيتكتب في المطبوع': 'printed on the page',
    'ممنوع لو فيه مفتوح متحدّثش النهارده': 'Blocked if an open order was not updated today',
    'ممنوع وعنده أي أوردر مفتوح': 'Blocked with any open order',
    'من أول ما السيستم اشتغل': 'since the system started',
    'نسبة الرفض من سعر المحافظة %': 'Refusal fee % of governorate price',
    'الرفض': 'Refusal',
    'والشيت هيتبعت على جروب المكتب': 'and the sheet will be sent to its group',
    'وارد الشهر': 'Income this month',
    'وارد وصادر': 'Income & expenses',
    'بيرجعوا لخدمة العملاء في': 'go back to customer service in',
    'أكّد التقفيل': 'Confirm settlement',
    'تأكيد التقفيل': 'Confirm settlement',
    'ابعت تاني': 'Send again',
    'ارفع الشيت بعد ما يتملي': 'Upload the filled sheet',
    'المكاتب': 'Couriers',
    'بوليصة 10×15': 'Label 10×15',
    'ورق A5': 'A5 page',
    'حمّل الشيت': 'Download sheet',
    'نزّل': 'Download',
    'تسليم جديد': 'New handover',
    'سلّم للمكتب': 'Hand over to courier',
    'استلمته': 'Received',
    'توزيع المحافظات': 'Assign governorates',
    'الطباعة والمتابعة': 'Printing & follow-up',
    'اختار الموقف': 'Choose a status',
    'أكّد': 'Confirmed',
    'أوردراته تتسجل في': 'Record its orders in',
    'أوردراته تتسجل في سيستم': 'Record its orders in system',
    'كل كشف': 'All',
    'مصروف نثري': 'Petty expense',
    'حركة جديدة': 'New entry',
    'كل الأوردرات اتقفلت': 'All settled',
    'مفيش شيتات لسه': 'No sheets yet',
    'مفيش مكاتب شحن لسه': 'No couriers yet',
    'مفيش سعر': 'no price',
    'الأوردر عند مكتب الشحن والعميل': 'The order is with the courier and the customer is',
    'كلّمه تاني': 'call again',
    'آخر محاولة': 'last try',
    'المبلغ اللي استلمته فعلًا': 'Amount actually received',
    'كل أوردرات الشيت اتقفلت': 'All orders in this sheet are settled',

    // ── الأوبريشن: تأكيد الأوردرات ──
    'لا يرد': 'No answer',
    'تم التأكيد': 'Confirmed',
    'محاولة': 'attempts',
    'بيرجعوا هنا بعد': 'come back here after',
    'كل المحافظات': 'All governorates',
    'مفيش أوردرات هنا': 'No orders here',
    'اتلغى على Shopify بعد التأكيد': 'Cancelled on Shopify after confirmation',
    'مفيش عنوان': 'No address',
    'مفيش رقم': 'No phone',
    'ارجع في التأكيد': 'Undo confirmation',
    'رجّع الأوردر': 'Restore order',
    'التفاصيل': 'Details',
    'الملاحظة': 'Note',
    'ملاحظة على': 'Note on',
    'الغي الأوردر': 'Cancel order',
    'يرجعوا في': 'go back to',

    // ── الأوبريشن: واتساب العملاء ──
    'واتساب العملاء': 'Customer WhatsApp',
    'البيانات من حسابك على': 'Get these from your account at',
    'بعد ما تربط الواتساب بالـ QR': 'after linking WhatsApp with the QR code',
    'احفظ ووصّل': 'Save & connect', 'رسالة تجربة': 'Test message', 'ابعت': 'Send',
    'مع كل أوردر جديد': 'With every new order', 'متبعتش حاجة': 'Send nothing',
    'رسالة تسجيل الأوردر بالتفاصيل بس': 'Order received message with details only',
    'التفاصيل + تأكيد أو إلغاء': 'Details + confirm or cancel',
    'لو العميل اختار': 'If the customer chooses',
    'الأوردر يبقى': 'Order becomes',
    'يفضل في التأكيد وعليه تنبيه علشان نكلمه': 'Stays in confirmation with an alert so we call them',
    'شكل الاختيار': 'Choice style', 'أزرار': 'Buttons', 'وكمان 1 أو 2': 'plus 1 or 2',
    'من غير أزرار': 'No buttons', 'العميل يبعت 1 أو 2': 'the customer replies 1 or 2',
    'رسالة الأوردر': 'Order message', 'الرد لما يأكد': 'Reply on confirm', 'الرد لما يلغي': 'Reply on cancel',
    'الرد لو محتاج موظف يراجع': 'Reply when staff must review',
    'بتتبدل لوحدها': 'are filled in automatically', 'الكلمات اللي بين': 'Words between',
    'لو مسحت الرسالة كلها وحفظت بترجع الأصلية': 'Clear a message and save to restore the original',
    'رقم الواتساب اللي هيستلم': 'WhatsApp number to receive it',
    'ابعت تأكيد واتساب': 'Send WhatsApp confirmation', 'الرسالة متبعتتش': 'Message not sent', 'بتتبعت…': 'Sending…',
    'مستني الرد': 'waiting for reply', 'العميل أكد': 'Customer confirmed', 'العميل لغى': 'Customer cancelled',
    'كل المؤكدين': 'All confirmed', 'العميل أكد على واتساب': 'Customer confirmed on WhatsApp', 'الموظف أكد': 'Staff confirmed',
    'اختار الكل': 'Select all', 'شيل الاختيار': 'Clear selection', 'مختار': 'selected', 'ابعت تأكيد للمختارين': 'Send confirmation to selected', 'وقّف الإرسال': 'Stop sending', 'رسالة تأكيد جماعية': 'Bulk confirmation message',
    'راجع رد الواتساب': 'Check WhatsApp reply', 'وصلت': 'Delivered', 'اتقرت': 'Read', 'اتبعتت': 'Sent',

    // ── الأوبريشن: تسجيل الأوردر ──
    'الفواتير': 'Invoices',
    'فاتورة جديدة': 'New invoice',
    'فاتورة': 'Invoice',
    'تعديل فاتورة': 'Edit invoice',
    'إضافة عميل': 'Add customer',
    'العملاء': 'Customers',
    'سجّل الفاتورة': 'Save invoice',
    'سجّلها': 'Recorded by',
    'أوردرات Shopify بتتعمل لها فاتورة لوحدها': 'Shopify orders get an invoice automatically',
    'المخزون بيتخصم لما الأوردر': 'Stock is deducted when the order is',
    'رقم الفاتورة أو اسم العميل أو رقمه': 'Invoice No., customer name or phone',
    'اسم العميل أو رقمه': 'Customer name or phone',
    'كل المصادر': 'All sources',
    'من يوم': 'From date',
    'عرض المزيد': 'Show more',
    'مفيش فواتير': 'No invoices',
    'مفيش عملاء': 'No customers',
    'إجمالي القيمة': 'Total value',
    'المحافظة ناقصة': 'Governorate missing',
    'فيه صنف مش مربوط بالمخزون': 'Has an item not linked to inventory',
    'الصنف مش مربوط بالمخزون': 'Item not linked to inventory',
    'واختار المنتج': 'and choose the product',
    'مصاريف الشحن': 'Shipping fee',
    'مصاريف إضافية': 'Extra fees',
    'الحساب': 'Amounts',
    'مدفوع أونلاين على Shopify': 'Paid online on Shopify',
    'إلغاء الفاتورة': 'Cancel invoice',
    'الغي الفاتورة': 'Cancel invoice',
    'سبب الإلغاء': 'Cancellation reason',
    'اسم العميل': 'Customer name',
    'اختار المحافظة': 'Choose a governorate',
    'رقم الموبايل': 'Mobile number',
    'رقم تاني': 'Second number',
    'صنف كمان': 'Another item',
    'المتاح': 'Available',
    'دوّر على العميل بالاسم أو الرقم': 'Search customer by name or phone',
    'العميل مش موجود': 'Customer not found',
    'اختار العميل أو دوس': 'Choose a customer or press',
    'العميل ده عنده أوردر مفتوح': 'This customer has an open order',
    'العنوان': 'Address',
    'الأصناف': 'Items',
    'اتصال': 'Call',
    'الرقم': 'Phone',

    // ── الأوبريشن: المخزون ──
    'الأرصدة': 'Balances', 'الباتشات': 'Batches', 'الباتش': 'Batch', 'باتش': 'Batch', 'رقم الباتش': 'Batch No.',
    'إضافة مخزون': 'Add stock', 'مخزون': 'Stock', 'سطر كمان': 'Another line', 'شيل السطر': 'Remove line',
    'سجّل الباتش': 'Save batch', 'مسح الباتش': 'Delete batch', 'هتمسح الباتش ده': 'Delete this batch',
    'سعر الشراء': 'Purchase price', 'سعر البيع': 'Selling price', 'بسعر الشراء': 'at purchase price', 'شراء': 'Purchase',
    'رصيد افتتاحي': 'Opening balance', 'بضاعة كانت موجودة قبل السيستم': 'stock that existed before the system',
    'الكمية بتتخصم لما الأوردر': 'Quantity is deducted when the order is', 'يتأكد': 'confirmed',
    'بالأقدم يخرج الأول': 'oldest first (FIFO)', 'كل قطعة بسعر الباتش اللي خرجت منه': 'each piece at the price of the batch it came from',
    'المرتجع بيرجع لنفس الباتش': 'returns go back to the same batch',
    'كل إضافة مخزون': 'Every stock addition', 'باتش برقمه وسعر شراء كل صنف': 'a numbered batch with the purchase price of each item',
    'الباتش بيتسجل': 'The batch is recorded as', 'صادر': 'Expense', 'في الحسابات بقيمته': 'in accounts with its value',
    'إلا': 'except', 'في الحسابات': 'in accounts', 'دوّر باسم المنتج أو اللون أو المقاس': 'Search by product, color or size',
    'فيه بضاعة': 'In stock', 'بالسالب': 'Negative', 'قرب يخلص': 'Running low', 'أصناف بالسالب': 'Items in negative',
    'القطع الموجودة': 'Pieces in stock', 'قيمة البضاعة': 'Stock value', 'مربوط بـ Shopify': 'Linked to Shopify',
    'أوردرات Shopify هتخصم منه': 'Shopify orders will deduct from it', 'الألوان المتاحة': 'Available colors',
    'من غير لون': 'no color', 'من غير مقاس': 'no size', 'من غير اسم': 'Unnamed', 'مستني باتش': 'Waiting for a batch',
    'الحركة': 'Movement', 'مفيش حركات': 'No movements', 'هتمسح الحركة دي': 'Delete this movement', 'خصم يدوي': 'Manual deduction',
    'اخصم': 'Deduct', 'تالف': 'Damaged', 'جرد': 'Stock count', 'نقص في الجرد': 'Count shortage', 'اكتب السبب': 'Enter a reason',
    'رجع': 'Returned', 'مينفعش يرجع': "can't be returned", 'مفيش باتشات لسه': 'No batches yet',
    'تنبيه تليجرام لما صنف يوصل لـ': 'Telegram alert when an item reaches',
    'البضاعة بتاعته والصادر بتاعه في الحسابات هيتمسحوا': 'its stock and its expense in accounts will be deleted',
    'ولو ليها صادر في الحسابات هيتمسح معاها': 'and its expense in accounts will be deleted too',
    'ولو إعلانها شغال هيتوقف كمان': 'and its live ad will be paused too',
    'اختار فرع HOTAN OPERATION من': 'Choose a HOTAN OPERATION branch from',
    'خيارات الكود وتعليمات Codex': 'Code options and Codex instructions', 'خيارات الكود': 'Code options', 'اسألني': 'Ask me', 'يختار هو': 'AI chooses', 'من الملفات': 'From files', 'المقترح': 'Recommended',
    'اختار لكل خانة': 'Choose for each field', 'وبعدين انسخ التعليمات وابعتها لـ Codex أو Claude مع صور وملفات المنتجات': 'then copy the instructions and send them to Codex or Claude with the product images and files',
    'مطلوبة منك': 'required from you', 'على حسب فهمه للمنتج': 'based on its understanding of the product', 'من صفحة': 'from the page', 'شوف التعليمات': 'View instructions', 'احفظ وانسخ التعليمات': 'Save and copy instructions',
    'محتاج منك': 'Needed from you', 'لسه محتاج منك': 'Still needed from you', 'اختيار الذكاء': 'AI choices', 'راجعه': 'review them', 'مش محتاجها': 'Not needed', 'املاها': 'Fill them in', 'أو دوس': 'or press', 'جنبها فوق لو مش محتاجها': 'next to them above if not needed',
    'اتنسخت': 'Copied', 'ابعتها لـ Codex مع صور وملفات المنتجات': 'send them to Codex with the product images and files', 'انسخ النص المتعلّم عليه بإيدك': 'copy the selected text manually',
    'تعليمات الكريتف': 'Creative instructions', 'سؤال الوزن': 'Ask for weight', 'السن من': 'Age from', 'السن لحد': 'Age to', 'الاهتمامات': 'Interests', 'سيستم الأوردرات': 'Order system', 'فرع HOTAN': 'HOTAN branch', 'عروض الكمية': 'Quantity offers',
    'افتراضيات المنتج': 'Product defaults', 'افتراضيات المنتج الجديد': 'New product defaults', 'اختار كل مرة': 'Choose every time', 'رجّع الأصلي': 'Restore originals',
    'اللي تختاره هنا بيبقى متعبّي لوحده لما تعمل منتج جديد': 'What you choose here is filled in automatically when you create a new product', 'وتقدر تغيّره في أي منتج': 'and you can change it on any product', 'المنتجات الموجودة مبتتغيرش': 'Existing products do not change',
    'السعر والعروض': 'Price and offers', 'بيانات المنتج': 'Product details',
    'الافتراضيات اتحفظت': 'Defaults saved', 'هتظهر في أي منتج جديد': 'they will appear in every new product', 'ترجّع كل الافتراضيات زي الأول': 'Restore all defaults to the originals', 'رجّعها': 'Restore',
    'اختار المنتج': 'Choose a product', 'اختار الفرع': 'Choose a branch', 'اختار السيستم': 'Choose a system', 'فرع HOTAN OPERATION': 'HOTAN OPERATION branch', 'اختار فرع HOTAN OPERATION': 'Choose a HOTAN OPERATION branch', 'اختار السيستم اللي أوردراته هتتسجل فيه': 'Choose the system its orders will be recorded in', 'جرّب تاني': 'try again', 'اختار فرع Stores Empire قبل الحفظ': 'Choose a Stores Empire branch before saving', 'اختار منتج': 'Choose a product', 'اختار': 'Choose', 'أو اختار': 'or choose', 'أو اكتب': 'or type',
    'اكتب اسم المنتج': 'Enter the product name', 'اكتب رقم الباتش': 'Enter the batch number', 'اكتب سعر الشراء': 'Enter the purchase price',
    'المنتج مش موجود': 'Product not found', 'الباتش مش موجود': 'Batch not found', 'الكمية غلط': 'Invalid quantity',
    'الكمية لازم تبقى أكبر من صفر': 'Quantity must be greater than zero', 'ضيف صنف واحد على الأقل': 'Add at least one item',
    'فيه منتج بنفس الاسم': 'A product with this name already exists', 'متسجل قبل كده': 'already recorded',
    'الباتش ده خرج منه بضاعة': 'stock has already left this batch', 'مينفعش يتمسح': "can't be deleted",
    'مينفعش يتشال': "can't be removed", 'قطعة في المخزون': 'pcs in stock', 'مش من ألوانه': 'is not one of its colors',
    'مش من مقاساته': 'is not one of its sizes', 'قطعة متسجلة من غير لون': 'pcs recorded without a color',
    'قطعة متسجلة من غير مقاس': 'pcs recorded without a size', 'مينفعش تضيف ألوان قبل ما تتنقل': "you can't add colors before moving them",
    'مينفعش تضيف مقاسات قبل ما تتنقل': "you can't add sizes before moving them", 'نوع الحركة غلط': 'Invalid movement type',
    'سعر البيع: رقم': 'Selling price must be a number', 'المرتب: رقم': 'Salary must be a number', 'منتج جديد،': 'new products,',
    'اتحدّث': 'updated', 'اتخصم': 'Deducted', 'الباتش اتسجل': 'Batch saved',

    // ── تكملة (نصوص جوه قوالب متداخلة) ──
    'Claude هيختارها': 'Claude will pick them', 'الاهتمامات': 'Interests', 'أو mov': 'or mov', 'mp{n} أو mov': 'mp{n} or mov',
    '{n} لو جديد': '{n} if new', '{n} يقفله': '{n} closes it', 'آخر {n}س': 'last {n}h', 'أو اسحب من': 'or pull from', 'اسحب من': 'Pull from',
    'أو صرفت ميزانية يوم ومجابتش نتيجة': "or spent a day's budget with no result", 'أوردر متسلّم منتجه ملوش': 'delivered orders whose product has no',
    'أوردرات': 'orders', 'إجازة/إذن': 'Day off / permission', 'إصدار': 'Version', 'إعلانات من صورك': 'Ads from your photos',
    'إيقاف': 'Pause', 'اتبعت على تليجرام': 'Sent to Telegram', 'استبدال خلال {n} يوم': 'Exchange within {n} days', 'استلام': 'Receive',
    'الإيراد': 'Revenue', 'البوست': 'Post', 'الحالة في': 'Status in', 'الربح المتوقع حسب نسبة التسليم': 'Expected profit by delivery rate',
    'الربح المتوقع موجب لو اتسلّم': 'Expected profit is positive if delivered', 'الربح متحسب من غير تكلفة': 'profit calculated without cost',
    'الرصيد المتبقي في الحساب الإعلاني': 'Remaining ad account balance', 'الصور هتتجمع في إعلان كاروسيل واحد': 'Images will be grouped into one carousel ad',
    'الصورة مش عاجباك': "Don't like the image", 'العائد': 'Return', 'الكريتفات المسودة هتتنشر إعلانات': 'Draft creatives will be published as ads',
    'اللي اتدفع لشركة الشحن': 'paid to the courier', 'اللي خرج للمرجع ده أقل': 'what came back is less than that',
    'المرفوض والمرتجع مش داخل فيها': 'refused and returned are not included', 'المنتج': 'Product', 'المنتج شغال': 'Product active',
    'الميزانية اليومية الجديدة لـ': 'New daily budget for', 'النشر هيستنى لحد ما تحسمهم': 'publishing will wait until you decide',
    'اليوزر شغال': 'User active', 'امسح السجل ده': 'Delete this record', 'امسح المسودة': 'Delete draft', 'امسحها': 'Delete it',
    'انشر': 'Publish', 'انشر تاني': 'Publish again', 'انشر صفحة': 'Publish page', 'بالـ': 'by', 'بتتعمل خصم أوتوماتيك في سلة': 'become an automatic discount in the cart of',
    'بصور الكريتف': 'with the creative images', 'بعد الإعلانات': 'after ads', 'بعدها النشر هيكمّل لوحده': 'then publishing continues by itself',
    'بيتحفظ في': 'saved in', 'بيرفع الصور': 'Uploading images', 'بيسأل عن الوزن': 'asks for weight', 'مش بيسأل عن الوزن': "doesn't ask for weight",
    'فيه مقاسات': 'has sizes', 'بيعمل كريتف جديد كل يوم وبيحلل': 'makes a new creative every day and analyzes',
    'بيوصلك على التليجرام': 'arrives on Telegram', 'مش بيوصلك على التليجرام': "doesn't arrive on Telegram",
    'تتبع الأوردرات في': 'Order tracking in', 'تتشال من صفحة المنتج على': 'removed from the product page on', 'تدوير': 'Rescheduled',
    'تشغيل': 'Activate', 'تشيل صورة': 'Remove image', 'تم التأكيد ومفيش موقف': 'Confirmed, no outcome', 'تمسح': 'Delete', 'تنشر': 'Publish',
    'تهرب': 'Evaded', 'توقف': 'Pause', 'توقف الإعلان': 'Pause ad', 'ج/رسالة': 'EGP/message', 'ج/طلب': 'EGP/order',
    'جابت أوردرات بس مفيش تكلفة قطعة': 'brought orders but has no unit cost', 'حط تكلفة القطعة من': 'set the unit cost from',
    'حطها في كارت المنتج': 'set it on the product card', 'حملات الرسايل': 'Message campaigns', 'حوالي': 'about', 'خسارة': 'Loss',
    'خسرانة عند نسبة التسليم دي': 'losing at this delivery rate', 'دوّر باسم المنتج أو رقم': 'Search by product name or number',
    'ربح': 'Profit', 'رقم من {n} لـ': 'a number from {n} to', 'سبب الرفض': 'Rejection reason', 'سبب الرفض من فيسبوك': 'Rejection reason from Facebook',
    'سجّل': 'Record', 'سيبه فاضي والسيستم هيعمل الصفحة على': 'Leave empty and the system will create the page on',
    'سيبها فاضية لو مش هتغيرها': "leave empty if you're not changing it", 'شغال من': 'Live since', 'شغّل': 'Activate', 'شيت': 'Sheet',
    'شيل الإجازة': 'Remove day off', 'ص': 'AM', 'م': 'PM', 'صادر في الحسابات': 'expense in accounts', 'صافي الخسارة': 'Net loss',
    'صافي الربح': 'Net profit', 'صفحة': 'Page', 'صورة محسمتهاش': 'undecided images', 'صورة هتتمسح ومش هتتنشر': 'images will be deleted, not published',
    'صورة هتتنشر': 'images will be published', 'طلبات': 'Orders', 'على الموقع': 'on the website', 'على فيسبوك': 'on Facebook', 'علّم': 'Mark',
    'فاضل': 'left', 'في المنتج عشان يتحسب ربحها': 'on the product so its profit is calculated', 'في كارت المنتج': 'on the product card',
    'فيه أخطاء في السجل': 'There are errors in the log', 'فتح الأصلي ↗': 'Open original ↗', 'اللي قبله': 'Previous', 'اللي بعده': 'Next', 'الكريتف': 'Creative', 'قفل': 'Off', 'قيمة قيد التسليم': 'In-delivery value', 'كسبانين': 'Winners',
    'كلهم في إعلان كاروسيل واحد': 'all in one carousel ad', 'لاغي وقت التوصيل': 'Void at delivery', 'لسه بدري': 'Too early',
    'لسه بيتعلموا': 'Still learning', 'لسه في الطريق': 'Still on the way', 'لصق من': 'Paste from', 'لـ': 'to',
    'للتشانل أو الجروب': 'for the channel or group', 'لم يرد': 'No answer', 'لو شلتها مش هيقدر يدخل': "if removed they can't sign in",
    'لينك المنتج على': 'Product link on', 'ما تشغّله': 'activate it', 'متابعة': 'Follow-up',
    'مش محكوم عليهم لأن مفيش تكلفة قطعة': 'not judged because there is no unit cost', 'مش ناجحة': 'Not working',
    'مصرفتش ميزانية يوم ومجابتش أوردرات لسه': "hasn't spent a day's budget or brought orders yet", 'مغلق': 'Phone off',
    'مفتاح': 'Key', 'مفيش أيام': 'No days', 'مفيش باتشات': 'No batches', 'مفيش منتجات لسه': 'No products yet', 'مفيش نتايج': 'No results',
    'ملف': 'File', 'من {n} لـ': 'from {n} to', 'من الأوردرات': 'of orders', 'من الأوردرات اللي خلصت بس': 'from completed orders only',
    'من الإعدادات': 'from Settings', 'منطقة': 'Area', 'موجودة': 'exists', 'موديل': 'Model', 'موقع': 'Website', 'موقوف': 'Inactive',
    'ميزانية': 'Budget', 'هتتضاف لها الصور': 'images will be added to it', 'هنا وفي': 'here and in', 'هيتعمل': 'will be created',
    'هيتوقفوا في المراجعة الجاية': 'will be paused at the next review', 'واترفع': 'and uploaded', 'وتتابعه على تليجرام': 'and track it on Telegram',
    'وتقدر تزوّد بعدين من الكارت': 'and you can add more later from the card', 'ومن غيره': 'and without it', 'ويكمّل لـ{n}': 'and continues to {n}',
    'يعمل صور جديدة': 'makes new images', 'يعمل صور جديدة من صوري': 'makes new images from my photos',
    'صرف ٧ أيام': 'Spend, 7 days', 'صرف {n} أيام': 'Spend, {n} days', 'موجودة — هتتضاف لها الصور': 'exists — images will be added',
    'اتسجل صادر': 'recorded as expense', 'الصور': 'Images', 'لسه مفيش تقارير': 'No reports yet', 'أول تقرير هيوصل في ميعاده أو دوس': 'The first report arrives on schedule, or tap',
    'من {n} دقيقة': '{n} min ago', 'من {n} ساعة': '{n} h ago', '{n} منتج': '{n} products', '{n} قطعة': '{n} pcs',
    'حضور {n} يوم': 'Present {n} days', 'المطلوب {n}': 'Required {n}', 'الألوان: {n}': 'Colors: {n}', 'منتج جديد،': 'new products,', 'مفيش أقسام': 'No sections',

    // ── تكملة (ديسمبر ٩): قنوات تليجرام، الإشعارات، رسايل السيرفر، الأوبريشن ──
    '/أوردر': '/order', '/رسالة': '/message', '/يوم': '/day', '{n}/يوم': '{n}/day',
    'ج/{n}': 'EGP/{n}', 'من Shopify': 'from Shopify', 'و': 'and', 'حالتها': 'its status',
    'التشانل الرئيسي': 'Main channel', 'الرئيسي': 'main', 'شيله من القناة دي': 'Remove from this channel', 'قناة': 'channel',
    'قنوات': 'channels', 'في {n} قناة': 'In {n} channel', 'في {n} قنوات': 'In {n} channels', 'مش متضاف': 'Not added',
    'الإشعار ده بيعمل إيه وشكله': 'What this notification does and how it looks', 'مبيتبعتش': 'not sent', 'اتغيّر': 'Changed', 'متنساش تدوس': 'don\'t forget to press',
    'اتبعت لـ': 'Sent to', '{n} مثال': '{n} examples', 'دوس على قناة تانية تنقله': 'Tap another channel to move it', 'أو على': 'or on',
    'تشيله': 'to remove it', 'دوس على القناة اللي عايزه يتضاف فيها': 'Tap the channel you want to add it to', 'كل نوع في قناة لوحده': 'each type in its own channel', 'ضيف البوت': 'Add the bot as',
    'في كل قناة': 'in every channel', 'اكتب فيها': 'type', 'وحط الرقم في كارتها': 'and put the number in its card', 'شد أي إشعار من فوق وحطه جوه القناة': 'Drag any notification from above into the channel',
    'الإشعار ممكن يبقى في كذا قناة مع بعض': 'a notification can be in several channels at once', 'علشان تشيله دوس': 'To remove it, tap', 'عليه أو شده لفوق تاني': 'on it or drag it back up', 'من الموبايل': 'On mobile',
    'دوس على الإشعار وبعدين على القناة': 'tap the notification, then the channel', 'علامة': 'The', 'بتشرح الإشعار وشكله': 'explains the notification and its look', 'والرقم جنبها بيوريك متضاف في أنهي قنوات': 'and the number next to it shows which channels it\'s in',
    'الإشعار اللي': 'A notification that\'s', 'بعد ما تخلّص دوس': 'When you\'re done, press', 'بيبعت للقناة مثال من كل إشعار فيها': 'sends the channel an example of each of its notifications', 'فتح الأصلي': 'Open original',
    'من أول ما اشتغل': 'Since launch', 'نسبة الضغطات للظهور — الكويس من 2% لفوق': 'Clicks per impression — good is 2% or more', 'تكلفة الضغطة — الكويس من جنيه لجنيه ونص': 'Cost per click — good is EGP 1 to 1.5', 'تكلفة كل 1000 ظهور — الكويس 150 لـ 200 جنيه': 'Cost per 1,000 impressions — good is EGP 150 to 200', 'في اللوحة': 'in the panel', 'التقرير اليومي': 'Daily report', 'تحليل Claude': 'Claude analysis',
    'ملف الإكسيل مع التقرير اليومي': 'Excel file with the daily report', 'ملف الأوردرات': 'Orders file', 'القرارات والموافقات': 'Decisions & approvals', 'بزرار موافقة': 'with approve button',
    'صور جديدة مستنية موافقتك': 'New images awaiting your approval', 'صفحات Shopify': 'Shopify pages', 'اتعملت': 'created', 'مستنية موافقة': 'awaiting approval',
    'النشر والإعلانات': 'Publishing & ads', 'النشر': 'Publishing', 'خطوات النشر والكريتفات': 'Publishing steps & creatives', 'بدأت': 'Started',
    'تم الإعلان X من N': 'Ad X of N done', 'الملخص': 'Summary', 'وقف خسران': 'Loser paused', 'ملخص الخسرانين': 'Losers summary',
    'ملخص مراجعة الخسرانين': 'Losers review summary', 'بوستات الصفحة': 'Page posts', 'نشر البوستات على صفحة الفيس': 'Posts published on the Facebook page', 'التنبيهات': 'Alerts',
    'كل أوردر Shopify بيتسجل فاتورة هناك لوحده': 'Every Shopify order is registered there as an invoice automatically', 'الرصيد الإعلاني': 'Ad balance', 'رصيد Claude': 'Claude credit', 'الستوك': 'Stock',
    'صنف قرب يخلص من الستوك': 'Item running low in stock', 'السيستم': 'System', 'تنبيهات السيستم': 'System alerts', 'restart قطع نشر': 'restart interrupted publishing',
    'التحديثات': 'Updates', 'تحديثات اللوحة': 'Panel updates', 'بدأ': 'started', 'خلص وكان عبارة عن إيه': 'finished and what changed',
    'التحديث بينزل أوتوماتيك من GitHub': 'Updates deploy automatically from GitHub', 'الأوردرات': 'Orders', 'ملف الأوردرات الجديدة': 'New orders file', 'تسجيل الأوردرات في Stores Empire': 'registering orders in Stores Empire',
    'خطوات النشر': 'publishing steps', 'الخسرانين': 'losers', 'التقرير اليومي وملف الإكسيل': 'daily report and Excel file', 'التنبيهات والأخطاء': 'Alerts & errors',
    'وأي تنبيه أوبريشن جاي': 'and any upcoming operations alert', 'الصور المستنية موافقتك': 'images awaiting your approval', 'الإعلانات المرفوضة': 'rejected ads', 'قرارات الـ {n} ساعة': '{n}-hour decisions',
    'السحب كل ساعة': 'Hourly spend', 'تقرير آخر اليوم': 'End-of-day report', 'رصيد Claude / Gemini': 'Claude / Gemini credit', 'لسه مسجلش': 'Not checked in yet',
    'شغل يوم الإجازة': 'Worked on day off', 'شغل': 'Work', 'مرتبات': 'Salaries', '{n} ساعة ناقصة/غياب': '{n} missing hours/absence',
    'موظف {n}': 'Employee {n}', 'قيمة الشراء': 'Purchase value', 'أقصى مدة {n} يوم': 'Maximum period is {n} days', 'الفحص قبل النشر وقع': 'Pre-publish check failed',
    'كتير': 'too many', 'اكتب بداية ونهاية بس': 'Enter a start and end only', 'محتاج وقت بداية': 'Start time is required', 'مفيش وصف للحقول': 'No field description',
    'وقت النهاية لازم يكون بعد وقت البداية': 'End time must be after start time', 'النشر مبدأش': 'Publishing didn\'t start', 'مش فاهم': 'Not understood', 'الأرقام اتحدّثت': 'Numbers updated',
    'بدأ الشغل': 'Work started', 'بدأ النشر': 'Publishing started', 'ممكن يكون رفض المشهد': 'it may have refused the scene', 'قناة Online Store مش موجودة في المتجر': 'The Online Store channel doesn\'t exist in the store',
    'اختيار': 'option', 'غلط': 'wrong', 'اكتب عدد القطع اللي اتسلّمت': 'Enter the number of delivered pieces', 'الأوردر مفيهوش رقم تليفون': 'The order has no phone number',
    'الأوردر مفيهوش عنوان': 'The order has no address', 'الأوردر مفيهوش منتجات': 'The order has no products', 'الشحنة مش موجودة على بوسطة': 'The shipment doesn\'t exist on Bosta', 'الكاروسيل محتاج صورتين على الأقل': 'A carousel needs at least two images',
    'المراجعة شغالة بالفعل': 'The review is already running', 'الملف مش xlsx سليم': 'The file isn\'t a valid xlsx', 'المهمة دي شغالة دلوقتي بالفعل': 'This task is already running', 'بوسطة مرجعتش رقم تتبع': 'Bosta didn\'t return a tracking number',
    'بيانات Shopify ناقصة': 'Shopify details are missing', 'الستور': 'Store', 'بيانات فيسبوك ناقصة': 'Facebook details are missing', 'التوكن': 'Token',
    'الحساب الإعلاني': 'Ad account', 'البيدج': 'Page', 'توكن تليجرام مش متسجل': 'Telegram token isn\'t set', 'جروب المتابعة مش متسجل': 'The follow-up group isn\'t registered',
    'حط رقم القناة الأول': 'Enter the channel number first', 'بيبدأ بـ -{n}': 'starts with -{n}', 'أو وصّل Shopify من الإعدادات والسيستم هيعمل الصفحة لوحده': 'or connect Shopify in Settings and the system will create the page itself', 'قناة مش معروفة': 'Unknown channel',
    'قيمة Advantage': 'Advantage value', 'قيمة الوزن غلط': 'Invalid weight value', 'لينك المنتج لازم يبدأ بـ https': 'The product link must start with https', 'مسار مش مسموح': 'Path not allowed',
    'مفيش صور اترفعت': 'No images were uploaded', 'مفيش صور للفيديو': 'No images for the video', 'مفيش مفتاح Claude': 'No Claude key', 'مقاس ولون': 'size and color',
    'مش لاقيه في Stores Empire': 'not found in Stores Empire', 'هدف إعلان غير معروف': 'Unknown ad objective', 'وضع غير معروف': 'Unknown mode', 'ملوش تكلفة قطعة في اللوحة': 'has no unit cost in the panel',
    'مفيهوش سعر صحيح': 'has no valid price', 'مفيهوش صور': 'has no images', 'مفيهوش صور أساسية': 'has no main images', 'هدفه موقع Shopify بس مفيش لينك منتج صحيح': 'targets the Shopify website but has no valid product link',
    'هدفه موقع Shopify بس مفيش لينك منتج ولا Shopify متوصل': 'targets the Shopify website but has no product link and Shopify isn\'t connected', 'الأوردر ده حالته': 'This order\'s status is', 'مش هسجله تاني': 'won\'t register it again', 'ضيفه في': 'add it in',
    'مش موجودة في مناطق Stores Empire': 'isn\'t in Stores Empire areas', 'ضيفها أو اكتبها في': 'add it or write it in', 'الموقع مغيّرش حالة {n}': 'The site didn\'t change the status of {n}', 'بعد {n} محاولات الصورة لسه ناقصها': 'after {n} attempts the image is still missing',
    'بوسطة': 'Bosta', 'في بوسطة': 'on Bosta', 'اعمل الشحنة من داشبورد بوسطة وحط رقم التتبع هنا': 'Create the shipment from the Bosta dashboard and put the tracking number here', 'اتسحب {n} طلب من Shopify': 'Pulled {n} orders from Shopify',
    'حملة الموقع': 'Website campaign', 'حملة الرسايل': 'Messages campaign', 'وقف جماعي من': 'Bulk pause from', '{n} مجموعة إعلانية': '{n} ad sets',
    'للأدمن بس': 'Admins only', 'الموافقة للأدمن بس': 'Approval is for admins only', 'سحب الأرقام': 'Sync numbers', 'لم يتم الرد': 'No answer', '{n} شغال': '{n} live', 'الفرع': 'Branch', 'كل الفروع': 'All branches', 'فرع {n}': 'Branch {n}', 'مفيش منتجات في الفرع ده': 'No products in this branch', 'الشغالة': 'Live', 'الواقفة': 'Paused', 'الشغالة والواقفة': 'Live & paused', 'شغالة': 'Live', 'واقفة': 'Paused', 'مفيش حملات شغالة في الفرع ده': 'No live campaigns in this branch', 'مفيش حملات واقفة في الفرع ده': 'No paused campaigns in this branch', 'مفيش حملات في الفرع ده': 'No campaigns in this branch', 'الحساب كله': 'Whole account', 'إعلان شغال': 'live ads', 'فلتر الفرع': 'Branch filter', '{n} نتيجة': '{n} results', 'تتشال من صفحة المنتج على Shopify': "it'll be removed from the product page on Shopify", 'الرسايل': 'Messages', 'الربح لو اتسلّم {n}%': 'Profit if {n}% delivered', 'اختار عشان توقفه مع غيره': 'Select to pause it with others', '{n} ساعة': '{n} h',
  };

  // ═══════════ المحرك ═══════════
  var AR = /[؀-ۿ]/;
  var AR_DIGITS = /[٠-٩]/;
  // رقم أو تاريخ أو وقت (2026-12-08 · 10:30 · 2/12) بيتعامل كرقم واحد {n}
  var NUM = /[0-9٠-٩](?:[0-9٠-٩.,٬٫]|[:\-\/](?=[0-9٠-٩]))*/g;
  // نفس الفواصل اللي اتعمل بيها القاموس (scripts: work/extract.py)
  var SEP = /(\s*(?:[·—|:،؛\n\(\)\[\]«»"“”…!?؟+=×÷−✓✕✔✗]|\s-\s|\s\/\s|\.\s|\.$|[\u{1F000}-\u{1FFFF}←-⇿⌀-⏿■-➿⟰-⟿⬀-⯿️]+)\s*)/u;
  var SEP_FULL = new RegExp('^' + SEP.source + '$', 'u');
  var PUNCT = { '،': ',', '؛': ';', '؟': '?', '«': '“', '»': '”', '٫': '.', '٬': ',', '←': '→' };
  var MISSING = window.HX_MISSING = new Set();
  var cache = new Map();
  var KEYS = Object.keys(D).sort(function (a, b) { return b.length - a.length; });

  function latin(s) { return s.replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); }).replace(/٫/g, '.').replace(/٬/g, ','); }
  function fill(tpl, nums) { var i = 0; return tpl.replace(/\{n\}/g, function () { return nums[i++] != null ? latin(nums[i - 1]) : ''; }); }

  // ترجمة جزء واحد (من غير فواصل)
  function seg(core, depth) {
    var nums = core.match(NUM) || [];
    var key = core.replace(NUM, '{n}');
    if (D[key] != null) return fill(D[key], nums);
    // رقم في الأول أو الآخر (زي «12 أوردر») والباقي في القاموس
    var m = key.match(/^((?:\{n\}\s*)+)?(.*?)((?:\s*\{n\})+)?$/);
    if (m && (m[1] || m[3]) && D[m[2]] != null) {
      var pre = (m[1] || '').match(/\{n\}/g) || [], post = (m[3] || '').match(/\{n\}/g) || [];
      var mid = D[m[2]];
      var midN = (m[2].match(/\{n\}/g) || []).length;
      var out = fill((m[1] || ''), nums.slice(0, pre.length)) + fill(mid, nums.slice(pre.length, pre.length + midN)) + fill((m[3] || ''), nums.slice(pre.length + midN));
      return out;
    }
    if (depth > 3) return null;
    // جملة معروفة في الأول أو الآخر + بيانات (اسم منتج مثلاً)
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i];
      if (k.length < 4 || k.indexOf('{n}') >= 0) continue;
      if (core.length > k.length && core.indexOf(k + ' ') === 0) {
        var rest = core.slice(k.length + 1);
        return D[k] + ' ' + (seg(rest, depth + 1) || rest);
      }
      if (core.length > k.length && core.slice(-(k.length + 1)) === ' ' + k) {
        var head = core.slice(0, core.length - k.length - 1);
        return (seg(head, depth + 1) || head) + ' ' + D[k];
      }
    }
    return null;
  }

  function tr(text) {
    if (!AR.test(text)) return AR_DIGITS.test(text) || text.indexOf('←') >= 0 ? latin(text).replace(/←/g, '→') : null;
    if (cache.has(text)) return cache.get(text);
    var parts = text.split(SEP), changed = false, seenWord = false, startOfNode = !/^\s/.test(text);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) continue;
      if (SEP_FULL.test(p)) { var q = p.replace(/[،؛؟«»←]/g, function (c) { return PUNCT[c]; }); if (q !== p) { parts[i] = q; changed = true; } continue; }
      if (!AR.test(p)) { if (/\S/.test(p)) seenWord = true; if (AR_DIGITS.test(p)) { parts[i] = latin(p); changed = true; } continue; }
      var lead = p.match(/^\s*/)[0], trail = p.match(/\s*$/)[0], core = p.trim();
      var t = seg(core, 0);
      if (t != null) {
        // أول حرف كابيتال في أول الجملة
        var prev = i > 0 ? parts[i - 1] : '';
        if ((!seenWord && startOfNode) || (/[.!?؟\n:]\s*$/.test(prev) && i > 1)) t = t.charAt(0).toUpperCase() + t.slice(1);
        parts[i] = lead + t + trail; changed = true;
      }
      else if (core.length < 120) MISSING.add(core.replace(NUM, '{n}'));
      seenWord = true;
    }
    var res = changed ? parts.join('') : null;
    if (cache.size > 5000) cache.clear();
    cache.set(text, res);
    return res;
  }
  window.HX_T = function (s) { var r = tr(String(s == null ? '' : s)); return r == null ? s : r; };

  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1, NOSCRIPT: 1 };
  var ATTRS = ['placeholder', 'title', 'aria-label', 'data-tip'];
  function skipped(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (SKIP[e.tagName] || e.getAttribute('translate') === 'no' || e.isContentEditable || (e.classList && (e.classList.contains('notranslate') || e.classList.contains('tg-chat')))) return true;
    }
    return false;
  }
  function doText(n) {
    var p = n.parentElement;
    if (!p || skipped(p)) return;
    // <option> من غير value: نثبّت القيمة العربي قبل ما نغيّر النص
    if (p.tagName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', p.textContent);
    var r = tr(n.data);
    if (r != null && r !== n.data) n.data = r;
  }
  function doAttrs(el) {
    if (skipped(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i]);
      if (v && AR.test(v)) { var r = tr(v); if (r != null) el.setAttribute(ATTRS[i], r); }
    }
    if ((el.type === 'button' || el.type === 'submit') && el.tagName === 'INPUT' && AR.test(el.value)) { var rv = tr(el.value); if (rv != null) el.value = rv; }
  }
  function walk(node) {
    if (node.nodeType === 3) { doText(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1) { if (skipped(node)) return; doAttrs(node); }
    var tw = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) doText(n);
      else if (SKIP[n.tagName]) continue;
      else doAttrs(n);
    }
  }

  var mo = new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]); }
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  function boot() {
    walk(document.body);
    var t = tr(document.title); if (t) document.title = t;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  // عنوان الصفحة بيتغيّر من الكود مع كل تاب
  var titleEl = document.querySelector('title');
  if (titleEl) new MutationObserver(function () { var r = tr(document.title); if (r && r !== document.title) document.title = r; }).observe(titleEl, { childList: true, characterData: true, subtree: true });
  else document.addEventListener('DOMContentLoaded', function () { var te = document.querySelector('title'); if (te) new MutationObserver(function () { var r = tr(document.title); if (r && r !== document.title) document.title = r; }).observe(te, { childList: true, characterData: true, subtree: true }); });

  // نوافذ المتصفح نفسها
  ['alert', 'confirm', 'prompt'].forEach(function (f) {
    var orig = window[f];
    if (typeof orig !== 'function') return;
    window[f] = function (msg) { var a = Array.prototype.slice.call(arguments); a[0] = window.HX_T(msg); return orig.apply(window, a); };
  });
})();
