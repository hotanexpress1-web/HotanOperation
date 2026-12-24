// ميديا صاحب المشروع (صور وفيديوهات بيرفعها على المنتج):
// - «صوري بس» (media_source=own): صور المنتج نفسها تتعمل بيها إعلانات بدل صور Gemini — من غير موافقة
// - الفيديوهات اللي بيرفعها: كل فيديو إعلان لوحده (video_mode = own أو both)
// - إعلانات الصور: كل صورة إعلان لوحدها (each) أو كلهم في إعلان كاروسيل واحد (carousel)
// كل صورة/فيديو بيتعمل بيه إعلان مرة واحدة بس (ad_used) — عشان النشر اليومي ميكررش نفس الإعلان
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');
const settings = require('../settings');
const { cairoDate } = require('./util');

const MEDIA = path.join(DATA_DIR, 'media');
const mediaSource = (p) => (p.media_source === 'own' ? 'own' : 'generate');
const imageAdMode = (p) => (p.image_ad_mode === 'carousel' ? 'carousel' : 'each');
// فاضي = المنتجات القديمة: زي «واحد منهم فيديو» (video_enabled)
const videoMode = (p) => (['generate', 'own', 'both', 'none'].includes(p.video_mode) ? p.video_mode : (Number(p.video_enabled) ? 'generate' : 'none'));
const wantsGenVideo = (p) => ['generate', 'both'].includes(videoMode(p));
const wantsOwnVideo = (p) => ['own', 'both'].includes(videoMode(p));

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i;
const isVideoFile = (f) => VIDEO_EXT.test(String(f || ''));

const unusedImages = (pid) => db.prepare('SELECT * FROM product_images WHERE product_id=? AND ad_used=0 ORDER BY id').all(pid);
const unusedVideos = (pid) => db.prepare('SELECT * FROM product_videos WHERE product_id=? AND ad_used=0 ORDER BY id').all(pid);

// الكريتفات بتقرا ملفاتها من media/creatives — بننقل نسخة (أو hard link للفيديو عشان المساحة)
function toCreatives(file, prefix) {
  const dest = `${prefix}_${file}`;
  const from = path.join(MEDIA, 'products', file), to = path.join(MEDIA, 'creatives', dest);
  if (!fs.existsSync(to)) {
    try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); }
  }
  return dest;
}

const KIND = { image: '🖼 صورة', video: '🎬 فيديو (slideshow)', clip: '📹 فيديو من عندك', carousel: '🎠 كاروسيل' };
const kindLabel = (k) => KIND[k] || KIND.image;

// Claude يكتب العنوان ونص البوست — من صورة (لو موجودة) وبيانات المنتج
async function writeText(product, imageAbs, hint) {
  const claude = require('../clients/claude');
  const web = product.ad_goal === 'website';
  const content = [];
  if (imageAbs && fs.existsSync(imageAbs)) {
    const mime = /\.png$/i.test(imageAbs) ? 'image/png' : /\.webp$/i.test(imageAbs) ? 'image/webp' : 'image/jpeg';
    content.push({ type: 'image', source: { type: 'base64', media_type: mime, data: fs.readFileSync(imageAbs).toString('base64') } });
  }
  const notes = String(product.creative_notes || '').trim();
  content.push({ type: 'text', text: `${hint} — المنتج «${product.name}» — السعر ${product.price} ج${product.offer ? ' — العرض: ' + product.offer : ''}${product.description ? '\nالوصف: ' + product.description : ''}${product.colors ? '\nالألوان: ' + product.colors : ''}${product.sizes ? '\nالمقاسات: ' + product.sizes : ''}${notes ? '\nتعليمات صاحب البراند (التزم بيها): ' + notes : ''}
اكتب لإعلان فيسبوك:
- headline: عنوان قصير (أقل من 40 حرف)
- post_text: نص البوست (3-6 سطور، أول سطر هوك يوقف الصباع، إيموجي خفيف، السعر، الدفع عند الاستلام، ${web ? 'ودعوة «اطلب دلوقتي من الموقع»' : 'ودعوة «ابعتلنا رسالة»'}) — من غير وعود كدابة ولا كلام عن جسم العميل
- angle: الزاوية في كلمتين
{"headline":"…","post_text":"…","angle":"…"}` });
  const out = await claude.ask({
    system: 'انت كاتب إعلانات فيسبوك للسوق المصري. اكتب بالعامية المصرية. رد JSON بس.',
    maxTokens: 800,
    messages: [{ role: 'user', content }],
  });
  return claude.extractJson(out);
}

async function safeText(product, imageAbs, hint, fallbackAngle) {
  try {
    if (!settings.get('anthropic_key')) throw new Error('مفيش مفتاح Claude');
    const w = await writeText(product, imageAbs, hint);
    return { headline: w.headline || product.name, post_text: w.post_text || `${product.name}\n${product.price} ج — الدفع عند الاستلام`, angle: `${fallbackAngle} · ${w.angle || ''}`.trim() };
  } catch (e) {
    log('warn', `«${product.name}»: Claude مكتبش نص الإعلان (${e.message}) — هستخدم اسم المنتج والسعر`);
    return { headline: product.name, post_text: `${product.name}\n${product.price} ج — الدفع عند الاستلام`, angle: fallbackAngle };
  }
}

// خطة «صوري بس»: إيه اللي هيتعمل في الدفعة دي، في حدود عدد الإعلانات المسموح (سقف الأمان)
function planOwn(product, roomAds) {
  let left = Math.max(0, roomAds);
  const imgsAll = mediaSource(product) === 'own' ? unusedImages(product.id) : [];
  let images = [];
  if (imgsAll.length && left > 0) {
    if (imageAdMode(product) === 'carousel' && imgsAll.length >= 2) {
      images = imgsAll.slice(0, left * 10);
      left -= Math.ceil(images.length / 10);
    } else {
      images = imgsAll.slice(0, left);
      left -= images.length;
    }
  }
  // slideshow من صورك (لو اخترت «فيديو السيستم»)
  const slideshow = mediaSource(product) === 'own' && wantsGenVideo(product) && left > 0 && images.length >= 1;
  if (slideshow) left -= 1;
  const clips = wantsOwnVideo(product) ? unusedVideos(product.id).slice(0, Math.max(0, left)) : [];
  left -= clips.length;
  const skipped = (imgsAll.length - images.length) + ((wantsOwnVideo(product) ? unusedVideos(product.id).length : 0) - clips.length);
  return { images, slideshow, clips, ads: Math.max(0, roomAds) - left, skipped };
}

// بيعمل كريتفات من صورك (+ slideshow منها لو مطلوب) — بترجّع أرقام الكريتفات
async function buildOwnImages(product, plan, today = cairoDate()) {
  const ids = [], files = [];
  const goal = product.ad_goal === 'website' ? 'website' : 'messages';
  const ins = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const img of plan.images) {
    try {
      const f = toCreatives(img.file, 'own');
      const t = await safeText(product, path.join(MEDIA, 'creatives', f), 'دي صورة من صور المنتج هتتنشر إعلان زي ما هي', 'صورتك');
      const r = ins.run(product.id, today, 'image', t.angle, t.headline, t.post_text, '(صورة صاحب المشروع)', JSON.stringify([f]), product.budget_per_creative, goal);
      db.prepare('UPDATE product_images SET ad_used=1 WHERE id=?').run(img.id);
      ids.push(r.lastInsertRowid); files.push(f);
    } catch (e) { log('error', `«${product.name}» صورتك ${img.file}: ${e.message}`); }
  }
  if (plan.slideshow && files.length) {
    const t = await safeText(product, path.join(MEDIA, 'creatives', files[0]), 'ده فيديو slideshow معمول من صور المنتج دي', 'فيديو من صورك');
    const r = ins.run(product.id, today, 'video', t.angle, t.headline, t.post_text, '(slideshow من صور صاحب المشروع)', JSON.stringify(files.slice(0, 10)), product.budget_per_creative, goal);
    ids.push(r.lastInsertRowid);
  }
  return ids;
}

// كل فيديو مرفوع = كريتف (وإعلان) لوحده
async function buildClips(product, clips, today = cairoDate()) {
  const ids = [];
  const goal = product.ad_goal === 'website' ? 'website' : 'messages';
  const cover = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 1').get(product.id)
    || db.prepare('SELECT file FROM shop_images WHERE product_id=? ORDER BY id LIMIT 1').get(product.id);
  for (const v of clips) {
    try {
      const f = toCreatives(v.file, 'clip');
      const t = await safeText(product, cover ? path.join(MEDIA, 'products', cover.file) : null, 'ده إعلان فيديو للمنتج (الصورة دي من صور المنتج للتوضيح بس)', 'فيديو من عندك');
      const r = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal)
        VALUES (?, ?, 'clip', ?, ?, ?, ?, ?, ?, ?)`).run(product.id, today, t.angle, t.headline, t.post_text, '(فيديو صاحب المشروع)', JSON.stringify([f]), product.budget_per_creative, goal);
      db.prepare('UPDATE product_videos SET ad_used=1 WHERE id=?').run(v.id);
      ids.push(r.lastInsertRowid);
    } catch (e) { log('error', `«${product.name}» الفيديو ${v.file}: ${e.message}`); }
  }
  return ids;
}

// وضع الكاروسيل: صور الدفعة (المسودات) بتتجمع في كريتف واحد (لحد 10 صور في الكاروسيل)
// الصور نفسها بتفضل على صفحة Shopify، بس إعلانها بيبقى الكاروسيل
function groupCarousel(product, ids) {
  if (imageAdMode(product) !== 'carousel') return ids;
  const rows = ids.map((id) => db.prepare('SELECT * FROM creatives WHERE id=?').get(id)).filter(Boolean);
  const imgs = rows.filter((c) => c.kind === 'image' && c.status === 'draft');
  if (imgs.length < 2) return ids;
  const rest = rows.filter((c) => !imgs.includes(c)).map((c) => c.id);
  const out = [];
  for (let i = 0; i < imgs.length; i += 10) {
    const ch = imgs.slice(i, i + 10);
    if (ch.length < 2) { out.push(ch[0].id); continue; } // صورة واحدة فاضلة → إعلان لوحدها
    const first = ch[0];
    const r = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal)
      VALUES (?, ?, 'carousel', ?, ?, ?, ?, ?, ?, ?)`).run(product.id, first.batch_date || cairoDate(), `كاروسيل · ${ch.length} صور`, first.headline, first.post_text,
      ch.map((c) => `[C${c.id}] ${c.angle || ''}`).join('\n'), JSON.stringify(ch.map((c) => JSON.parse(c.files || '[]')[0]).filter(Boolean)),
      first.daily_budget || product.budget_per_creative, first.ad_goal || (product.ad_goal === 'website' ? 'website' : 'messages'));
    const cid = r.lastInsertRowid;
    db.prepare(`UPDATE creatives SET status='grouped', grouped_in=? WHERE id IN (${ch.map(() => '?').join(',')})`).run(cid, ...ch.map((c) => c.id));
    log('info', `«${product.name}»: ${ch.length} صور (${ch.map((c) => 'C' + c.id).join('، ')}) اتجمعوا في كاروسيل C${cid}`);
    out.push(cid);
  }
  return [...out, ...rest];
}

module.exports = {
  mediaSource, imageAdMode, videoMode, wantsGenVideo, wantsOwnVideo, isVideoFile, VIDEO_EXT,
  unusedImages, unusedVideos, planOwn, buildOwnImages, buildClips, groupCarousel, kindLabel, writeText, safeText,
};
