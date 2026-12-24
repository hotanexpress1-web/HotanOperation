// المهمة اليومية: لكل منتج "نشط" — Claude يكتب الأفكار، Gemini يعمل الصور، وبعدين ننشر
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');
const settings = require('../settings');
const claude = require('../clients/claude');
const gemini = require('../clients/gemini');
const telegram = require('../clients/telegram');
const { publishCreative } = require('./publish');
const targeting = require('./targeting');
const meta = require('../clients/meta');
const { publicUrl } = require('./util');
const { cairoDate, withLock, creativeStats } = require('./util');

const goalOf = (p) => (p.ad_goal === 'website' ? 'website' : 'messages');

function committedBudget() {
  return db.prepare("SELECT COALESCE(SUM(daily_budget),0) s FROM creatives WHERE status IN ('live','publishing')").get().s;
}

// ألوان المنتج (اسود - رمادي - بيج …) — لو أكتر من لون، كل كريتف لازم يعرضهم كلهم مع بعض
const colorList = (p) => String(p.colors || '').split(/[-–,،\/|\n]+/).map((x) => x.trim()).filter(Boolean);

// يعمل صورة، ولو المنتج ليه أكتر من لون Claude يراجع إن كلهم ظاهرين — لو ناقص يعيد (لحد 3 محاولات)
async function makeImage(product, concept, refs) {
  const cols = colorList(product);
  const check = cols.length > 1 && settings.get('color_check') !== '0';
  let missing = null, best = null;
  for (let attempt = 1; attempt <= (check ? 3 : 1); attempt++) {
    const img = await gemini.generateImage({ prompt: buildImagePrompt(product, concept, { refCount: refs.length, missing }), refImages: refs });
    if (!check) return img;
    let r;
    try { r = await require('../clients/claude').checkColors({ image: img.buffer, mime: img.mime, colors: cols, refs }); }
    catch (e) { log('warn', 'مراجعة الألوان: ' + e.message); return img; } // المراجعة وقعت — منوقفش الشغل
    if (r.ok) { if (attempt > 1) log('info', `«${product.name}»: الصورة اتعادت ${attempt - 1} مرة لحد ما كل الألوان ظهرت`); return img; }
    if (!best || r.missing.length < best.missing.length) best = { img, missing: r.missing };
    missing = r.missing;
    log('warn', `«${product.name}»: محاولة ${attempt} ناقصها ${r.missing.join('، ')} — بعيد`);
  }
  throw new Error(`بعد 3 محاولات الصورة لسه ناقصها: ${best.missing.join('، ')} — اتلغت عشان متتنشرش من غير كل الألوان`);
}

function loadRefImages(productId) {
  const rows = db.prepare('SELECT file FROM product_images WHERE product_id = ? ORDER BY id LIMIT 8').all(productId);
  return rows.map((r) => {
    const ext = path.extname(r.file).toLowerCase();
    return {
      file: r.file,
      mime: ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg',
      data: fs.readFileSync(path.join(DATA_DIR, 'media', 'products', r.file)),
    };
  });
}

// ملخص أداء الكريتفات القديمة عشان Claude يتعلم منها
// كل كريتف: الزاوية، والمشهد، والهوك، وأداؤه، وحكمه (كسبان / خسران / لسه بيتعلم) — مترتبين الأحسن الأول
function pastPerformance(productId) {
  const rows = db.prepare(`SELECT c.id, c.angle, c.headline, c.kind, c.status, c.image_prompt, c.post_text, c.daily_budget, c.based_on, p.unit_cost
    FROM creatives c JOIN products p ON p.id=c.product_id WHERE c.product_id = ? AND c.status IN ('live','paused') ORDER BY c.id DESC LIMIT 40`).all(productId);
  const { lifetime } = require('./losers');
  const out = rows.map((r) => {
    const s = creativeStats(r.id, cairoDate(-30)).lifetime;
    if (!(s.spend > 0)) return null;
    const L = lifetime(r);
    const cost = Number(r.unit_cost) || 0;
    const profit50 = cost ? Math.round(L.at(0.5)) : null;
    const enough = s.spend >= (Number(r.daily_budget) || 0) * 0.5; // صرف نص ميزانية يوم على الأقل عشان نحكم
    const verdict = !enough ? 'لسه بيتعلم' : cost ? (profit50 > 0 ? 'كسبان' : 'خسران') : (s.orders ? 'جاب أوردرات' : 'مجابش');
    return {
      id: `C${r.id}`, verdict, status: r.status, kind: r.kind, angle: r.angle, headline: r.headline,
      scene: (r.image_prompt || '').slice(0, 300), hook: String(r.post_text || '').split('\n')[0].slice(0, 120),
      based_on: r.based_on ? `C${r.based_on}` : null,
      spend: Math.round(s.spend), orders: s.orders, cost_per_order: s.cost_per_order, messages: s.messages,
      ctr: s.impressions ? +(100 * s.link_clicks / s.impressions).toFixed(2) : null, profit_if_50pct_delivered: profit50,
    };
  }).filter(Boolean);
  const rank = { 'كسبان': 0, 'جاب أوردرات': 1, 'لسه بيتعلم': 2, 'مجابش': 3, 'خسران': 4 };
  return out.sort((a, b) => (rank[a.verdict] - rank[b.verdict]) || ((b.profit_if_50pct_delivered ?? -1e9) - (a.profit_if_50pct_delivered ?? -1e9)) || ((a.cost_per_order ?? 1e9) - (b.cost_per_order ?? 1e9)));
}

async function planConcepts(product, count, withVideo) {
  const brand = settings.get('brand_name');
  const notes = settings.get('brand_notes');
  const history = pastPerformance(product.id);
  const imageCount = withVideo ? count - 1 : count;
  // بريف مختلف لكل صورة من بنك الأفكار (مكان + كادر + إضاءة + ألوان + نوع هوك) — بيتجنب اللي اتعمل قبل كده
  const ideas = require('./ideas');
  const nPeople = Math.max(1, Math.round(imageCount * 0.4));
  const styles = [...Array(imageCount)].map((_, i) => (i < nPeople ? 'model' : 'product')).sort(() => Math.random() - 0.5);
  const briefs = ideas.briefs(product.id, styles);
  const usedBefore = ideas.used(product.id, 40).list;

  const system = `انت مدير إعلانات فيسبوك ومصمم كريتف محترف لبراند ملابس مصري${brand ? ` اسمه «${brand}»` : ''}.
${goalOf(product) === 'website'
    ? 'الإعلانات بتودّي على صفحة المنتج في موقع البراند (Shopify) والعميل بيطلب من الموقع، والدفع عند الاستلام. الجمهور مصري.'
    : 'الإعلانات هدفها رسايل على البيدج والبيع بالدفع عند الاستلام. الجمهور مصري.'}
اكتب بالعامية المصرية، قريب من الناس، من غير مبالغة أو وعود كدابة، ومن غير ما تذكر أي حاجة مش موجودة في بيانات المنتج.
${notes ? 'ملاحظات صاحب البراند: ' + notes : ''}`;

  const notes_ = String(product.creative_notes || '').trim();
  const user = `${notes_ ? `⚠️ تعليمات صاحب البراند للمنتج ده — التزم بيها حرفيًا في كل فكرة وكل مشهد وكل بوست، وهي أهم من أي قاعدة تانية تحت:\n${notes_}\n\n` : ''}المنتج: ${product.name}
السعر: ${product.price || 'غير محدد'}${product.old_price ? ` (بدل ${product.old_price})` : ''}
الوصف: ${product.description || '-'}
العرض: ${product.offer || '-'}
عروض الكمية: ${(() => { const o = require('../offers'); const l = o.list(product.qty_offers); return l.length ? o.describe(l, Number(o.norm(product.price).replace(/[^\d.]/g, '')) || null) + ' — استخدمها في بعض الكريتفات (مثلاً زاوية «اشتري أكتر ووفّر»)' : '-'; })()}
المقاسات: ${product.sizes || '-'}   الألوان: ${product.colors || '-'}

أداء الكريتفات اللي فاتت (${goalOf(product) === 'website' ? 'تكلفة الطلب من Shopify الأقل = أحسن' : 'تكلفة الرسالة الأقل = أحسن'}):
${history.length ? JSON.stringify(history) : 'لسه مفيش بيانات'}

المطلوب: ${imageCount} فكرة صورة إعلان مختلفين تمامًا عن بعض${withVideo ? ' + فكرة واحدة لفيديو slideshow (هيتعمل من نفس الصور)' : ''}.
${(() => {
  const win = history.filter((h) => h.verdict === 'كسبان' || (h.verdict === 'جاب أوردرات' && h.cost_per_order));
  if (!win.length) return '- لسه مفيش كسبان واضح: جرّب زوايا متنوعة ومختلفة عن اللي اتعملت قبل كده، وابعد عن زوايا اللي حكمهم «خسران» أو «مجابش».';
  const nIter = Math.max(1, Math.round(imageCount * 0.6));
  return `- الكسبانين (مترتبين الأحسن الأول): ${win.slice(0, 3).map((h) => h.id).join('، ')}.
- اعمل ${nIter} من الـ${imageCount} أفكار «تطوير» لزاوية كسبان: نفس الطريقة اللي نجحت (نوع المشهد وطريقة عرض المنتج والألوان ونوع الهوك والنبرة)، بس بتنفيذ جديد — مكان أو خلفية أو موديلز أو تكوين أو إضاءة مختلفة، وعنوان وهوك ونص بوست جداد. ممنوع تكرر نفس المشهد أو نفس العنوان أو نفس الهوك بتاع الكسبان أو أي كريتف قبله.
- والباقي (${imageCount - nIter}) زوايا جديدة تمامًا للتجربة، مختلفة عن الكسبانين وعن الخسرانين.
- في كل فكرة اكتب based_on: رقم الكريتف الكسبان اللي بتطوّره (مثلاً "C2")، أو "new" لو زاوية جديدة.`;
})()}
${colorList(product).length > 1
    ? `- شرط أساسي: كل صورة لازم يظهر فيها كل ألوان المنتج مع بعض (${colorList(product).join('، ')}) — ولا صورة بلون واحد. يعني كل مشهد فيه ${colorList(product).length} قطع على الأقل، كل قطعة بلون مختلف من الألوان دي، وممنوع مشهد فيه موديل واحد لابس قطعة واحدة.
- في image_prompt اكتب بالإنجليزي عدد القطع ولون كل واحدة بالاسم (مثلاً: four models, one wearing black, one white, one grey, one beige).
- نوّع في طريقة عرض الألوان كلها: مجموعة موديلز كل واحد لابس لون في الشارع / فلات لاي للألوان جنب بعض / رصّة متطبّقة / على شماعات في رف / كلوز أب على الخامة والألوان ورا / عرض «اختار لونك»...`
    : '- نوّع: موديل لابس المنتج في الشارع / فلات لاي / كلوز أب على الخامة / مقارنة سعر / عرض لفترة محدودة / لايف ستايل...'}
- التنويع (إجباري): كل فكرة ليها «بريف» خاص بيها تحت — التزم بيه: style والمكان والكادر والإضاءة والألوان ونوع الهوك. مسموح تظبط التفاصيل عشان تناسب المنتج${String(product.creative_notes || '').trim() ? ' وتعليمات صاحب البراند (ولو البريف بيتعارض معاها التعليمات تكسب)' : ''}، بس متخليش فكرتين يشبهوا بعض.
${briefs.map((b) => `  بريف ${b.n}: style "${b.style}"${b.style === 'product' ? ' (المنتج لوحده من غير أي ناس)' : ' (موديلز لابسين المنتج)'} · المكان: ${b.scene} · الكادر: ${b.camera} · الإضاءة: ${b.light} · ألوان الخلفية والمشهد: ${b.palette} (ألوان المنتج نفسه متتغيرش) · نوع الهوك: ${b.hook}`).join('\n')}
- صور المنتج الأصلية ممكن تكون على مانيكان — ده مش معناه إن الكريتف لازم يبقى فيه ناس.
- ممنوع التكرار: ده اللي اتعمل قبل كده للمنتج ده (عناوين وهوكات ومشاهد) — متكررش أي عنوان أو هوك أو مشهد منهم ولا حاجة قريبة منهم، حتى لو بتطوّر كسبان:
${usedBefore.length ? JSON.stringify(usedBefore.map((u) => ({ id: u.id, headline: u.headline, hook: u.hook, scene: u.scene }))) : 'لسه مفيش'}
- ومتكررش نفس العنوان أو الهوك أو نفس أول كلمة في البوست بين أفكار الدفعة دي.
- المنتج اللي بنبيعه لازم يكون البطل الواضح في كل صورة وواخد أغلب المساحة — أي لبس تاني ميغطيهوش ولا يخطف العين منه، واللي يشوف الإعلان يفهم في ثانية إحنا بنبيع إيه.
- headline: جملة عربي قصيرة جدًا (٢-٥ كلمات) هتتكتب على الصورة.
- price_badge: السعر زي ما هيتكتب على الصورة (مثلاً "٤٥٠ جنيه").
- image_prompt: وصف المشهد بالإنجليزي للمصمم (المكان، الموديل، الإضاءة، الزاوية) — من غير أي نص.${colorList(product).length > 1 ? ' ولازم يذكر صراحة إن كل الألوان ظاهرة مع بعض.' : ''}
- post_text: نص البوست بالعامية المصرية — اكتبه كأنك كوبي رايتر شاطر لبراند ملابس مصري، بالهيكل ده:
  ١) سطر أول «هوك» يوقف الصباع وهو بيسكرول (سؤال أو موقف من الحياة أو فايدة واضحة) — وده أهم سطر.
  ٢) سطرين بالكتير عن الفايدة الحقيقية (الخامة، الدفا، القصّة، الراحة، الشكل) — من بيانات المنتج بس.
  ٣) السعر${(() => { const o = require('../offers'); const l = o.list(product.qty_offers); return l.length ? ' وعروض الكمية' : ''; })()} بشكل واضح.
  ٤) المقاسات والألوان لو موجودين، و«الدفع عند الاستلام».
  ٥) دعوة واضحة: ${goalOf(product) === 'website' ? 'اطلب من الموقع بزرار «تسوق الآن» (متقولش ابعت رسالة)' : 'ابعتلنا رسالة دلوقتي واحنا نرد عليك'}.
  قواعد: ٥-٨ سطور قصيرة، ٢-٤ إيموجي بس، كل بوست بنبرة مختلفة تناسب زاويته (هزار خفيف / عملي / عرض وإلحاح / لايف ستايل)، ومتكررش نفس الهوك في أكتر من بوست.
  ممنوع (سياسات فيسبوك وإلا الإعلان هيترفض): متكلمش العميل عن صفاته الشخصية أو جسمه أو وزنه أو حالته («إنت تخين؟»، «لو جسمك…»)، ومتقولش «أرخص سعر في مصر» أو أرقام مبيعات أو شهادات مش موجودة، ومتعملش إلحاح كداب («آخر قطعة») إلا لو مذكور في العرض.

${withVideo ? `
الفيديو (slideshow): بيتعمل من ٣ فريمات خاصة بيه + صور البوستات في النص، بالترتيب ده: hook ← صور البوستات ← details ← offer.
- frames: ٣ فريمات بالظبط، كل واحد صورة لوحدها بنفس قواعد الصور فوق (image_prompt بالإنجليزي من غير نص، وheadline قصيرة هتتكتب على الصورة):
  ١) role "hook": أول فريم — لازم يوقف الصباع في ثانية (مشهد ملفت أو كلوز أب قوي) وheadline هوك قصيرة جدًا.
  ٢) role "details": تفاصيل المنتج من قريب (الخامة، التفاصيل، الحجم الحقيقي) — مشهد مختلف عن كل صور البوستات.
  ٣) role "offer": آخر فريم — المنتج واضح والعرض/السعر هو الرسالة، وheadline دعوة للطلب.
- الفريمات التلاتة مختلفين عن بعض وعن صور البوستات، وكلهم بيكمّلوا قصة واحدة مع زاوية الفيديو.
` : ''}
رجّع JSON بس بالشكل ده:
{"images":[{"brief":1,"based_on":"C2 أو new","style":"model أو product","angle":"...","headline":"...","price_badge":"...","image_prompt":"...","post_text":"..."}]${withVideo ? ',"video":{"angle":"...","headline":"...","post_text":"...","frames":[{"role":"hook","style":"model أو product","headline":"...","price_badge":"...","image_prompt":"..."},{"role":"details",...},{"role":"offer",...}]}' : ''}}`;

  const text = await claude.ask({ system, messages: [{ role: 'user', content: user }], maxTokens: 10000 });
  let plan;
  try { plan = claude.extractJson(text); }
  catch (e) {
    // Claude ساعات بيحط علامة تنصيص جوه نص البوست فالـ JSON يبوظ — نطلب منه يصلّحه مرة واحدة
    log('warn', `«${product.name}»: خطة الكريتفات رجعت JSON مكسور (${e.message}) — بطلب تصليحها`);
    const fixed = await claude.ask({ system: 'بترجّع JSON صالح بس، من غير أي كلام قبله أو بعده.', maxTokens: 8000,
      messages: [{ role: 'user', content: `الـ JSON ده مكسور (${e.message}). صلّحه من غير ما تغيّر المحتوى: حوّل أي علامة " جوه النصوص لـ «» أو اعملها escape، ورجّعه كامل:\n${text}` }] });
    plan = claude.extractJson(fixed);
  }
  plan.images = (plan.images || []).slice(0, imageCount).map((c, i) => {
    const b = briefs.find((x) => x.n === Number(c.brief)) || briefs[i];
    return b ? { ...c, style: c.style || b.style, scene_key: b.key } : c;
  });
  return plan;
}

function buildImagePrompt(product, concept, { refCount = 0, missing = null } = {}) {
  return `Create a high-converting Facebook/Instagram ad image, 4:5 portrait, for an Egyptian clothing brand.
The attached photos show the EXACT product "${product.name}". Keep the garment identical: same design, color, print/logo, fabric and details. Do not invent a different product.
${String(product.creative_notes || '').trim() ? `MANDATORY PRODUCT RULES from the brand owner (Arabic) — follow them strictly in this image: ${String(product.creative_notes).trim()}\n` : ''}Scene: ${concept.image_prompt}
HERO RULE: the advertised product ("${product.name}") must be the dominant, clearly visible subject of the image — it should take most of the visual attention. Any other clothing or props must not cover it, hide it or compete with it; a viewer must instantly understand that THIS garment is what is being sold.${String(concept.style || '').toLowerCase() === 'product'
  ? '\nPRODUCT-ONLY SHOT: no people, no models, no hands, no faces in this image. Show the garment(s) by themselves (flat lay, hanging, folded, on a mannequin or floating in a studio), styled like a premium fashion product photo.'
  : ''}${(() => {
  const cols = colorList(product);
  return cols.length > 1
    ? `\nIMPORTANT — ALL COLORS IN ONE IMAGE: the image must contain at least ${cols.length} pieces of this exact product, one in EACH of these ${cols.length} color variants: ${cols.map((c, i) => `(${i + 1}) ${c}`).join(' ')} (color names in Arabic). The attached product photos show the color variants (match each color name to its photo by the garment's color — the photo order may differ from this list). Keep each variant's own print/graphic exactly as in its photo. Every variant must be clearly visible, fully recognizable and equally prominent, with the same design. Do not drop, merge or repeat a variant, and do not add colors that are not listed. Before finishing, count the pieces and their colors.${missing && missing.length ? `\nA PREVIOUS ATTEMPT WAS REJECTED BECAUSE THESE VARIANTS WERE MISSING: ${missing.join(', ')}. Make sure they are clearly included this time.` : ''}`
    : '';
})()}
Add bold, clean Arabic text, exactly as written, correctly connected right-to-left Arabic letters, no spelling changes:
1) Headline: "${concept.headline}"
2) ONE clear price badge, exactly once in the whole image (never repeat the price): "${concept.price_badge}"
No other text, no watermarks, no fake logos. Photorealistic professional commercial photography, sharp, well lit, mobile-feed friendly composition with the product as the hero.`;
}

// opts: publish=false → الكريتفات بتفضل مسودة (من غير إعلان)
//       skipShopifyCheck → متعملش صفحة Shopify هنا (الـ pipeline هيعملها)
//       onCreated(ids) → بيتنادى بعد ما الكريتفات تتعمل وقبل الإعلان (مثلاً عشان صفحة Shopify بصور الكريتف)
//       addToPage → صور الكريتف الجديدة تتضاف لصفحة المنتج على Shopify (الشغل اليومي)
async function generateForProduct(product, { force = false, publish = true, skipShopifyCheck = false, onCreated = null, addToPage = false, skipReview = false } = {}) {
  const today = cairoDate();
  if (!force) {
    const done = db.prepare('SELECT COUNT(*) n FROM creatives WHERE product_id=? AND batch_date=?').get(product.id, today).n;
    if (done > 0) return { skipped: 'اتعمل كريتف النهارده بالفعل' };
  }
  if (!skipShopifyCheck && goalOf(product) === 'website' && !/^https?:\/\//.test(String(product.shop_url || '').trim())) {
    // مفيش صفحة على Shopify — نعملها (مسودة) ونستنى الموافقة قبل أي إعلان
    if (!settings.get('shopify_client_id')) throw new Error(`«${product.name}» هدفه موقع Shopify بس مفيش لينك منتج ولا Shopify متوصل`);
    if (product.shopify_status === 'pending') return { skipped: 'مستني موافقتك على صفحة Shopify' };
    const r = await require('./shopifyProduct').createForProduct(product.id);
    return { skipped: r.pending ? 'عملت صفحة Shopify كمسودة — وافق عليها على تليجرام وبعدها دوس «اعمل كريتف» تاني' : 'Shopify' };
  }
  const M = require('./media');
  const own = M.mediaSource(product) === 'own';
  const refs = loadRefImages(product.id);
  if (!refs.length && !(own && M.wantsOwnVideo(product) && M.unusedVideos(product.id).length)) throw new Error(`«${product.name}» مفيهوش صور أساسية`);

  // سقف الأمان على إجمالي الصرف اليومي
  const cap = Number(settings.get('daily_spend_cap')) || Infinity;
  const room = cap - committedBudget();
  const roomAds = Math.floor(room / product.budget_per_creative);
  // «صوري بس»: الإعلانات من صورك وفيديوهاتك الجديدة (اللي معملتش بيها إعلان قبل كده)
  const ownPlan = own ? M.planOwn(product, roomAds) : null;
  if (own && !ownPlan.ads && roomAds > 0) {
    return { skipped: 'مفيش صور أو فيديوهات جديدة من عندك — كل اللي رفعته اتعمل بيه إعلانات قبل كده. ارفع جديد' };
  }
  let count = own ? ownPlan.ads : Math.min(product.creatives_per_day, roomAds);
  if (count <= 0) {
    const msg = `⚠️ «${product.name}»: مفيش كريتف جديد النهارده عشان إجمالي ميزانيات الإعلانات الشغالة وصل للسقف (${cap} ج/يوم). وقّف إعلانات خسرانة أو ارفع السقف من الإعدادات.`;
    await telegram.send(msg, { cat: 'publishing' }).catch(() => {});
    return { skipped: 'السقف' };
  }
  const withVideo = !own && M.wantsGenVideo(product) && count >= 3;
  // فيديوهاتك المرفوعة (وضع «ولّد صور»): كل فيديو إعلان لوحده في حدود السقف
  const clips = own ? ownPlan.clips : (M.wantsOwnVideo(product) ? M.unusedVideos(product.id).slice(0, Math.max(0, roomAds - count)) : []);
  const clipsLeft = own ? 0 : (M.wantsOwnVideo(product) ? M.unusedVideos(product.id).length - clips.length : 0);
  const tg = (t) => telegram.send(t, { cat: 'publishing' }).catch((e) => log('error', 'تليجرام: ' + e.message));
  const tgT = (t) => telegram.send(t, { cat: 'targeting' }).catch((e) => log('error', 'تليجرام: ' + e.message));
  const carousel = M.imageAdMode(product) === 'carousel';
  const what = own
    ? [ownPlan.images.length && `${ownPlan.images.length} صورة من صورك${carousel && ownPlan.images.length >= 2 ? ' (في إعلان كاروسيل)' : ' (كل صورة إعلان)'}`, ownPlan.slideshow && 'فيديو slideshow من صورك', clips.length && `${clips.length} فيديو من فيديوهاتك (كل فيديو إعلان)`].filter(Boolean).join(' + ')
    : `${count} كريتف${withVideo ? ' (منهم فيديو واحد)' : ''}${carousel ? ' — الصور هتتجمع في إعلان كاروسيل' : ''}${clips.length ? ` + ${clips.length} فيديو من فيديوهاتك (كل فيديو إعلان)` : ''}`;
  await tg(publish
    ? `🎨 بدأت أشتغل على «${product.name}»\nهعمل: ${what}\nكل إعلان بميزانية ${product.budget_per_creative} ج/يوم.\n\nهبعتلك هنا مع كل إعلان يتنشر ⏳${(own ? ownPlan.skipped : clipsLeft) > 0 ? `\n⚠️ ${own ? ownPlan.skipped : clipsLeft} من صورك/فيديوهاتك هتستنى الدفعة الجاية عشان سقف الأمان` : ''}`
    : `🎨 بدأت أعمل لـ «${product.name}»: ${what} — من غير إعلانات (هيفضلوا مسودة).`);

  // الاستهداف التفصيلي (مرة واحدة للمنتج وبعدين بيتحفظ)
  try {
    const ints = await targeting.ensureInterests(product);
    const g = await targeting.ensureGeo(product);
    let est = null;
    try { est = await meta.forProduct(product, () => meta.audienceEstimate(meta.targetingFor(product))); }
    catch (e) {
      // لو السبب اهتمام فيسبوك لغاه: نشيله قبل ما نعمل الإعلانات ونحسب تاني
      const dropped = targeting.dropDeprecated(product, e.message);
      if (dropped.length) {
        await tgT(`🔧 «${product.name}»: فيسبوك لغى الاهتمام ${dropped.join('، ')} — شلته من الاستهداف`);
        try { est = await meta.forProduct(product, () => meta.audienceEstimate(meta.targetingFor(product))); } catch (e2) { log('warn', 'حجم الجمهور: ' + e2.message); }
      } else log('warn', 'حجم الجمهور: ' + e.message);
    }
    let warn = '';
    if (g.missing.length) warn += `\n⚠️ محافظات ملقتهاش في فيسبوك واتشالت: ${g.missing.join('، ')}${g.keys.length ? '' : ' — الإعلانات هتشتغل على مصر كلها'}`;
    if (!meta.advantageOn(product) && !ints.length) warn = '\n⚠️ ملقتش اهتمامات صالحة — الإعلانات هتشتغل على السن والنوع بس.';
    if (est && est.upper && est.upper < 100000) warn += '\n⚠️ الجمهور صغير — ممكن الإعلانات تبقى غالية. وسّع السن أو الاهتمامات من «تعديل».';
    if (goalOf(product) === 'website') {
      warn += meta.pixelId(product)
        ? '\n🛒 الهدف: Conversion — بيدوّر على الناس اللي هتشتري (بالبيكسل).'
        : '\n⚠️ الهدف: Traffic (ضغطات) لأن مفيش بيكسل لحساب المنتج ده في الإعدادات. حطه عشان يبقى Conversion.';
    }
    if (meta.accounts().length > 1) warn += `\n📣 الحساب الإعلاني: ${meta.accInfo(meta.accOf(product)).name}`;
    await tgT(`🎯 الاستهداف لـ «${product.name}»\n${targeting.describe(product, est)}${warn}`);
  } catch (e) {
    log('error', `الاستهداف «${product.name}»: ${e.message}`);
    await tgT(`⚠️ مقدرتش أجهز الاهتمامات لـ «${product.name}» (${e.message}) — هكمّل بالسن والنوع بس.`);
  }

  const created = [];   // كريتفات Gemini (محتاجة موافقتك)
  const ownIds = [];    // من صورك وفيديوهاتك (من غير موافقة)
  const imageFiles = [];
  const plan = own ? { images: [] } : await planConcepts(product, count, withVideo);
  if (own) ownIds.push(...await M.buildOwnImages(product, ownPlan, today));
  for (const concept of plan.images) {
    try {
      const img = await makeImage(product, concept, refs);
      const ext = img.mime.includes('jpeg') ? 'jpg' : 'png';
      const file = `p${product.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
      fs.writeFileSync(path.join(DATA_DIR, 'media', 'creatives', file), img.buffer);
      imageFiles.push(file);
      const basedOn = Number(String(concept.based_on || '').replace(/\D/g, '')) || null;
      const r = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal, based_on, scene_key)
        VALUES (?, ?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(product.id, today, concept.angle, concept.headline, concept.post_text, concept.image_prompt, JSON.stringify([file]), product.budget_per_creative, goalOf(product), basedOn, concept.scene_key || null);
      created.push(r.lastInsertRowid);
    } catch (e) {
      log('error', `«${product.name}» صورة فشلت: ${e.message}`);
    }
  }

  if (withVideo && plan.video) {
    // الفيديو ليه ٣ فريمات خاصة بيه (hook / details / offer) + صور البوستات في النص
    // الفريمات دي مبتتضافش لـ Shopify ولا بتتنشر كبوستات (بتتحفظ في كريتف الفيديو بس)
    const frames = {};
    const specs = (Array.isArray(plan.video.frames) ? plan.video.frames : []).slice(0, 3);
    for (const f of specs) {
      const role = ['hook', 'details', 'offer'].includes(f.role) ? f.role : (['hook', 'details', 'offer'].find((r) => !frames[r]) || 'details');
      if (frames[role] || !f.image_prompt) continue;
      try {
        const img = await makeImage(product, { ...f, price_badge: f.price_badge || product.price || '' }, refs);
        const file = `p${product.id}_${Date.now()}_v${role}_${Math.random().toString(36).slice(2, 6)}.${img.mime.includes('jpeg') ? 'jpg' : 'png'}`;
        fs.writeFileSync(path.join(DATA_DIR, 'media', 'creatives', file), img.buffer);
        frames[role] = file;
      } catch (e) {
        log('error', `«${product.name}» فريم الفيديو (${role}) فشل: ${e.message}`);
      }
    }
    const videoFiles = [frames.hook, ...imageFiles, frames.details, frames.offer].filter(Boolean);
    if (videoFiles.length < 3) log('warn', `«${product.name}»: الفيديو هيتعمل من ${videoFiles.length} صورة بس — هتتكرر لحد ٣`);
    if (videoFiles.length >= 2) {
      const r = db.prepare(`INSERT INTO creatives (product_id, batch_date, kind, angle, headline, post_text, image_prompt, files, daily_budget, ad_goal)
        VALUES (?, ?, 'video', ?, ?, ?, ?, ?, ?, ?)`).run(product.id, today, plan.video.angle, plan.video.headline, plan.video.post_text,
        specs.map((f) => `[${f.role}] ${f.image_prompt || ''}`).join('\n') || null, JSON.stringify(videoFiles), product.budget_per_creative, goalOf(product));
      created.push(r.lastInsertRowid);
    }
  }

  if (clips.length) ownIds.push(...await M.buildClips(product, clips, today));

  if (!created.length && !ownIds.length) {
    await tg(`❌ «${product.name}»: مفيش ولا كريتف اتعمل — شوف «السجل» في اللوحة.`);
    return { created: 0, published: 0 };
  }
  if (!own && created.length < count) await tg(`⚠️ اتعمل ${created.length} من ${count} كريتف بس (الباقي فشل في الصور — التفاصيل في السجل).`);

  // موافقة الصور: صور Gemini بتقف هنا لحد ما توافق (من اللوحة أو تليجرام) — ومفيش حاجة بتتنشر على Shopify ولا فيسبوك قبلها
  // صورك وفيديوهاتك مش محتاجين موافقة: لو فيه صور Gemini مستنية، بيستنوا معاها (متوافق عليهم) ويتنشروا مع بعض
  const review = require('./review');
  if (review.enabled() && !skipReview && created.length) {
    const page = onCreated ? 'pipeline' : (addToPage && product.shopify_product_id && product.shopify_status === 'active') ? 'add' : null;
    await review.hold(product, created, { page, ads: !!publish }, ownIds);
    return { created: created.length + ownIds.length, published: 0, review: true };
  }
  created.push(...ownIds);

  if (onCreated) await onCreated(created);
  else if (addToPage && product.shopify_product_id && product.shopify_status === 'active') {
    // صور الكريتف الجديد (صور بس، من غير الفيديو) تتضاف لصفحة Shopify — كل صورة متعلّمة برقم الكريتف
    try {
      const n = await require('./shopifyProduct').addCreatives(product.id, created);
      if (n) await tg(`🖼 ضفت ${n} صورة من كريتف النهارده لصفحة «${product.name}» على Shopify\n🔗 ${product.shop_url}`);
    } catch (e) {
      log('error', `صور Shopify «${product.name}»: ${e.message}`);
      await tg(`⚠️ مقدرتش أضيف صور كريتف النهارده لصفحة Shopify — «${product.name}»: ${e.message}\n(الإعلانات هتكمّل عادي)`);
    }
  }
  if (!publish) {
    await tg(`🖼 اتعمل ${created.length} كريتف لـ «${product.name}» ومستنيين النشر (مسودة).\nتشوفهم في كارت المنتج أو صفحة «الكريتفات».`);
    return { created: created.length, published: 0 };
  }
  return publishWithReport(product, created);
}

// بينشر كريتفات كإعلانات ويبعت «✅ تم الإعلان X من N» مع كل واحد
async function publishWithReport(product, created) {
  const tg = (t) => telegram.send(t, { cat: 'publishing' }).catch((e) => log('error', 'تليجرام: ' + e.message));
  let ok = 0;
  created = require('./media').groupCarousel(product, created);
  for (let i = 0; i < created.length; i++) {
    const id = created[i];
    const good = await publishCreative(id);
    const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(id);
    const n = `${i + 1} من ${created.length}`;
    if (good) {
      ok++;
      const cap = `✅ تم الإعلان ${n} — «${product.name}»\n${require('./media').kindLabel(c.kind)} · C${c.id} · ${c.daily_budget} ج/يوم\n📝 ${c.headline || ''}${c.ad_desc ? `\n📄 ${c.ad_desc}` : ''}\n💡 الزاوية: ${c.angle || '-'}${c.based_on ? `\n🔁 تطوير للكسبان C${c.based_on}` : '\n🆕 زاوية جديدة للتجربة'}`;
      const file = JSON.parse(c.files || '[]')[0];
      // الفيديو: نبعته نفسه لو فيسبوك ادّانا لينكه، وإلا أول صورة منه
      const vsrc = ['video', 'clip'].includes(c.kind) && c.meta_video_id ? await require('../clients/meta').videoSource(c.meta_video_id) : null;
      const photo = c.kind === 'clip' ? null : file; // الفيديو المرفوع ملفه فيديو مش صورة
      if (vsrc) await telegram.sendVideo(vsrc, cap, { cat: 'publishing' }).catch(() => (photo ? telegram.sendPhoto(publicUrl('creatives/' + photo), cap, { cat: 'publishing' }) : tg(cap)).catch(() => tg(cap)));
      else if (photo) await telegram.sendPhoto(publicUrl('creatives/' + file), cap, { cat: 'publishing' }).catch(() => tg(cap));
      else await tg(cap);
    } else {
      await tg(`❌ الإعلان ${n} فشل — C${c.id}\n${(c.error || '').slice(0, 300)}`);
    }
  }
  await tg(`🏁 خلصت «${product.name}»: ${ok} من ${created.length} إعلان اتنشر.${ok ? '\nراجعهم في Ads Manager وفي صفحة «الكريتفات».' : ''}`);
  return { created: created.length, published: ok };
}

async function runDaily({ productId, force = false } = {}) {
  return withLock('generate', async () => {
    if (settings.get('automation_enabled') !== '1' && !productId) return { skipped: 'الأتمتة متوقفة' };
    const products = productId
      ? db.prepare('SELECT * FROM products WHERE id=?').all(productId)
      : db.prepare("SELECT * FROM products WHERE mode='active'").all();
    const lines = [];
    for (const p of products) {
      try {
        // «صوري بس» ومفيش جديد: مش غلط — مفيش حاجة تتعمل النهارده
        const M = require('./media');
        if (M.mediaSource(p) === 'own' && !M.unusedImages(p.id).length && !(M.wantsOwnVideo(p) && M.unusedVideos(p.id).length)) {
          lines.push(`• ${p.name}: 📸 مفيش صور أو فيديوهات جديدة من عندك — ارفع جديد عشان يتعمل إعلانات`);
          continue;
        }
        // نفس فحص زرار النشر: لو البيكسل/الرصيد/الحساب فيهم مشكلة منصرفش على كريتفات هتفشل
        const pf = await require('./pipeline').preflight(p.id, { creative: true, shopify: false, ads: true });
        if (pf.errors.length) { lines.push(`• ${p.name}: ⛔ موقف (متصرفش حاجة)\n   - ${pf.errors.join('\n   - ')}`); continue; }
        const r = await generateForProduct(p, { force, addToPage: !productId });
        lines.push(r.skipped ? `• ${p.name}: ${r.skipped}` : r.review ? `• ${p.name}: 👀 ${r.created} كريتف مستنيين موافقتك` : `• ${p.name}: ${r.published}/${r.created} كريتف اتنشر`);
      } catch (e) {
        log('error', `توليد «${p.name}»: ${e.message}`);
        lines.push(`• ${p.name}: ❌ ${e.message}`);
      }
    }
    if (lines.length) {
      const total = committedBudget();
      await telegram.send(`🎨 كريتفات النهارده (${cairoDate()})\n${lines.join('\n')}\n\n💰 إجمالي ميزانيات الإعلانات الشغالة: ${Math.round(total)} ج/يوم`, { cat: 'publishing' }).catch((e) => log('error', e.message));
    }
    return { lines };
  });
}

module.exports = { runDaily, generateForProduct, publishWithReport, committedBudget };
