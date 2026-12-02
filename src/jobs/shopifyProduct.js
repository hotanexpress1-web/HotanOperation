// صفحة المنتج على Shopify: السيستم بيعملها كمسودة ← موافقة على تليجرام أو اللوحة ← بتتنشر في المتجر ولينكها بيتحط على المنتج.
const { db, log } = require('../db');
const settings = require('../settings');
const shopify = require('../clients/shopify');
const claude = require('../clients/claude');
const telegram = require('../clients/telegram');
const { publicUrl } = require('./util');

const split = (s) => String(s || '').split(/[-–,،/|\n]+/).map((x) => x.trim()).filter(Boolean);
const toNum = (s) => {
  const t = String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.]/g, '');
  return t ? Number(t) : null;
};
// تاج خانة الوزن: ask-weight (اسأل) / no-weight (متسألش) / ولا حاجة (تلقائي حسب المقاسات)
const weightTag = (p) => (String(p.ask_weight) === '1' ? 'ask-weight' : String(p.ask_weight) === '0' ? 'no-weight' : null);
const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function writeDescription(p) {
  try {
    const html = await claude.ask({
      maxTokens: 1200,
      system: 'انت كاتب صفحات منتجات لمتجر ملابس مصري. بترجّع HTML بسيط بس (p و ul و li و strong) من غير أي كلام قبله أو بعده.',
      messages: [{ role: 'user', content: `اكتب وصف صفحة منتج بالعامية المصرية الخفيفة، مقنع ومختصر، ومن غير أي معلومة مش موجودة هنا:
الاسم: ${p.name}
الوصف: ${p.description || '-'}
العرض: ${p.offer || '-'}
المقاسات: ${p.sizes || '-'}   الألوان: ${p.colors || '-'}
${settings.get('brand_notes') ? 'ملاحظات البراند: ' + settings.get('brand_notes') : ''}
فقرة قصيرة + نقط بالمميزات + سطر عن الدفع عند الاستلام لو مذكور في ملاحظات البراند.` }],
    });
    const m = html.match(/<[a-z][\s\S]*>/i);
    if (m) return m[0];
  } catch (e) { log('warn', 'وصف Shopify: ' + e.message); }
  return `<p>${esc(p.description || p.name)}</p>`;
}

// بيعمل المسودة ويبعت طلب موافقة. لو فيه مسودة مستنية بالفعل مبيعملش تاني.
// opts.imageUrls → صور الصفحة (مثلاً صور الكريتف)، opts.autoPublish → تتنشر على طول من غير موافقة (زرار «نشر» هو الموافقة)
async function createForProduct(productId, opts = {}) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p) throw new Error('المنتج مش موجود');
  if (p.shopify_status === 'pending') return { pending: true };
  if (p.shopify_status === 'active' && p.shop_url) return { active: true, url: p.shop_url };
  const imgs = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 10').all(p.id);
  if (!imgs.length && !(opts.imageUrls || []).length) throw new Error(`«${p.name}» مفيهوش صور — ارفع الصور الأول`);
  const imageUrls = [...(opts.imageUrls || []), ...imgs.map((i) => publicUrl('products/' + i.file))].slice(0, 15);
  const price = toNum(p.price);
  if (!price) throw new Error(`«${p.name}» مفيهوش سعر صحيح`);

  const sizes = split(p.sizes), colors = split(p.colors);
  const created = await shopify.createDraftProduct({
    title: p.name,
    descriptionHtml: await writeDescription(p),
    vendor: settings.get('brand_name'),
    productType: 'ملابس',
    tags: ['hotan-ads', weightTag(p)].filter(Boolean),
    imageUrls,
    sizes, colors, price, compareAtPrice: toNum(p.old_price),
  });
  db.prepare("UPDATE products SET shopify_product_id=?, shopify_status='pending' WHERE id=?").run(created.id, p.id);
  log('info', `Shopify: مسودة «${p.name}» اتعملت (${created.variants} نوع) — مستنية موافقة`);

  if (opts.autoPublish) {
    const msg = await approve(p.id);
    const url = db.prepare('SELECT shop_url FROM products WHERE id=?').get(p.id).shop_url;
    await telegram.sendPhoto(imageUrls[0], `🛒 صفحة Shopify اتعملت واتنشرت — «${p.name}»\n💰 ${price} ج${p.old_price ? ` (بدل ${toNum(p.old_price)})` : ''} · ${created.variants} نوع · ${imageUrls.length} صورة\n🔗 ${url}`).catch(() => telegram.send(msg).catch(() => {}));
    return { active: true, url };
  }
  const numericId = created.id.split('/').pop();
  const admin = `https://admin.shopify.com/store/${shopify.cfg().store.replace('.myshopify.com', '')}/products/${numericId}`;
  await telegram.sendPhoto(imageUrls[0],
    `🛒 صفحة جديدة على Shopify — «${p.name}»\n💰 ${price} ج${p.old_price ? ` (بدل ${toNum(p.old_price)})` : ''}\n📏 ${sizes.join(' · ') || 'من غير مقاس'}\n🎨 ${colors.join(' · ') || 'من غير لون'}\n⚖️ الوزن: ${weightTag(p) === 'ask-weight' ? 'هيتطلب من العميل' : weightTag(p) === 'no-weight' ? 'مش هيتطلب' : sizes.length ? 'هيتطلب (فيه مقاسات)' : 'مش هيتطلب'}\n🖼 ${imgs.length} صورة · ${created.variants} نوع\n\nلسه مسودة ومش ظاهرة في المتجر. راجعها:\n${admin}\n\nأنشرها في المتجر وأبدأ الإعلانات عليها؟`,
    { reply_markup: { inline_keyboard: [[{ text: '✅ انشرها', callback_data: `shp:${p.id}:yes` }, { text: '❌ لأ', callback_data: `shp:${p.id}:no` }]] } },
  ).catch((e) => log('error', 'تليجرام: ' + e.message));
  return { pending: true, admin };
}

async function approve(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p || p.shopify_status !== 'pending' || !p.shopify_product_id) return 'مفيش صفحة مستنية موافقة للمنتج ده';
  const url = await shopify.publishProduct(p.shopify_product_id);
  db.prepare("UPDATE products SET shopify_status='active', shop_url=?, ad_goal='website' WHERE id=?").run(url, p.id);
  log('info', `Shopify: «${p.name}» اتنشر — ${url}`);
  return `✅ «${p.name}» اتنشر في المتجر:\n${url}\n\nالإعلانات الجاية هتودّي على الصفحة دي.${settings.get('meta_pixel_id') ? '' : '\n⚠️ مفيش بيكسل في الإعدادات — الإعلانات هتبقى Traffic مش Conversion.'}`;
}

async function reject(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p || p.shopify_status !== 'pending') return 'مفيش صفحة مستنية موافقة';
  await shopify.deleteProduct(p.shopify_product_id).catch((e) => log('warn', 'مسح المسودة: ' + e.message));
  db.prepare("UPDATE products SET shopify_status='rejected', shopify_product_id=NULL WHERE id=?").run(p.id);
  return `🗑 المسودة بتاعة «${p.name}» اتمسحت من Shopify.`;
}

// لما تعدّل منتج عنده صفحة على Shopify: الوزن والمقاسات والألوان والسعر بيتحدّثوا هناك
async function syncToShopify(productId, before) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p || !p.shopify_product_id) return null;
  const done = [];
  if (String(before.ask_weight ?? '') !== String(p.ask_weight ?? '')) {
    const t = weightTag(p);
    await shopify.setTags(p.shopify_product_id, t ? [t] : [], ['ask-weight', 'no-weight'].filter((x) => x !== t));
    done.push('الوزن');
  }
  const keys = ['sizes', 'colors', 'price', 'old_price'];
  if (keys.some((k) => String(before[k] ?? '') !== String(p[k] ?? ''))) {
    const n = await shopify.setVariants(p.shopify_product_id, { sizes: split(p.sizes), colors: split(p.colors), price: toNum(p.price), compareAtPrice: toNum(p.old_price) });
    done.push(`المقاسات والألوان والسعر (${n} نوع)`);
  }
  if (done.length) log('info', `Shopify: «${p.name}» اتحدّث — ${done.join('، ')}`);
  return done;
}

// بيضيف صور (صور الكريتف الجديدة) لصفحة موجودة
async function addImages(productId, imageUrls) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p?.shopify_product_id || !imageUrls.length) return 0;
  await shopify.addMedia(p.shopify_product_id, imageUrls, p.name);
  return imageUrls.length;
}

module.exports = { createForProduct, approve, reject, syncToShopify, addImages, toNum, split };
