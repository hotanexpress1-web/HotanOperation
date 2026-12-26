// ───── ملفات الصفحة (JS / CSS) بتتحفظ على الجهاز ─────
// كل ملف بياخد ?v=<بصمة محتواه> جوه الـ HTML. البصمة بتتغير لوحدها مع أي تحديث (التحديث بيعيد تشغيل السيرفر)،
// فالمتصفح بيحفظ الملف سنة كاملة ومبيسألش عليه تاني، وأي تحديث بيظهر على طول لأن الـ HTML بيشاور على بصمة جديدة.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUB = path.join(__dirname, '..', 'public');
const ASSETS = /\b(app\.js|bank\.js|upload\.js|i18n\.js|style\.css|op\.js|invoices\.js|confirm\.js|print\.js|follow\.js|finance\.js|op\.css)\b/;
const hashes = new Map();
function hashOf(file) {
  if (!hashes.has(file)) {
    try { hashes.set(file, crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 10)); } catch { hashes.set(file, ''); }
  }
  return hashes.get(file);
}
// نسخة اللوحة كلها (بتتحط في الـ Service Worker علشان كاشه القديم يتمسح مع أي تحديث)
const version = () => hashOf(path.join(PUB, 'index.html')) + hashOf(path.join(PUB, 'ops', 'index.html')) + hashOf(path.join(PUB, 'sw.js'));

const pages = new Map();
// dir = فولدر الصفحة. الملف بيدور عليه جنبها الأول، ولو مش موجود في public/
function page(file) {
  if (pages.has(file)) return pages.get(file);
  const dir = path.dirname(file);
  const html = fs.readFileSync(file, 'utf8').replace(/((?:src|href|content|data-src)=")(\/?)([\w.-]+)(")/g, (m, a, slash, name, b) => {
    if (!ASSETS.test(name) || name.includes('?')) return m;
    const f = fs.existsSync(path.join(dir, name)) ? path.join(dir, name) : path.join(PUB, name);
    const h = hashOf(f);
    return h ? `${a}${slash}${name}?v=${h}${b}` : m;
  });
  pages.set(file, html);
  return html;
}
function sendPage(res, file) {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(page(file));
}
// للـ express.static: الملف اللي معاه ?v= يتحفظ سنة، غير كده المتصفح يسأل كل مرة
function cacheHeaders(res, f) {
  if (!/\.(html|js|css)$/.test(f)) return;
  res.setHeader('Cache-Control', res.req?.query?.v ? 'public, max-age=31536000, immutable' : 'no-cache');
}
function sendAsset(req, res, file) {
  res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.sendFile(file);
}
// الـ Service Worker نفسه: لازم المتصفح يسأل عليه كل مرة، وبنحط فيه نسخة اللوحة
let swText = null;
function sendSw(res, scope) {
  if (swText == null) swText = fs.readFileSync(path.join(PUB, 'sw.js'), 'utf8').replace('__VERSION__', version());
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', scope || '/');
  res.type('application/javascript').send(swText);
}

module.exports = { PUB, sendPage, cacheHeaders, sendAsset, sendSw };
