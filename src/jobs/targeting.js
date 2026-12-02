// الاستهداف التفصيلي: Claude بيقترح اهتمامات مناسبة للمنتج، وبنجيب الـ IDs الحقيقية بتاعتها من فيسبوك.
// النتيجة بتتحفظ على المنتج، وبتتعمل تاني بس لو غيّرت الاهتمامات من «تعديل».
const { db, log } = require('../db');
const settings = require('../settings');
const claude = require('../clients/claude');
const meta = require('../clients/meta');

async function suggestKeywords(product) {
  const goal = product.ad_goal === 'website' ? 'شراء من موقع البراند' : 'رسايل على البيدج للطلب';
  const text = await claude.ask({
    maxTokens: 800,
    system: 'انت خبير استهداف إعلانات فيسبوك في السوق المصري. بترجّع JSON بس.',
    messages: [{ role: 'user', content: `منتج ملابس مصري:
الاسم: ${product.name}
الوصف: ${product.description || '-'}
السعر: ${product.price || '-'}
السن: ${product.age_min || 18}-${product.age_max || 45} · النوع: ${product.genders || 'all'}
الهدف: ${goal}

اقترح 10 اهتمامات (Interests) من اللي موجودة فعلًا في Meta Ads، بالإنجليزي وبنفس أسمائها في فيسبوك، تجيب ناس هتشتري المنتج ده في مصر.
نوّع بين: نوع اللبس (مثلاً Hoodie, Streetwear)، الموضة والبراندات المشابهة (مثلاً Fashion, Zara, H&M, Nike)، والتسوق (Online shopping).
متحطش اهتمامات واسعة جدًا بس ولا ضيقة جدًا. رجّع: {"interests":["...", "..."]}` }],
  });
  return (claude.extractJson(text).interests || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
}

// بيرجّع الاهتمامات الجاهزة للمنتج (من الكاش أو بيعملها)
async function ensureInterests(product) {
  if (meta.advantageOn(product)) return [];
  const cached = meta.parseInterests(product.interests);
  if (cached.length) return cached;

  let keywords = String(product.interest_keywords || '').split(/[,،\n]/).map((s) => s.trim()).filter(Boolean);
  if (!keywords.length) {
    keywords = await suggestKeywords(product);
    db.prepare('UPDATE products SET interest_keywords=? WHERE id=?').run(keywords.join(', '), product.id);
  }

  const found = [];
  const seen = new Set();
  for (const k of keywords) {
    try {
      const res = await meta.searchInterest(k);
      // الأفضل: نفس الاسم بالظبط، وإلا أول نتيجة
      const hit = res.find((r) => r.name.toLowerCase() === k.toLowerCase()) || res[0];
      if (hit && !seen.has(hit.id)) { seen.add(hit.id); found.push(hit); }
      else if (!hit) log('warn', `«${product.name}»: الاهتمام «${k}» مش موجود في فيسبوك — اتشال`);
    } catch (e) { log('warn', `بحث الاهتمام «${k}»: ${e.message}`); }
  }
  db.prepare('UPDATE products SET interests=? WHERE id=?').run(JSON.stringify(found), product.id);
  product.interests = JSON.stringify(found);
  return found;
}

// ملخص الاستهداف بالعربي (للتليجرام)
function describe(product, estimate) {
  const t = meta.targetingFor(product);
  const g = { male: 'رجالة', female: 'ستات' }[product.genders] || 'رجالة وستات';
  const ints = meta.parseInterests(product.interests);
  const lines = [
    `📍 مصر`,
    meta.advantageOn(product)
      ? `🎚 Advantage+ (فيسبوك بيوسّع) · السن المقترح ${product.age_min}-${product.age_max}`
      : `👤 ${t.age_min}-${t.age_max} سنة · ${g}`,
  ];
  if (ints.length) lines.push(`🎯 الاهتمامات (أي واحد منهم): ${ints.map((i) => i.name).join('، ')}`);
  if (estimate && estimate.upper) lines.push(`👥 حجم الجمهور التقريبي: ${fmt(estimate.lower)} - ${fmt(estimate.upper)}`);
  return lines.join('\n');
}
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' مليون' : n >= 1e3 ? Math.round(n / 1e3) + ' ألف' : String(n));

// بيطبّق الاستهداف الجديد للمنتج على كل الـ ad sets الشغالة
async function applyToLive(productId) {
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  await ensureInterests(product);
  const t = meta.targetingFor(product);
  const live = db.prepare("SELECT id, meta_adset_id FROM creatives WHERE product_id=? AND status IN ('live','paused') AND meta_adset_id IS NOT NULL").all(productId);
  const errors = [];
  for (const c of live) await meta.setTargeting(c.meta_adset_id, t).catch((e) => errors.push(`C${c.id}: ${e.message}`));
  db.prepare("UPDATE products SET targeting_changed_at=datetime('now') WHERE id=?").run(productId);
  return { updated: live.length - errors.length, errors };
}

// ملخص الاستهداف الحالي للمنتج (للتحليل)
function snapshot(product) {
  return {
    advantage_plus: meta.advantageOn(product),
    age: `${product.age_min}-${product.age_max}`,
    genders: product.genders,
    interests: meta.parseInterests(product.interests).map((i) => ({ name: i.name, size: i.size })),
    last_changed: product.targeting_changed_at || null,
  };
}

module.exports = { ensureInterests, describe, suggestKeywords, applyToLive, snapshot };
