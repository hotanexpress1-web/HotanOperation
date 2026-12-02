# سجل الإعداد — مدير الإعلانات

> ده سجل بكل خطوة اتعملت في التركيب والإعداد، عشان لو حصل أي حاجة نعرف كنا واقفين فين ونكمّل.
> **ممنوع** يتكتب هنا أي مفتاح أو توكن أو كلمة سر — الريبو Public. المفاتيح متخزنة على السيرفر بس (صفحة الإعدادات في اللوحة).
> لو هتكمّل مع Claude: ارفعله `HANDOFF.md` + الملف ده وقوله «كمّل من سجل الإعداد».

## الحالة دلوقتي

| الجزء | الحالة | ملاحظات |
|---|---|---|
| الكود على GitHub | ✅ | `hotanexpress1-web/HotanOperation` فرع `main` |
| السيرفر | ✅ | DigitalOcean · Frankfurt · Ubuntu 24.04 · 1GB · IP `64.226.107.192` |
| الدومين | ✅ | `ads.hotanoperation.xyz` (Namecheap · A record → IP السيرفر) |
| تركيب البرنامج + HTTPS | ✅ | اللوحة شغالة على https://ads.hotanoperation.xyz |
| التحديث الأوتوماتيك | ✅ | systemd timer `ads-autoupdate` كل دقيقتين + رجوع تلقائي لو النسخة فشلت |
| الأتمتة (الزرار الرئيسي) | ⏸ مقفولة | تفضل مقفولة لحد ما الاختبار يخلص |
| تليجرام | 🟡 جزئي | البوت اتعمل والتوكن اتحفظ. **فاضل:** البوت أدمن في التشانل ← `/id` ← Chat ID ← اختبار |
| Shopify | 🟡 جزئي | تطبيق `Hotan Ads` في Dev Dashboard (scopes كاملة) · الستور `09ic1i-se.myshopify.com` · Client ID و Secret اتحفظوا. **فاضل:** التأكد إن Install اتعمل + اختبار الاتصال |
| فيسبوك (Meta) | 🟡 جزئي | تطبيق `Hotan Ads` اتعمل واتنشر (Published) · System user `hotan-ads` اتعمل (Admin). **فاضل:** Assign assets (التطبيق + الحساب الإعلاني + البيدج) ← Generate token ← رقم الحساب الإعلاني + رقم البيدج ← اختبار |
| Claude (Anthropic) | ⏳ | مفتاح من console.anthropic.com + شحن رصيد |
| Gemini | ⏳ | مفتاح من aistudio.google.com + تفعيل Billing |
| بيكسل فيسبوك | ⏳ اختياري | لو اتحط، إعلانات الموقع بتتحسن على المشتريات بدل الضغطات |
| أول تجربة حقيقية | ⏳ | منتج واحد · كريتف واحد · ميزانية 100 ج · فيديو = لأ |

## الخطوات الجاية بالترتيب
1. فيسبوك: إكمال Assign assets ← Generate token (Never expire، صلاحيات: ads_management, ads_read, pages_manage_ads, pages_manage_posts, pages_read_engagement, pages_show_list, business_management) ← حطه في اللوحة.
2. فيسبوك: رقم الحساب الإعلاني (من غير act_) + رقم البيدج. التأكد إن عملة الحساب EGP.
3. مفاتيح Claude و Gemini.
4. تليجرام: البوت أدمن في التشانل ← `/id` ← Chat ID.
5. «اختبار الاتصال» لازم يطلع ✅ للخمسة (فيسبوك، Claude، Gemini، Shopify، تليجرام).
6. أول منتج للتجربة ← رفع الصور ← «اعمل كريتف دلوقتي» ← مراجعة الإعلان في Ads Manager.
7. بعد نجاح التجربة: تشغيل الأتمتة وباقي المنتجات.

## السجل (الأحدث تحت)

### ٢ ديسمبر ٢٠٢٦
- 14:50 — مراجعة الكود من ملف التسليم. تصليح: أمر التحديث في التوثيق، وكود الخروج في install.sh.
- 14:50 — الريبو الأصلي (mostafacheetos0/hotanoperation) مش متاح، فالكود اترفع على `hotanexpress1-web/HotanOperation`.
- 14:53 — شراء Droplet على DigitalOcean (Frankfurt، Ubuntu 24.04، 1GB).
- 14:56 — Namecheap: A record `ads` → `64.226.107.192`.
- 14:57 — ساعة السيرفر كانت غلط (17 أكتوبر) — اتصلحت بـ `timedatectl set-ntp true`.
- 15:00 — تركيب البرنامج بـ install.sh — اللوحة اشتغلت على HTTPS.
- 15:12 — إضافة Shopify: كل منتج يختار هدفه (رسايل أو موقع Shopify)، والطلبات بتتسحب من Shopify وتتربط بالكريتف بالـ UTM.
- 15:16 — تصليح أمر `/id` في تليجرام (كان مبيردش قبل الربط).
- 15:19 — دعم تشانل تليجرام بدل الجروب؛ أزرار الموافقة بتقبل من أدمن التشانل بس.
- 15:21 — تحديث أوتوماتيك من GitHub كل دقيقتين مع رجوع تلقائي.
- 15:22 — تحديث السيرفر يدويًا لآخر مرة — الـ timer اتركّب.
- 15:24 — توكن تليجرام اتحفظ في اللوحة.
- 15:39 — Shopify: تطبيق `Hotan Ads` اتعمل في Dev Dashboard بصلاحيات كاملة (قراءة وكتابة المنتجات والطلبات والمخزون...). الكود حاليًا بيقرا الطلبات بس؛ رفع المنتجات وإدارة المتجر لسه متبنوش.
- 15:43 — Meta: تطبيق `Hotan Ads` اتعمل واتنشر (Privacy policy: صفحة سياسة الخصوصية في المتجر، Category: Business and pages).
- 15:43 — Shopify: Client ID و Client Secret اتحفظوا في اللوحة (الـ Secret اتصلح بعد ما كان متحط مكانه الـ ID).
- 15:45 — Meta: System user `hotan-ads` اتعمل، وأول asset اتربط (فاضل الباقي).
- 15:49 — اختبار الاتصال: Gemini ❌ (المفتاح لسه متسجلش). بداية تسجيل مفتاح Gemini.

## ملاحظات للاسترجاع
- **لو السيرفر وقع أو اتمسح:** اعمل Droplet جديد بنفس المواصفات ← غيّر الـ A record للـ IP الجديد ← من الـ Console:
  `git clone https://github.com/hotanexpress1-web/HotanOperation.git /opt/src-ads && cd /opt/src-ads && sudo bash deploy/install.sh ads.hotanoperation.xyz`
  وبعدها حط المفاتيح تاني من الإعدادات (المفاتيح مش في GitHub).
- **البيانات** (المنتجات، الصور، الكريتفات، الأرقام، الإعدادات) موجودة على السيرفر في `/opt/ads-manager/data` و `/opt/ads-manager/.env` — مش في GitHub. يُنصح بتفعيل **Backups** من DigitalOcean على الـ Droplet.
- **لو تحديث بوّظ حاجة:** السيرفر بيرجع للنسخة القديمة لوحده. تشوف اللي حصل: `journalctl -u ads-autoupdate -n 30`.
