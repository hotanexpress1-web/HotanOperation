// رفع كريتف واحد على فيسبوك: حملة المنتج ← ad set بميزانيته ← كريتف ← إعلان
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');
const meta = require('../clients/meta');
const settings = require('../settings');
const { publicUrl } = require('./util');

async function publishCreative(creativeId) {
  const c = db.prepare('SELECT * FROM creatives WHERE id = ?').get(creativeId);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(c.product_id);
  const files = JSON.parse(c.files || '[]');
  const budget = c.daily_budget || product.budget_per_creative;
  db.prepare("UPDATE creatives SET status='publishing', error=NULL WHERE id=?").run(c.id);

  let adsetId;
  try {
    const campaignId = await meta.ensureCampaign(product);
    if (campaignId !== product.meta_campaign_id) {
      db.prepare('UPDATE products SET meta_campaign_id=? WHERE id=?').run(campaignId, product.id);
    }

    let imageHash, videoId, thumbUrl;
    if (c.kind === 'video') {
      videoId = await meta.createSlideshow(files.map((f) => publicUrl('creatives/' + f)));
      thumbUrl = publicUrl('creatives/' + files[0]);
    } else {
      imageHash = await meta.uploadImage(fs.readFileSync(path.join(DATA_DIR, 'media', 'creatives', files[0])));
    }

    const label = `C${c.id} · ${product.name} · ${c.batch_date} · ${c.angle || c.kind}`.slice(0, 200);
    adsetId = await meta.createAdSet({ campaignId, product, name: label, dailyBudget: budget });
    const creativeMetaId = await meta.createCreative({ name: label, message: c.post_text, headline: c.headline, imageHash, videoId, thumbUrl });
    const adId = await meta.createAd({ adsetId, creativeId: creativeMetaId, name: label });

    let postId = null;
    if (settings.get('publish_to_feed') === '1') {
      try { postId = await meta.publishCreativePost(creativeMetaId); }
      catch (e) { log('warn', `C${c.id}: الإعلان اشتغل بس النشر على التايم لاين فشل — ${e.message}`); }
    }

    db.prepare(`UPDATE creatives SET status='live', daily_budget=?, meta_adset_id=?, meta_ad_id=?, meta_creative_id=?, meta_post_id=? WHERE id=?`)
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

module.exports = { publishCreative };
