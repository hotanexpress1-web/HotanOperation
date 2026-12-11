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
الوصف: ${product.description || '-'}${product.creative_notes ? `\nتعليمات صاحب البراند عن المنتج: ${product.creative_notes}` : ''}
السعر: ${product.price || '-'}
السن: ${product.age_min || 18}-${product.age_max || 45} · النوع: ${product.genders || 'all'}
الهدف: ${goal}

اقترح 10 اهتمامات (Interests) من اللي موجودة فعلًا في Meta Ads، بالإنجليزي وبنفس أسمائها في فيسبوك، تجيب ناس هتشتري المنتج ده في مصر.
نوّع بين: نوع اللبس (مثلاً Hoodie, Streetwear)، الموضة والبراندات المشابهة (مثلاً Fashion, Zara, H&M, Nike)، والتسوق (Online shopping).
متحطش اهتمامات واسعة جدًا بس ولا ضيقة جدًا.
خد بالك: ده منتج لبس، وكلمات في الاسم زي «غطس» و«ليكرا» و«بوليستر» و«ميلتون» و«فيسكوز» و«قطن» و«تريكو» و«جبردين» أسماء خامات في السوق المصري مش نشاط — «بنطلون غطس» يعني بنطلون بقماش غطس (ستريتش)، مش لبس سباحة أو غوص. استهدف ناس هتلبس المنتج ده مش هواة النشاط. رجّع: {"interests":["...", "..."]}` }],
  });
  return (claude.extractJson(text).interests || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
}

// بيرجّع الاهتمامات الجاهزة للمنتج (من الكاش أو بيعملها)
// من 11 ديسمبر 2026: الإعلانات من غير اهتمامات خالص (جمهور ذكي أو سن مظبوط بس)، فمبقاش فيه بحث اهتمامات
async function ensureInterests(product) {
  return [];
  // eslint-disable-next-line no-unreachable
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

// بيجيب keys فيسبوك للمحافظات المختارة ويحفظها على المنتج — بيرجّع اللي ملقاهوش
const geo = require('../geo');
async function ensureGeo(product) {
  const wanted = geo.list(product.geo_regions);
  if (!wanted.length) {
    if (product.geo_keys) { db.prepare('UPDATE products SET geo_keys=NULL WHERE id=?').run(product.id); product.geo_keys = null; }
    return { keys: [], missing: [] };
  }
  const cached = meta.parseInterests(product.geo_keys);
  if (cached.length && wanted.every((id) => cached.some((k) => k.id === id))) {
    const mine = cached.filter((k) => wanted.includes(k.id));
    return { keys: mine.filter((k) => k.key), missing: mine.filter((k) => !k.key).map((k) => k.ar) };
  }
  const keys = [], missing = [];
  for (const id of wanted) {
    const g = geo.BY_ID.get(id);
    let hit = null;
    for (const q of g.q) {
      try { const r = await meta.searchRegion(q); if (r.length) { hit = r[0]; break; } } catch (e) { log('warn', `بحث المحافظة «${g.ar}»: ${e.message}`); }
    }
    if (hit) keys.push({ id, key: String(hit.key), name: hit.name, ar: g.ar });
    else missing.push(g.ar);
  }
  // اللي ملقيناهوش بيتحفظ من غير key عشان منبحثش عنه تاني مع كل إعلان
  const store = [...keys, ...wanted.filter((id) => !keys.some((k) => k.id === id)).map((id) => ({ id, key: null, ar: geo.BY_ID.get(id).ar }))];
  db.prepare('UPDATE products SET geo_keys=? WHERE id=?').run(JSON.stringify(store), product.id);
  product.geo_keys = JSON.stringify(store);
  if (missing.length) log('warn', `«${product.name}»: محافظات ملقتهاش في فيسبوك: ${missing.join('، ')}`);
  return { keys, missing };
}

// ملخص الاستهداف بالعربي (للتليجرام)
function describe(product, estimate) {
  const t = meta.targetingFor(product);
  const g = { male: 'رجالة', female: 'ستات' }[product.genders] || 'رجالة وستات';
  const ints = meta.parseInterests(product.interests);
  const wanted = geo.list(product.geo_regions);
  const keys = meta.parseInterests(product.geo_keys).filter((k) => k.key);
  const lines = [
    wanted.length && keys.length ? `📍 ${keys.map((k) => k.ar || k.name).join('، ')}` : `📍 مصر كلها`,
    meta.advantageOn(product)
      ? `🎚 جمهور ذكي (Advantage+) · من ${t.age_min} سنة وطالع · السن المقترح ${product.age_min}-${product.age_max}`
      : `👤 سن مظبوط: ${t.age_min}-${t.age_max} سنة · ${g}`,
    '📱 موبايل بس · فيسبوك وإنستجرام (من غير ماركت بليس، العمود اليمين، ثريدز، حالة واتساب، Audience Network)',
  ];
  void ints;
  if (estimate && estimate.upper) lines.push(`👥 حجم الجمهور التقريبي: ${fmt(estimate.lower)} - ${fmt(estimate.upper)}`);
  return lines.join('\n');
}
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' مليون' : n >= 1e3 ? Math.round(n / 1e3) + ' ألف' : String(n));

// بيطبّق الاستهداف الجديد للمنتج على كل الـ ad sets الشغالة
async function applyToLive(productId) {
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
  await ensureInterests(product);
  await ensureGeo(product);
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
    governorates: geo.list(product.geo_regions).length ? geo.names(geo.list(product.geo_regions)) : 'مصر كلها',
    interests: meta.parseInterests(product.interests).map((i) => ({ name: i.name, size: i.size })),
    last_changed: product.targeting_changed_at || null,
  };
}

// فيسبوك بيلغي/يدمج اهتمامات (زي Pull&Bear) — الإعلان بيترفض برسالة فيها deprecated_interest_id
// بنشيل الاهتمامات دي من المنتج ونرجّع عددهم (0 = الخطأ مش بسببها)
function dropDeprecated(product, message) {
  const ids = [...String(message || '').matchAll(/deprecated_interest_id"?\s*:\s*"?(\d+)/g)].map((x) => x[1]);
  if (!ids.length) return [];
  const list = meta.parseInterests(product.interests);
  const removed = list.filter((i) => ids.includes(String(i.id)));
  const keep = list.filter((i) => !ids.includes(String(i.id)));
  db.prepare('UPDATE products SET interests=? WHERE id=?').run(JSON.stringify(keep), product.id);
  product.interests = JSON.stringify(keep);
  log('warn', `«${product.name}»: شلت اهتمامات فيسبوك لغاها: ${removed.map((i) => i.name).join('، ') || ids.join('، ')}`);
  return removed.length ? removed.map((i) => i.name) : ids;
}

module.exports = { ensureInterests, ensureGeo, describe, suggestKeywords, applyToLive, snapshot, dropDeprecated };
