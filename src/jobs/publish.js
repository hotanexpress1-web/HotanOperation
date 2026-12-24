// رفع كريتف واحد على فيسبوك: حملة المنتج ← ad set بميزانيته ← كريتف ← إعلان
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');
const meta = require('../clients/meta');
const settings = require('../settings');
const { publicUrl } = require('./util');

// لينك المنتج على Shopify + UTM عشان نعرف الطلب جه من أنهي كريتف (utm_content=C123)
function adLink(product, c) {
  const raw = String(product.shop_url || '').trim();
  if (!/^https?:\/\//.test(raw)) throw new Error(`«${product.name}» هدفه موقع Shopify بس مفيش لينك منتج صحيح`);
  const u = new URL(raw);
  u.searchParams.set('utm_source', 'facebook');
  u.searchParams.set('utm_medium', 'paid');
  u.searchParams.set('utm_campaign', `hotan_p${product.id}`);
  u.searchParams.set('utm_content', `C${c.id}`);
  return u.toString();
}

// وصف الإعلان: سطر قصير تحت العنوان. Claude بيكتبه من بيانات المنتج، ولو فشل بنستخدم السعر والدفع عند الاستلام
async function ensureDesc(c, product) {
  if (c.ad_desc) return c.ad_desc;
  let desc = '';
  try {
    const o = require('../offers'), list = o.list(product.qty_offers);
    const out = await require('../clients/claude').ask({
      system: 'انت كاتب إعلانات فيسبوك للسوق المصري. اكتب بالعامية المصرية. رد بسطر الوصف بس، من غير علامات تنصيص ولا شرح.',
      maxTokens: 200,
      messages: [{ role: 'user', content: `اكتب «وصف» لإعلان فيسبوك: سطر واحد قصير بيظهر تحت العنوان، أقل من 60 حرف.
المنتج: ${product.name}
السعر: ${product.price} ج
العرض: ${product.offer || '-'}
عروض الكمية: ${list.length ? o.describe(list, Number(o.norm(product.price).replace(/[^\d.]/g, '')) || null) : '-'}
الوصف: ${product.description || '-'}
${product.creative_notes ? 'تعليمات صاحب البراند (التزم بيها): ' + product.creative_notes : ''}
عنوان الإعلان (متكررهوش): ${c.headline || '-'}
ركز على السعر أو العرض مع «الدفع عند الاستلام». ممنوع أي معلومة مش مكتوبة هنا، وممنوع كلام عن جسم العميل.` }],
    });
    desc = String(out || '').trim().split('\n')[0].replace(/^["«']+|["»']+$/g, '').trim();
    if (desc.length > 90) desc = '';
  } catch (e) { log('warn', `C${c.id}: Claude مكتبش الوصف (${e.message}) — هستخدم السعر والدفع عند الاستلام`); }
  if (!desc) desc = `${product.price} ج — الدفع عند الاستلام`;
  db.prepare('UPDATE creatives SET ad_desc=? WHERE id=?').run(desc, c.id);
  return desc;
}

async function publishCreative(creativeId) {
  const c = db.prepare('SELECT * FROM creatives WHERE id = ?').get(creativeId);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(c.product_id);
  // كل طلبات فيسبوك هنا بتروح لحساب المنتج (ملابس / منتجات)
  return meta.forProduct(product, () => publishOn(c, product));
}

async function publishOn(c, product) {
  const files = JSON.parse(c.files || '[]');
  const budget = c.daily_budget || product.budget_per_creative;
  db.prepare("UPDATE creatives SET status='publishing', error=NULL WHERE id=?").run(c.id);

  let adsetId;
  try {
    const goal = c.ad_goal || 'messages';
    let link = null;
    if (goal === 'website') link = adLink(product, c);
    const camp = await meta.ensureCampaign(product, goal);
    const campaignId = camp.id;
    if (goal === 'website') {
      if (campaignId !== product.meta_web_campaign_id || camp.kind !== product.meta_web_campaign_kind || camp.acc !== String(product.meta_web_campaign_acc || '1')) {
        db.prepare('UPDATE products SET meta_web_campaign_id=?, meta_web_campaign_kind=?, meta_web_campaign_acc=? WHERE id=?').run(campaignId, camp.kind, camp.acc, product.id);
      }
    } else if (campaignId !== product.meta_campaign_id || camp.acc !== String(product.meta_campaign_acc || '1')) {
      db.prepare('UPDATE products SET meta_campaign_id=?, meta_campaign_acc=? WHERE id=?').run(campaignId, camp.acc, product.id);
    }

    let imageHash, videoId, thumbUrl, cards;
    if (c.kind === 'clip') {
      // فيديو صاحب المشروع زي ما هو
      videoId = await meta.uploadVideoUrl(publicUrl('creatives/' + files[0]), {
        name: `C${c.id} · ${product.name}`,
        existingId: c.meta_video_id,
        onCreated: (id) => db.prepare('UPDATE creatives SET meta_video_id=? WHERE id=?').run(id, c.id),
      });
      thumbUrl = await meta.videoThumb(videoId);
      if (!thumbUrl) {
        const img = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 1').get(product.id)
          || db.prepare('SELECT file FROM shop_images WHERE product_id=? ORDER BY id LIMIT 1').get(product.id); // غلاف احتياطي بس
        if (!img) throw new Error('فيسبوك لسه معملش غلاف للفيديو ومفيش صورة للمنتج أحطها غلاف');
        thumbUrl = publicUrl('products/' + img.file);
      }
    } else if (c.kind === 'carousel') {
      // كل الصور في إعلان واحد — عنوان كل كارت من الكريتف بتاع الصورة
      const parts = db.prepare('SELECT files, headline FROM creatives WHERE grouped_in=? ORDER BY id').all(c.id);
      const heads = new Map(parts.map((x) => [JSON.parse(x.files || '[]')[0], x.headline]));
      cards = [];
      for (const f of files.slice(0, 10)) {
        cards.push({ imageHash: await meta.uploadImage(fs.readFileSync(path.join(DATA_DIR, 'media', 'creatives', f))), headline: heads.get(f) || c.headline });
      }
    } else if (c.kind === 'video') {
      videoId = await meta.createSlideshow(files.map((f) => publicUrl('creatives/' + f)), {
        existingId: c.meta_video_id,
        onCreated: (id) => db.prepare('UPDATE creatives SET meta_video_id=? WHERE id=?').run(id, c.id),
      });
      thumbUrl = publicUrl('creatives/' + files[0]);
    } else {
      imageHash = await meta.uploadImage(fs.readFileSync(path.join(DATA_DIR, 'media', 'creatives', files[0])));
    }

    const description = await ensureDesc(c, product);
    await require('./targeting').ensureGeo(product).catch((e) => log('warn', 'المحافظات: ' + e.message));
    const label = `C${c.id} · ${product.name} · ${c.batch_date} · ${c.angle || c.kind}`.slice(0, 200);
    try {
      adsetId = await meta.createAdSet({ campaignId, product, name: label, dailyBudget: budget, goal, webKind: camp.kind });
    } catch (e) {
      // اهتمام فيسبوك لغاه → نشيله من المنتج ونحاول تاني مرة واحدة
      const dropped = require('./targeting').dropDeprecated(product, e.message);
      if (!dropped.length) throw e;
      require('../clients/telegram').send(`🔧 «${product.name}»: فيسبوك لغى الاهتمام ${dropped.join('، ')} — شلته من الاستهداف وكمّلت النشر`, { cat: 'targeting' }).catch(() => {});
      adsetId = await meta.createAdSet({ campaignId, product, name: label, dailyBudget: budget, goal, webKind: camp.kind });
    }
    const creative = { name: label, message: c.post_text, headline: c.headline, description, imageHash, videoId, thumbUrl, link, cards };
    let creativeMetaId, adId, igTried = false, reduced = 0;
    for (;;) {
      try {
        creativeMetaId ||= await meta.createCreative(creative);
        adId = await meta.createAd({ adsetId, creativeId: creativeMetaId, name: label });
        break;
      } catch (e) {
        // فيسبوك طلب حساب Instagram صراحة ← نحط حساب البيدج ونعيد مرة واحدة
        if (!igTried && /instagram/i.test(e.message) && /account|actor|user|حساب/i.test(e.message)) {
          igTried = true;
          const ig = await meta.pageInstagram().catch(() => null);
          if (ig) { creative.igUser = ig; creativeMetaId = null; continue; }
        }
        // نوع الكريتف مش مناسب لموضع من المواضع ← نقلل المواضع درجة ونعيد
        if (reduced < 2 && creativeMetaId && meta.isPlacementError(e.message)) { await meta.reducePlacements(adsetId, product, label, ++reduced); continue; }
        throw e;
      }
    }

    let postId = null;
    if (settings.get('publish_to_feed') === '1') {
      try { postId = await meta.publishCreativePost(creativeMetaId); }
      catch (e) { log('warn', `C${c.id}: النشر على صفحة الفيس هيتعاد كمان شوية — ${e.message}`); }
    }

    db.prepare(`UPDATE creatives SET status='live', daily_budget=?, meta_adset_id=?, meta_ad_id=?, meta_creative_id=?, meta_post_id=?, meta_status='PENDING_REVIEW', meta_status_at=datetime('now'), published_at=COALESCE(published_at, datetime('now')) WHERE id=?`)
      .run(budget, adsetId, adId, creativeMetaId, postId, c.id);
    log('info', `C${c.id} اتنشر (${product.name}) بميزانية ${budget} ج/يوم`);
    return true;
  } catch (e) {
    // لو الـ ad set اتعمل وبعدين حصل خطأ، نوقفه عشان ميصرفش على الفاضي
    if (adsetId) await meta.setStatus(adsetId, 'PAUSED').catch(() => {});
    db.prepare("UPDATE creatives SET status='failed', error=?, meta_adset_id=? WHERE id=?").run(e.message, adsetId || null, c.id);
    log('error', `C${c.id} فشل في النشر: ${e.message}`);
    return false;
  }
}

module.exports = { publishCreative, adLink };
