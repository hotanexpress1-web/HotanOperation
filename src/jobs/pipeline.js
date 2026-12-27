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
  const nImgs = creativeIds.length
    ? db.prepare(`SELECT COUNT(*) n FROM creatives WHERE id IN (${creativeIds.map(() => '?').join(',')}) AND kind='image'`).get(...creativeIds).n
    : 0;
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  // «صور صفحة Shopify» اللي لسه متضافتش للصفحة — لو فشلت النشر بيكمّل (الصفحة موجودة) وتتجرب تاني المرة الجاية
  const addShop = () => shopifyProduct.addShopImages(productId)
    .then((n) => n && tg(`🛒 ضفت ${n} صورة من «صور صفحة Shopify» لصفحة «${p.name}»`))
    .catch((e) => { log('error', `صور صفحة Shopify «${p.name}»: ${e.message}`); return tg('⚠️ صور صفحة Shopify متضافتش: ' + e.message); });
  if (p.shopify_product_id && hasUrl(p)) {
    await addShop();
    if (nImgs) {
      const n = await shopifyProduct.addCreatives(productId, creativeIds);
      await tg(`🖼 ضفت ${n} صورة من الكريتف الجديد لصفحة «${p.name}» على Shopify\n🔗 ${p.shop_url}`);
    } else {
      await tg(`🛒 صفحة «${p.name}» موجودة بالفعل على Shopify\n🔗 ${p.shop_url}`);
    }
    return p.shop_url;
  }
  // لينك لمنتج موجود أصلاً في المتجر (اتعمل بإيدك) → نربطه بيه بدل ما نعمل صفحة مكررة
  if (!p.shopify_product_id && hasUrl(p)) {
    const meta = require('../clients/meta');
    const ex = await require('../clients/shopify').productByUrl(p.shop_url).catch((e) => { log('warn', 'البحث عن المنتج في Shopify: ' + e.message); return null; });
    if (ex) {
      db.prepare("UPDATE products SET shopify_product_id=?, shopify_status='active' WHERE id=?").run(ex.id, productId);
      if (ex.status !== 'ACTIVE') await tg(`⚠️ صفحة «${ex.title}» على Shopify مش منشورة (${ex.status}) — الإعلانات هتودّي على صفحة مش ظاهرة! انشرها من Shopify.`);
      // الأثاث: البيكسل بتاعه بيتعرف على المنتج من نوعه على Shopify
      if (meta.accOf(p) === '3') await require('../clients/shopify').setProductType(ex.id, meta.SHOP_TYPES[3]).catch((e) => tg(`⚠️ نوع «${p.name}» على Shopify متغيرش — غيّره بإيدك لـ «${meta.SHOP_TYPES[3]}» علشان بيكسل الأثاث يشوفه: ${e.message}`));
      await addShop();
      if (nImgs) await shopifyProduct.addCreatives(productId, creativeIds);
      const wt = shopifyProduct.weightTag(p);
      if (wt) await require('../clients/shopify').setTags(ex.id, [wt], [wt === 'ask-weight' ? 'no-weight' : 'ask-weight']).catch((e) => log('warn', 'تاج الوزن: ' + e.message));
      if (require('../offers').list(p.qty_offers).length) {
        await shopifyProduct.syncOffers(productId).then((n) => tg(`🔥 عروض الكمية اتعملت على الصفحة (${n} خصم أوتوماتيك في السلة)`)).catch((e) => tg('⚠️ عروض الكمية متعملتش على Shopify: ' + e.message));
      }
      await tg(`🔗 ربطت «${p.name}» بالصفحة الموجودة على Shopify (من غير ما أعمل صفحة مكررة)${nImgs ? ` وضفت لها ${nImgs} صورة من الكريتف` : ''}\n🔗 ${p.shop_url}`);
      return p.shop_url;
    }
  }
  if (p.shopify_status === 'pending' && p.shopify_product_id) {
    // مسودة قديمة مستنية — زرار «نشر» يعتبر موافقة
    await shopifyProduct.approve(productId);
    await addShop();
    if (nImgs) await shopifyProduct.addCreatives(productId, creativeIds);
    const url = db.prepare('SELECT shop_url FROM products WHERE id=?').get(productId).shop_url;
    await tg(`🛒 المسودة اللي كانت مستنية اتنشرت — «${p.name}»\n🔗 ${url}`);
    return url;
  }
  const r = await shopifyProduct.createForProduct(productId, { creativeIds, autoPublish: true });
  return r.url;
}

// فحص قبل النشر: أي حاجة هتخلي الإعلانات تفشل بعد ما نصرف على الكريتف بتتمسك هنا الأول
// الفحص بيتعمل على حساب المنتج الإعلاني (ملابس / منتجات)
async function preflight(productId, opts = {}) {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p) return { errors: ['المنتج مش موجود'], warnings: [] };
  if (p.draft) return { errors: ['المنتج لسه درافت — كمّل بياناته من «تعديل» في الرئيسية الأول'], warnings: [] };
  return require('../clients/meta').forProduct(p, () => preflightOn(p, opts));
}

async function preflightOn(p, { creative = true, shopify = true, ads = true } = {}) {
  const errors = [], warnings = [];
  const price = shopifyProduct.toNum(p.price);
  const imgs = db.prepare('SELECT COUNT(*) n FROM product_images WHERE product_id=?').get(p.id).n;
  const perDay = Number(p.creatives_per_day) || 0, budget = Number(p.budget_per_creative) || 0;
  const website = shopify || p.ad_goal === 'website';

  const M = require('./media');
  const own = M.mediaSource(p) === 'own';
  const newVids = M.wantsOwnVideo(p) ? M.unusedVideos(p.id).length : 0;
  if (creative && own) {
    // «صوري بس»: مش محتاج Gemini — محتاج صور أو فيديوهات جديدة متعملش بيها إعلان قبل كده
    const newImgs = M.unusedImages(p.id).length;
    if (!newImgs && !newVids) errors.push(imgs
      ? 'كل صورك وفيديوهاتك اتعمل بيها إعلانات قبل كده — ارفع صور أو فيديوهات جديدة (أو غيّر «صور الإعلانات» لـ «ولّد صور جديدة»)'
      : 'مفيش صور ولا فيديوهات للمنتج — ارفعهم الأول من كارت المنتج');
    if (!settings.get('anthropic_key')) warnings.push('مفتاح Claude مش متحط — نص الإعلانات هيبقى اسم المنتج والسعر بس');
    if (M.videoMode(p) === 'own' && !newVids && newImgs) warnings.push('اخترت «فيديوهاتي» بس مفيش فيديو جديد مرفوع — هيتعمل إعلانات صور بس');
  }
  if (creative && !own) {
    if (!imgs) errors.push('مفيش صور للمنتج — ارفع صور الهودي الأول');
    if (!settings.get('anthropic_key')) errors.push('مفتاح Claude مش متحط في الإعدادات');
    if (!settings.get('gemini_key')) errors.push('مفتاح Gemini مش متحط في الإعدادات');
    if (perDay < 1) errors.push('عدد الكريتفات في اليوم لازم يكون 1 على الأقل');
    // صور كتير ومفيش ألوان مكتوبة = غالبًا ألوان/تصميمات مختلفة والنظام هيفتكرها زوايا لقطعة واحدة
    const colorsN = String(p.colors || '').split(/[-–,،\/|\n]+/).map((x) => x.trim()).filter(Boolean).length;
    if (imgs > 1 && colorsN < 2) warnings.push(`المنتج فيه ${imgs} صور وخانة الألوان ${colorsN ? 'فيها لون واحد' : 'فاضية'} — لو الصور دي ألوان أو تصميمات مختلفة اكتبها في «الألوان المتاحة» (بنفس ترتيب الصور)، وإلا الكريتفات مش هتجمعها في صورة واحدة وصفحة Shopify مش هيبقى فيها اختيار لون`);
    if (!String(p.sizes || '').trim() && String(p.ask_weight) !== '1' && /هودي|سويت|تيشيرت|بنطلون|جاكيت|قميص|تريكو|بلوفر/.test(p.name)) warnings.push('مفيش مقاسات ولا سؤال عن الوزن — اكتب المقاسات، أو اختار «أيوه» في «اسأل العميل عن وزنه»');
  }
  if (!/^https:\/\//.test(process.env.PUBLIC_URL || '')) errors.push('PUBLIC_URL على السيرفر مش https — Shopify وتليجرام مش هيعرفوا يجيبوا الصور');
  // صفحة جديدة محتاجة صورة: من «صور صفحة Shopify» أو صور المنتج
  const shopImgs = db.prepare('SELECT COUNT(*) n FROM shop_images WHERE product_id=?').get(p.id).n;
  if ((shopify || (creative && website)) && (own || !creative) && !imgs && !shopImgs && !p.shopify_product_id && !hasUrl(p)) errors.push('صفحة Shopify محتاجة صورة واحدة على الأقل — ارفعها في «🛒 صور صفحة Shopify» في كارت المنتج (مش هتنزل في الإعلانات)');
  if ((shopify || creative) && !price) errors.push('سعر المنتج مش مظبوط');

  if (shopify || website) {
    if (!settings.get('shopify_client_id') || !settings.get('shopify_client_secret')) errors.push('Shopify مش متوصل — حط بياناته في الإعدادات');
    else {
      try {
        await require('../clients/shopify').shopInfo();
        if (hasUrl(p) && !p.shopify_product_id) {
          const ex = await require('../clients/shopify').productByUrl(p.shop_url);
          if (!ex) errors.push(`لينك المنتج مش لمنتج موجود في المتجر:\n${p.shop_url}\nامسحه من المنتج لو عايزني أعمل صفحة جديدة، أو حط اللينك الصح`);
          else {
            if (ex.status !== 'ACTIVE') errors.push(`صفحة «${ex.title}» على Shopify مش منشورة (${ex.status}) — الإعلانات هتودّي على صفحة مش ظاهرة. انشرها من Shopify الأول`);
            const lo = Number(ex.priceRangeV2?.minVariantPrice?.amount), hi = Number(ex.priceRangeV2?.maxVariantPrice?.amount);
            if (price && lo && (price < lo || price > hi)) warnings.push(`السعر في اللوحة ${price} ج، لكن على Shopify ${lo === hi ? lo : `${lo}–${hi}`} ج — الإعلان هيقول ${price}. ظبّطهم على نفس الرقم`);
          }
        }
      } catch (e) { errors.push('Shopify مش راضي يرد: ' + e.message); }
    }
  } else if (ads && !hasUrl(p) && !settings.get('meta_page_id')) errors.push('مفيش بيدج فيسبوك في الإعدادات');

  if (ads) {
    if (budget <= 0) errors.push('ميزانية الكريتف لازم تكون أكبر من صفر');
    const meta = require('../clients/meta');
    if (settings.get('meta_token') && meta.curAcc() === '3' && !meta.accInfo('3').id) errors.push('رقم حساب الأثاث الإعلاني مش متسجل — حطه في الإعدادات ← فيسبوك');
    else if (!settings.get('meta_token') || !meta.accInfo(meta.curAcc()).id || !settings.get('meta_page_id')) errors.push('بيانات فيسبوك (التوكن / الحساب الإعلاني / البيدج) ناقصة في الإعدادات');
    else {
      const accName = meta.accounts().length > 1 ? ` (${meta.accInfo(meta.curAcc()).name})` : '';
      try {
        const a = await meta.accountStatus();
        if (Number(a.account_status) !== 1) errors.push(`الحساب الإعلاني${accName} مش شغال (الحالة ${a.account_status}${a.disable_reason ? `، السبب ${a.disable_reason}` : ''}) — افتح Ads Manager وشوف التنبيه`);
      } catch (e) {
        errors.push(meta.curAcc() !== '1' && /permission|access|#200|#10|#100|does not exist|not exist/i.test(e.message)
          ? `التوكن مش واخد صلاحية على الحساب الإعلاني ${meta.accInfo(meta.curAcc()).name} ${meta.accInfo(meta.curAcc()).id} (${e.message}).\nالحل: Business settings ← Users ← System users ← اختار اليوزر بتاع التوكن ← Assign assets ← Ad accounts ← ${meta.curAcc() === '2' ? 'Hotan Ads Products 1' : 'حساب الأثاث'} ← Manage campaigns (Full control)`
          : 'فيسبوك مش راضي يرد: ' + e.message);
      }
      const pixel = meta.pixelId();
      if (website && pixel) {
        try {
          const d = await meta.graph('GET', `${meta.cfg().act}/adspixels`, { fields: 'id,name', limit: 100 });
          if (!(d.data || []).some((x) => String(x.id) === String(pixel))) {
            errors.push(`البيكسل ${pixel} مش مربوط بالحساب الإعلاني — إعلانات Conversion هتفشل كلها.\nالحل: Business settings ← Data sources ← Datasets ← ${{ 2: 'Hotan Pixel Products 1', 3: 'بيكسل الأثاث' }[meta.curAcc()] || 'HotanExpress Pixel'} ← Connected assets ← Add assets ← اختار الحساب الإعلاني ${{ 2: 'Hotan Ads Products 1', 3: 'بتاع الأثاث' }[meta.curAcc()] || 'Hotan ADS'}`);
          }
        } catch (e) { warnings.push('مقدرتش أتأكد من البيكسل: ' + e.message); }
      } else if (website) warnings.push('مفيش بيكسل في الإعدادات — الإعلانات هتبقى Traffic (زيارات) مش Conversion (شرا)');

      const n = creative ? (own ? M.planOwn(p, 1e9).ads : perDay + newVids) : db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='draft'").get(p.id).n;
      const total = n * budget;
      try {
        const b = await require('./balance').getBalance();
        if (b && b.remaining != null) {
          if (b.remaining < budget) errors.push(`الرصيد في الحساب الإعلاني${accName} ${Math.round(b.remaining)} ج — مش مكفّي ولا إعلان واحد (${budget} ج). اشحن الأول`);
          else if (b.remaining < total) warnings.push(`الرصيد ${Math.round(b.remaining)} ج أقل من يوم كامل (${total} ج) — الإعلانات هتقف قبل آخر اليوم لو مشحنتش`);
        }
      } catch (e) { warnings.push('مقدرتش أجيب الرصيد: ' + e.message); }
      const cap = Number(settings.get('daily_spend_cap')) || Infinity;
      const room = cap - require('./generate').committedBudget();
      if (room < budget) errors.push(`إجمالي ميزانيات الإعلانات الشغالة وصل لسقف الأمان (${cap} ج/يوم) — ارفعه من الإعدادات أو وقّف إعلانات`);
      else if (creative && room < total) warnings.push(`سقف الأمان هيسمح بـ ${Math.floor(room / budget)} إعلان بس من ${n}`);
    }
    const recent = db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND created_at >= datetime('now','-30 minutes')").get(p.id).n;
    if (creative && recent) warnings.push(`اتعمل ${recent} كريتف للمنتج ده في آخر نص ساعة — متأكد إنك عايز دفعة تانية؟`);
  }
  return { errors, warnings };
}

async function run(productId, opts = {}) {
  const p0 = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  if (!p0) throw new Error('المنتج مش موجود');
  return require('../clients/meta').forProduct(p0, () => runOn(productId, opts));
}

async function runOn(productId, { creative = true, shopify = true, ads = true } = {}) {
  return withLock(`pipeline_${productId}`, async () => {
    let p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
    if (!p) throw new Error('المنتج مش موجود');
    const tg = (t) => telegram.send(t, { cat: 'publishing' }).catch((e) => log('error', 'تليجرام: ' + e.message));
    const steps = [creative && '🎨 كريتف جديد', shopify && '🛒 صفحة Shopify', ads && (shopify || p.ad_goal === 'website' ? '📣 إعلان Conversion' : '📣 إعلان رسايل')].filter(Boolean);
    if (!steps.length) throw new Error('علّم على خطوة واحدة على الأقل');
    const pf = await preflight(productId, { creative, shopify, ads });
    if (pf.errors.length) {
      await tg(`⛔ النشر موقف قبل ما يبدأ — «${p.name}» (متصرفش ولا قرش)\n\n${pf.errors.map((e) => '• ' + e).join('\n')}`);
      return { error: pf.errors.join(' | ') };
    }
    await tg(`🚀 بدأت النشر لـ «${p.name}»\nالخطوات: ${steps.join(' ← ')}${pf.warnings.length ? '\n\n⚠️ ' + pf.warnings.join('\n⚠️ ') : ''}`);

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
        else if (r.review) {
          // موافقة الصور: الصفحة والإعلانات بيستنوا قرارك على كل صورة
          await tg(`⏸ «${p.name}»: ${r.created} كريتف جاهزين ومستنيين موافقتك — مفيش حاجة اتنشرت على Shopify ولا فيسبوك لسه.\nبعد ما تحسم كل الصور، الموافق عليها بس هتكمّل: ${steps.slice(1).join(' ← ') || 'تفضل مسودة'}`);
          return { ok: true, review: r.created };
        } else summary.push(`🎨 ${r.created} كريتف`, ...(ads ? [`📣 ${r.published} من ${r.created} إعلان اتنشر`] : []));
        if (shopify && !r.review) summary.splice(1, 0, `🛒 ${db.prepare('SELECT shop_url FROM products WHERE id=?').get(p.id).shop_url || 'الصفحة متعملتش'}`);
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
    const pixel = require('../clients/meta').pixelId(p);
    await tg(`🏁 خلص النشر — «${p.name}»\n${summary.join('\n')}${ads && (shopify || p.ad_goal === 'website') && !pixel ? '\n⚠️ مفيش بيكسل — الإعلانات اتعملت Traffic مش Conversion' : ''}`);
    return { ok: true, summary };
  });
}

module.exports = { run, preflight, ensurePage };
