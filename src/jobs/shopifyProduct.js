// صفحة المنتج على Shopify: السيستم بيعملها كمسودة ← موافقة على تليجرام أو اللوحة ← بتتنشر في المتجر ولينكها بيتحط على المنتج.
const { db, log } = require('../db');
const settings = require('../settings');
const shopify = require('../clients/shopify');
const { accOf, SHOP_TYPES } = require('../clients/meta');
const claude = require('../clients/claude');
const telegram = require('../clients/telegram');
const { publicUrl } = require('./util');
const offers = require('../offers');

const split = (s) => String(s || '').split(/[-–,،/|\n]+/).map((x) => x.trim()).filter(Boolean);
const toNum = (s) => {
  const t = String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d.]/g, '');
  return t ? Number(t) : null;
};
// تاج خانة الوزن: ask-weight (اسأل) / no-weight (متسألش) / ولا حاجة (تلقائي حسب المقاسات)
const weightTag = (p) => (String(p.ask_weight) === '1' ? 'ask-weight' : String(p.ask_weight) === '0' ? 'no-weight' : null);
const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// بلوك العروض اللي بيظهر فوق الوصف في صفحة المنتج
function offersHtml(p) {
  const list = offers.list(p.qty_offers);
  if (!list.length) return '';
  const unit = toNum(p.price);
  const name = (q) => (q === 1 ? 'قطعة واحدة' : q === 2 ? 'قطعتين' : q + ' قطع');
  const rows = [unit && !list.some((o) => o.qty === 1) ? `<li>قطعة واحدة: <strong>${unit} ج</strong></li>` : '',
    ...list.map((o) => `<li>${name(o.qty)}: <strong>${o.total} ج</strong>${o.qty > 1 ? ` (القطعة بـ ${offers.per(o)} ج)` : ''}</li>`)].join('');
  return `<div class="hotan-offers" style="border:2px dashed #e0a800;border-radius:10px;padding:10px 14px;margin:0 0 14px"><p style="margin:0 0 6px"><strong>🔥 عروض الكمية — الخصم بيتحسب لوحده في السلة</strong></p><ul style="margin:0">${rows}</ul></div>`;
}

// يعمل/يحدّث خصومات الكمية وبلوك العروض على Shopify
async function syncOffers(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p?.shopify_product_id) return null;
  const list = offers.list(p.qty_offers);
  const ids = await shopify.setQtyDiscounts(p.shopify_product_id, p.name, toNum(p.price), list, offers.list(p.shopify_discount_ids));
  db.prepare('UPDATE products SET shopify_discount_ids=? WHERE id=?').run(JSON.stringify(ids), p.id);
  await shopify.setOffersBlock(p.shopify_product_id, offersHtml(p));
  return ids.length;
}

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
${offers.list(p.qty_offers).length ? 'عروض الكمية: ' + offers.describe(offers.list(p.qty_offers), toNum(p.price)) + ' (متكتبهاش — هتظهر في بلوك لوحدها)' : ''}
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
  const shop = shopMedia(p, db.prepare('SELECT id, file FROM shop_images WHERE product_id=? ORDER BY id LIMIT 15').all(p.id));
  if (!imgs.length && !shop.length && !(opts.imageUrls || []).length && !(opts.creativeIds || []).length) throw new Error(`«${p.name}» مفيهوش صور لصفحة Shopify — ارفعها في «🛒 صور صفحة Shopify» في كارت المنتج`);
  // opts.creativeIds → صور الكريتف (كل صورة عليها علامة [C123] عشان تتمسح لوحدها بعدين)
  const cm = creativeMedia(p, opts.creativeIds || []);
  // «صوري بس»: كريتف الصورة نسخة من صورة المنتج (own_…) — منحطّهاش مرتين
  // صور صفحة Shopify الأول (اللي اخترتها للصفحة)، وبعدها صور الكريتف وصور المنتج
  const imageUrls = [...shop, ...cm.media, ...(opts.imageUrls || []), ...imgs.filter((i) => !cm.files.includes('own_' + i.file)).map((i) => publicUrl('products/' + i.file))].slice(0, 15);
  if (!imageUrls.length) throw new Error(`«${p.name}» مفيهوش صور لصفحة Shopify — ارفعها في «🛒 صور صفحة Shopify» في كارت المنتج`);
  const firstUrl = typeof imageUrls[0] === 'string' ? imageUrls[0] : imageUrls[0].url;
  const price = toNum(p.price);
  if (!price) throw new Error(`«${p.name}» مفيهوش سعر صحيح`);

  const sizes = split(p.sizes), colors = split(p.colors);
  const created = await shopify.createDraftProduct({
    title: p.name,
    descriptionHtml: (offersHtml(p) ? `<!--offers-->${offersHtml(p)}<!--/offers-->` : '') + await writeDescription(p),
    vendor: settings.get('brand_name'),
    productType: SHOP_TYPES[accOf(p)], // بيكسل المنتجات وبيكسل الأثاث بيتتبعوا النوع بتاعهم بس
    tags: ['hotan-ads', weightTag(p)].filter(Boolean),
    imageUrls,
    sizes, colors, price, compareAtPrice: toNum(p.old_price),
  });
  db.prepare("UPDATE products SET shopify_product_id=?, shopify_status='pending' WHERE id=?").run(created.id, p.id);
  markOnShopify(cm.ids.filter((_, i) => shop.length + i < 15));
  for (const s of shop) markShopImage(s.id, 1);
  log('info', `Shopify: مسودة «${p.name}» اتعملت (${created.variants} نوع) — مستنية موافقة`);

  if (opts.autoPublish) {
    const msg = await approve(p.id);
    const url = db.prepare('SELECT shop_url FROM products WHERE id=?').get(p.id).shop_url;
    await telegram.sendPhoto(firstUrl, `🛒 صفحة Shopify اتعملت واتنشرت — «${p.name}»\n💰 ${price} ج${p.old_price ? ` (بدل ${toNum(p.old_price)})` : ''} · ${created.variants} نوع · ${imageUrls.length} صورة\n🔗 ${url}`, { cat: 'shopify' }).catch(() => telegram.send(msg, { cat: 'shopify' }).catch(() => {}));
    return { active: true, url };
  }
  const numericId = created.id.split('/').pop();
  const admin = `https://admin.shopify.com/store/${shopify.cfg().store.replace('.myshopify.com', '')}/products/${numericId}`;
  await telegram.sendPhoto(firstUrl,
    `🛒 صفحة جديدة على Shopify — «${p.name}»\n💰 ${price} ج${p.old_price ? ` (بدل ${toNum(p.old_price)})` : ''}\n📏 ${sizes.join(' · ') || 'من غير مقاس'}\n🎨 ${colors.join(' · ') || 'من غير لون'}${offers.list(p.qty_offers).length ? `\n🔥 العروض: ${offers.describe(offers.list(p.qty_offers), price)}` : ''}\n⚖️ الوزن: ${weightTag(p) === 'ask-weight' ? 'هيتطلب من العميل' : weightTag(p) === 'no-weight' ? 'مش هيتطلب' : sizes.length ? 'هيتطلب (فيه مقاسات)' : 'مش هيتطلب'}\n🖼 ${imageUrls.length} صورة · ${created.variants} نوع\n\nلسه مسودة ومش ظاهرة في المتجر. راجعها:\n${admin}\n\nأنشرها في المتجر وأبدأ الإعلانات عليها؟`,
    { cat: 'shopify', reply_markup: { inline_keyboard: [[{ text: '✅ انشرها', callback_data: `shp:${p.id}:yes` }, { text: '❌ لأ', callback_data: `shp:${p.id}:no` }]] } },
  ).catch((e) => log('error', 'تليجرام: ' + e.message));
  return { pending: true, admin };
}

async function approve(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p || p.shopify_status !== 'pending' || !p.shopify_product_id) return 'مفيش صفحة مستنية موافقة للمنتج ده';
  const url = await shopify.publishProduct(p.shopify_product_id);
  db.prepare("UPDATE products SET shopify_status='active', shop_url=?, ad_goal='website' WHERE id=?").run(url, p.id);
  let disc = 0;
  try { disc = await syncOffers(p.id) || 0; } catch (e) { log('error', `خصومات الكمية «${p.name}»: ${e.message}`); }
  log('info', `Shopify: «${p.name}» اتنشر — ${url}`);
  return `✅ «${p.name}» اتنشر في المتجر:\n${url}${disc ? `\n🔥 عروض الكمية اتعملت (${disc} خصم أوتوماتيك في السلة)` : ''}\n\nالإعلانات الجاية هتودّي على الصفحة دي.${require('../clients/meta').pixelId(p) ? '' : '\n⚠️ مفيش بيكسل في الإعدادات — الإعلانات هتبقى Traffic مش Conversion.'}`;
}

async function reject(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p || p.shopify_status !== 'pending') return 'مفيش صفحة مستنية موافقة';
  await shopify.deleteProduct(p.shopify_product_id).catch((e) => log('warn', 'مسح المسودة: ' + e.message));
  db.prepare("UPDATE products SET shopify_status='rejected', shopify_product_id=NULL WHERE id=?").run(p.id);
  db.prepare('UPDATE shop_images SET on_shopify=0 WHERE product_id=?').run(p.id);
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
  // اتنقل يدوي من/لحساب تاني: نوعه على Shopify يتغيّر علشان البيكسل الصح يشوفه
  if (String(before.meta_acc ?? '') !== String(p.meta_acc ?? '') && accOf(before) !== accOf(p)) {
    await shopify.setProductType(p.shopify_product_id, SHOP_TYPES[accOf(p)]);
    done.push(`نوع المنتج (${SHOP_TYPES[accOf(p)]})`);
  }
  const keys = ['sizes', 'colors', 'price', 'old_price'];
  if (keys.some((k) => String(before[k] ?? '') !== String(p[k] ?? ''))) {
    const n = await shopify.setVariants(p.shopify_product_id, { sizes: split(p.sizes), colors: split(p.colors), price: toNum(p.price), compareAtPrice: toNum(p.old_price) });
    done.push(`المقاسات والألوان والسعر (${n} نوع)`);
  }
  if (['qty_offers', 'price'].some((k) => String(before[k] ?? '') !== String(p[k] ?? '')) && p.shopify_status === 'active') {
    const n = await syncOffers(p.id);
    done.push(n ? `عروض الكمية (${n})` : 'العروض اتشالت');
  }
  if (done.length) log('info', `Shopify: «${p.name}» اتحدّث — ${done.join('، ')}`);
  return done;
}

// بيضيف صور لصفحة موجودة (لينكات أو {url, alt})
async function addImages(productId, imageUrls) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p?.shopify_product_id || !imageUrls.length) return 0;
  await shopify.addMedia(p.shopify_product_id, imageUrls, p.name);
  return imageUrls.length;
}

// ───── صور صفحة Shopify بس (shop_images): كل صورة متعلّمة بـ [S12] في الـ alt ─────
const shopMark = (id) => `[S${id}]`;
const shopMedia = (p, rows) => rows.map((r) => ({ id: r.id, url: publicUrl('products/' + r.file), alt: `${p.name} ${shopMark(r.id)}` }));
const markShopImage = (id, v) => db.prepare('UPDATE shop_images SET on_shopify=? WHERE id=?').run(v, id);
// يضيف الصور اللي لسه متضافتش لصفحة موجودة. لو مفيش صفحة لسه بتستنى لحد ما تتعمل
async function addShopImages(productId) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p?.shopify_product_id) return 0;
  // بنعلّمها الأول علشان الرفع والنشر لو اشتغلوا مع بعض ميضيفوهاش مرتين
  const rows = db.prepare('UPDATE shop_images SET on_shopify=1 WHERE product_id=? AND on_shopify=0 RETURNING id, file').all(p.id).sort((a, b) => a.id - b.id);
  if (!rows.length) return 0;
  try { await shopify.addMedia(p.shopify_product_id, shopMedia(p, rows), p.name); }
  catch (e) { for (const r of rows) markShopImage(r.id, 0); throw e; }
  log('info', `Shopify: ${rows.length} صورة من «صور صفحة Shopify» اتضافت لـ «${p.name}»`);
  return rows.length;
}
// يمسح الصورة من عندنا ومن صفحة المنتج. بيرجّع اسم الملف
async function removeShopImage(id) {
  const r = db.prepare('SELECT * FROM shop_images WHERE id=?').get(id);
  if (!r) return null;
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(r.product_id);
  if (r.on_shopify && p?.shopify_product_id) {
    const hit = (await shopify.productMedia(p.shopify_product_id)).filter((m) => m.alt.includes(shopMark(r.id)));
    if (hit.length) await shopify.removeMedia(p.shopify_product_id, hit.map((m) => m.id));
  }
  db.prepare('DELETE FROM shop_images WHERE id=?').run(r.id);
  return r.file;
}

// ───── صور الكريتف على صفحة المنتج: كل صورة متعلّمة بـ [C123] في الـ alt ─────
const mark = (id) => `[C${id}]`;
function creativeMedia(p, creativeIds) {
  const ids = [], media = [], files = [];
  for (const id of creativeIds) {
    const c = db.prepare("SELECT id, files FROM creatives WHERE id=? AND kind='image'").get(id);
    const f = c && JSON.parse(c.files || '[]')[0];
    if (!f) continue;
    ids.push(c.id); files.push(f);
    media.push({ url: publicUrl('creatives/' + f), alt: `${p.name} ${mark(c.id)}` });
  }
  return { ids, media, files };
}
function markOnShopify(ids, v = 1) {
  for (const id of ids) db.prepare('UPDATE creatives SET on_shopify=? WHERE id=?').run(v, id);
}
// يضيف صور كريتفات معينة لصفحة المنتج
async function addCreatives(productId, creativeIds) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p?.shopify_product_id) return 0;
  const { ids, media } = creativeMedia(p, creativeIds);
  if (!media.length) return 0;
  await shopify.addMedia(p.shopify_product_id, media, p.name);
  markOnShopify(ids);
  return media.length;
}
// يشيل صورة كريتف من صفحة المنتج على Shopify (بالعلامة [C123]، أو باسم الملف للصور القديمة)
async function removeCreative(creativeId) {
  const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(creativeId);
  if (!c) throw new Error('الكريتف مش موجود');
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(c.product_id);
  if (!p?.shopify_product_id) return 0;
  const names = JSON.parse(c.files || '[]').map((f) => String(f).replace(/\.[a-z0-9]+$/i, ''));
  const media = await shopify.productMedia(p.shopify_product_id);
  const hit = media.filter((m) => m.alt.includes(mark(c.id)) || names.some((n) => n && m.url.includes(n)));
  if (hit.length) await shopify.removeMedia(p.shopify_product_id, hit.map((m) => m.id));
  markOnShopify([c.id], 0);
  if (hit.length) log('info', `Shopify: صورة C${c.id} اتشالت من صفحة «${p.name}»`);
  return hit.length;
}

module.exports = { weightTag, createForProduct, approve, reject, syncToShopify, syncOffers, addImages, addShopImages, removeShopImage, addCreatives, removeCreative, toNum, split };
