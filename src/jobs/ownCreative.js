// كريتف جاهز من صاحب المشروع: صورة (أو أكتر) بيرفعها ← تتحول كريتف ← تتنشر إعلان بميزانية المنتج على طول
// من غير ما Gemini يعمل صور جديدة. لو مكتبش عنوان/نص الإعلان، Claude بيكتبهم من الصورة وبيانات المنتج.
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');
const claude = require('../clients/claude');
const { cairoDate, withLock } = require('./util');

async function writeText(product, file) {
  const mime = /\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg';
  const data = fs.readFileSync(path.join(DATA_DIR, 'media', 'creatives', file)).toString('base64');
  const web = product.ad_goal === 'website';
  const out = await claude.ask({
    system: 'انت كاتب إعلانات فيسبوك للسوق المصري. اكتب بالعامية المصرية. رد JSON بس.',
    maxTokens: 800,
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mime, data } },
      { type: 'text', text: `ده كريتف جاهز لمنتج «${product.name}» — السعر ${product.price} ج${product.offer ? ' — العرض: ' + product.offer : ''}${product.description ? '\nالوصف: ' + product.description : ''}${product.colors ? '\nالألوان: ' + product.colors : ''}
اكتب لإعلان فيسبوك:
- headline: عنوان قصير (أقل من 40 حرف)
- post_text: نص البوست (3-5 سطور، إيموجي خفيف، الدفع عند الاستلام، ${web ? 'ودعوة «اطلب دلوقتي من الموقع»' : 'ودعوة «ابعتلنا رسالة»'})
- angle: الزاوية في كلمتين
{"headline":"…","post_text":"…","angle":"…"}` },
    ] }],
  });
  return claude.extractJson(out);
}

// files = أسماء الملفات اللي اتحفظت في media/creatives
async function addOwn(productId, files, { headline, post_text, budget, publish = true } = {}) {
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!product) throw new Error('المنتج مش موجود');
  if (!files.length) throw new Error('مفيش صور اترفعت');
  const ids = [];
  for (const f of files) {
    let t = { headline, post_text, angle: 'كريتف جاهز' };
    if (!headline || !post_text) {
      try { const w = await writeText(product, f); t = { headline: headline || w.headline, post_text: post_text || w.post_text, angle: 'جاهز · ' + (w.angle || '') }; }
      catch (e) { log('warn', `كريتف جاهز «${product.name}»: Claude مكتبش النص (${e.message}) — هستخدم اسم المنتج`); t = { headline: headline || product.name, post_text: post_text || `${product.name}\n${product.price} ج — الدفع عند الاستلام`, angle: 'كريتف جاهز' }; }
    }
    const r = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal)
      VALUES (?, ?, 'image', ?, ?, ?, ?, ?, ?, ?)`).run(product.id, cairoDate(), t.angle, t.headline, t.post_text, '(كريتف جاهز اترفع من اللوحة)',
      JSON.stringify([f]), Number(budget) || product.budget_per_creative, product.ad_goal === 'website' ? 'website' : 'messages');
    ids.push(r.lastInsertRowid);
  }
  log('info', `«${product.name}»: ${ids.length} كريتف جاهز اتضاف (C${ids.join(', C')})`);
  if (!publish) return { created: ids.length, ids };
  return withLock(`نشر كريتف جاهز «${product.name}»`, async () => {
    // نفس فحص ما قبل النشر (التوكن، البيكسل، الرصيد، لينك المنتج…) — من غير شرط صور المنتج أو Gemini
    const pf = await require('./pipeline').preflight(product.id, { creative: false, shopify: false, ads: true });
    if (pf.errors.length) {
      await require('../clients/telegram').send(`⛔ الكريتف الجاهز لـ «${product.name}» اتحفظ مسودة ومتنشرش:\n• ${pf.errors.join('\n• ')}\n\nبعد ما تصلّح، دوس «🚀 نشر» من غير «كريتف جديد» وهيتنشر.`, { cat: 'publishing' }).catch(() => {});
      return { created: ids.length, ids, error: pf.errors.join(' · ') };
    }
    const r = await require('./generate').publishWithReport(db.prepare('SELECT * FROM products WHERE id=?').get(product.id), ids);
    return { created: ids.length, ids, ...r };
  });
}

module.exports = { addOwn };
