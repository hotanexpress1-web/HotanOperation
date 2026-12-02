// زرار «🚀 نشر»: كريتف جديد ← صفحة Shopify بصور الكريتف ← إعلانات Conversion — وتقرير بكل خطوة على تليجرام
const { db, log } = require('../db');
const settings = require('../settings');
const telegram = require('../clients/telegram');
const { generateForProduct, publishWithReport } = require('./generate');
const shopifyProduct = require('./shopifyProduct');
const { withLock, publicUrl } = require('./util');

const hasUrl = (p) => /^https?:\/\//.test(String(p.shop_url || '').trim());

// صفحة Shopify: لو مش موجودة تتعمل وتتنشر بصور الكريتف، لو موجودة صور الكريتف الجديدة تتضاف لها
async function ensurePage(productId, creativeIds, tg) {
  const files = creativeIds.length
    ? db.prepare(`SELECT files FROM creatives WHERE id IN (${creativeIds.map(() => '?').join(',')}) AND kind='image'`).all(...creativeIds)
      .map((r) => JSON.parse(r.files || '[]')[0]).filter(Boolean)
    : [];
  const urls = files.map((f) => publicUrl('creatives/' + f));
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (p.shopify_product_id && hasUrl(p)) {
    if (urls.length) {
      await shopifyProduct.addImages(productId, urls);
      await tg(`🖼 ضفت ${urls.length} صورة من الكريتف الجديد لصفحة «${p.name}» على Shopify\n🔗 ${p.shop_url}`);
    } else {
      await tg(`🛒 صفحة «${p.name}» موجودة بالفعل على Shopify\n🔗 ${p.shop_url}`);
    }
    return p.shop_url;
  }
  // لينك لمنتج موجود أصلاً في المتجر (اتعمل بإيدك) → نربطه بيه بدل ما نعمل صفحة مكررة
  if (!p.shopify_product_id && hasUrl(p)) {
    const ex = await require('../clients/shopify').productByUrl(p.shop_url).catch((e) => { log('warn', 'البحث عن المنتج في Shopify: ' + e.message); return null; });
    if (ex) {
      db.prepare("UPDATE products SET shopify_product_id=?, shopify_status='active' WHERE id=?").run(ex.id, productId);
      if (ex.status !== 'ACTIVE') await tg(`⚠️ صفحة «${ex.title}» على Shopify مش منشورة (${ex.status}) — الإعلانات هتودّي على صفحة مش ظاهرة! انشرها من Shopify.`);
      if (urls.length) await shopifyProduct.addImages(productId, urls);
      await tg(`🔗 ربطت «${p.name}» بالصفحة الموجودة على Shopify (من غير ما أعمل صفحة مكررة)${urls.length ? ` وضفت لها ${urls.length} صورة من الكريتف` : ''}\n🔗 ${p.shop_url}`);
      return p.shop_url;
    }
  }
  if (p.shopify_status === 'pending' && p.shopify_product_id) {
    // مسودة قديمة مستنية — زرار «نشر» يعتبر موافقة
    await shopifyProduct.approve(productId);
    if (urls.length) await shopifyProduct.addImages(productId, urls);
    const url = db.prepare('SELECT shop_url FROM products WHERE id=?').get(productId).shop_url;
    await tg(`🛒 المسودة اللي كانت مستنية اتنشرت — «${p.name}»\n🔗 ${url}`);
    return url;
  }
  const r = await shopifyProduct.createForProduct(productId, { imageUrls: urls, autoPublish: true });
  return r.url;
}

async function run(productId, { creative = true, shopify = true, ads = true } = {}) {
  return withLock(`pipeline_${productId}`, async () => {
    let p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
    if (!p) throw new Error('المنتج مش موجود');
    const tg = (t) => telegram.send(t).catch((e) => log('error', 'تليجرام: ' + e.message));
    const steps = [creative && '🎨 كريتف جديد', shopify && '🛒 صفحة Shopify', ads && (shopify || p.ad_goal === 'website' ? '📣 إعلان Conversion' : '📣 إعلان رسايل')].filter(Boolean);
    if (!steps.length) throw new Error('علّم على خطوة واحدة على الأقل');
    if (shopify && !settings.get('shopify_client_id')) throw new Error('Shopify مش متوصل — حط بياناته في الإعدادات');
    await tg(`🚀 بدأت النشر لـ «${p.name}»\nالخطوات: ${steps.join(' ← ')}`);

    // الصفحة على Shopify بتخلي الإعلانات تودّي على الموقع
    if (shopify && p.ad_goal !== 'website') {
      db.prepare("UPDATE products SET ad_goal='website' WHERE id=?").run(p.id);
      p = db.prepare('SELECT * FROM products WHERE id=?').get(p.id);
    }

    const summary = [];
    try {
      if (creative) {
        const r = await generateForProduct(p, {
          force: true, publish: ads, skipShopifyCheck: shopify,
          onCreated: shopify ? async (ids) => { await ensurePage(p.id, ids, tg); } : null,
        });
        if (r.skipped) summary.push(`🎨 ${r.skipped}`);
        else summary.push(`🎨 ${r.created} كريتف`, ...(ads ? [`📣 ${r.published} من ${r.created} إعلان اتنشر`] : []));
        if (shopify) summary.splice(1, 0, `🛒 ${db.prepare('SELECT shop_url FROM products WHERE id=?').get(p.id).shop_url || 'الصفحة متعملتش'}`);
      } else {
        if (shopify) summary.push(`🛒 ${await ensurePage(p.id, [], tg)}`);
        if (ads) {
          // من غير كريتف جديد: ننشر المسودات الموجودة
          const drafts = db.prepare("SELECT id FROM creatives WHERE product_id=? AND status='draft' ORDER BY id").all(p.id).map((r) => r.id);
          if (!drafts.length) summary.push('📣 مفيش كريتفات مسودة أنشرها — علّم على «كريتف جديد»');
          else {
            if (shopify || p.ad_goal === 'website') db.prepare(`UPDATE creatives SET ad_goal='website' WHERE id IN (${drafts.map(() => '?').join(',')})`).run(...drafts);
            const r = await publishWithReport(db.prepare('SELECT * FROM products WHERE id=?').get(p.id), drafts);
            summary.push(`📣 ${r.published} من ${r.created} إعلان اتنشر`);
          }
        }
      }
    } catch (e) {
      log('error', `النشر «${p.name}»: ${e.message}`);
      await tg(`❌ النشر وقف عند خطأ — «${p.name}»\n${e.message}\n\nاللي اتعمل قبل الخطأ محفوظ (الكريتفات اللي اتعملت تلاقيها مسودة في كارت المنتج).`);
      return { error: e.message };
    }
    const pixel = settings.get('meta_pixel_id');
    await tg(`🏁 خلص النشر — «${p.name}»\n${summary.join('\n')}${ads && (shopify || p.ad_goal === 'website') && !pixel ? '\n⚠️ مفيش بيكسل — الإعلانات اتعملت Traffic مش Conversion' : ''}`);
    return { ok: true, summary };
  });
}

module.exports = { run };
