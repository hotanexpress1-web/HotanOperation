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

// الوصف اللي تحت العنوان: من خانة «وصف الإعلان» في المنتج، ولو فاضية Claude بيكتبه مرة واحدة ويتحفظ
// «-» في الخانة = من غير وصف
async function adDescription(product) {
  const cur = String(product.ad_description || '').trim();
  if (cur) return cur === '-' ? '' : cur;
  const { toNum } = require('./shopifyProduct');
  const price = toNum(product.price), old = toNum(product.old_price);
  const fallback = price ? `${price} جنيه${old > price ? ` بدل ${old}` : ''} | الدفع عند الاستلام` : 'الدفع عند الاستلام';
  try {
    const text = await require('../clients/claude').ask({
      maxTokens: 200,
      system: 'بتكتب وصف إعلان فيسبوك قصير بالعامية المصرية. سطر واحد بس، أقل من 60 حرف، من غير إيموجي ومن غير علامات تنصيص. ممنوع أي وعد مش مذكور في بيانات المنتج (سياسات فيسبوك). رد بالسطر بس.',
      messages: [{ role: 'user', content: `المنتج: ${product.name}\nالسعر: ${product.price || ''}${product.old_price ? `\nالسعر قبل الخصم: ${product.old_price}` : ''}${product.offer ? `\nالعرض: ${product.offer}` : ''}${product.description ? `\nالوصف: ${product.description}` : ''}\nمثال للشكل: «إضاءة فضائية ساحرة | وفر 131 جنيه واطلبه الآن!»` }],
    });
    const line = String(text || '').split('\n').map((s) => s.trim().replace(/^[«"']+|[»"']+$/g, '')).find(Boolean) || '';
    if (!line) return fallback;
    const d = line.slice(0, 90);
    db.prepare('UPDATE products SET ad_description=? WHERE id=?').run(d, product.id);
    product.ad_description = d;
    return d;
  } catch (e) {
    log('warn', `وصف إعلان «${product.name}»: ${e.message} — استخدمت السعر`);
    return fallback;
  }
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
        const img = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 1').get(product.id);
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
    const description = await adDescription(product);
    const creativeMetaId = await meta.createCreative({ name: label, message: c.post_text, headline: c.headline, description, imageHash, videoId, thumbUrl, link, cards });
    const adId = await meta.createAd({ adsetId, creativeId: creativeMetaId, name: label });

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

module.exports = { adDescription, publishCreative, adLink };
