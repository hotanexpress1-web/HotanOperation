# مدير الإعلانات (Claude Ads Manager)

لوحة تحكم + أتمتة إعلانات فيسبوك:
- كل يوم: Claude يكتب أفكار وبوستات، Gemini يعمل الصور، والسيستم ينشرها إعلانات (كل كريتف ad set بميزانيته الثابتة).
- كل 24 ساعة: تقرير تحليل على تليجرام.
- كل 48 ساعة: قرار (إيقاف / تشغيل / ميزانية) بزرار ✅ نفّذ / ❌ لأ على تليجرام.
- لكل منتج هدف: 💬 رسايل أو 🛒 موقع Shopify (والطلبات بتتسحب من Shopify وتتربط بالكريتف بالـ UTM).
- لكل منتج 3 أوضاع: 🟢 نشط · 🟡 تحليل بس · 🔴 مقفول.

## التثبيت على السيرفر (Ubuntu)
    git clone https://github.com/hotanexpress1-web/HotanOperation.git /opt/src-ads && cd /opt/src-ads
    sudo bash deploy/install.sh ads.yourdomain.com

بعدها افتح الدومين، ادخل بكلمة السر اللي ظهرت، وحط المفاتيح من صفحة الإعدادات.

## التحديث
    cd /opt/src-ads && sudo git pull && sudo bash deploy/install.sh ads.yourdomain.com
(مش بيمسح الإعدادات ولا البيانات ولا كلمة السر)

## أوامر تليجرام
/report تقرير دلوقتي · /decide قرار دلوقتي · /status الحالة · /id رقم الجروب
