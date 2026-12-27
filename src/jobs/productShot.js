// صورة إعلانية جديدة لمنتج حقيقي من صوره (Gemini) — للمونتاج ولصور صفحة Shopify
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('../db');
const MIME = { '.png': 'image/png', '.webp': 'image/webp' };
const SCENES = [
  'the product in use or placed naturally in a bright, tidy modern Egyptian home, in the room where it is normally used, soft daylight from a window',
  'a clean hero shot of the product on a simple surface with a soft warm backdrop and gentle shadow, premium studio lighting',
  'a close-up three-quarter view of the product that shows its material and details, shallow depth of field, softly blurred home background',
  'the product seen from slightly above in a real everyday setting with a few relevant everyday objects around it, warm evening light',
];
const str = (s, n) => String(s ?? '').slice(0, n);
// files: مسارات صور المنتج الأصلية (أول 3) · i: رقم الصورة من 1 (كل رقم مشهد)
function shot({ files, name, category, i, aspectRatio, vertical }) {
  const refImages = files.slice(0, 3).map((f) => ({ mime: MIME[path.extname(f).toLowerCase()] || 'image/jpeg', data: fs.readFileSync(f) }));
  return require('../clients/gemini').generateImage({ refImages, aspectRatio, prompt: `Photorealistic ${vertical ? 'vertical advertising' : 'e-commerce product page'} photo of the exact product shown in the reference images (${str(name, 150)}${category ? ', ' + str(category, 60) : ''}).
Scene: ${SCENES[(i - 1) % SCENES.length]}.
Keep the product identical to the references: same shape, proportions, colors, material, parts and printed details. Do not add, remove or redesign any part, and do not show features that are not visible in the references. Realistic size compared to its surroundings.
Show one product only. No text, no captions, no prices, no logos or watermarks, no phone numbers, and no supplier branding from the background. No faces.` });
}

// ───── صور صفحة Shopify من Gemini: بتتحفظ في «صور صفحة Shopify» علشان تراجعها قبل النشر ─────
const busy = new Set();
// replace: رقم الصورة اللي تتبدّل (نفس المكان، والقديمة بتتمسح بعد ما الجديدة تنجح بس) · عمود gen = رقم المشهد، علشان كل مرة مشهد مختلف
async function forShop(id, replace) {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND deleted_at IS NULL').get(Number(id));
  if (!p) throw new Error('المنتج مش موجود');
  // لو الصفحة موجودة الصورة بتنزل عليها على طول — والمتولدة لازم تتراجع الأول
  if (p.shopify_product_id || String(p.shop_url || '').trim()) throw new Error('صفحة Shopify موجودة بالفعل — التوليد هنا قبل عمل الصفحة بس، علشان تراجع الصور الأول');
  const n = db.prepare('SELECT COUNT(*) n, COALESCE(MAX(gen),0) g FROM shop_images WHERE product_id=?').get(p.id);
  const old = replace ? db.prepare('SELECT * FROM shop_images WHERE id=? AND product_id=? AND gen>0').get(Number(replace), p.id) : null;
  if (replace && !old) throw new Error('الصورة دي اتمسحت أو مش متولدة');
  if (!old && n.n >= 15) throw new Error('15 صورة بالكتير للصفحة');
  const dir = path.join(DATA_DIR, 'media', 'products'), bank = path.join(DATA_DIR, 'media', 'bank');
  const of = (sql, d) => db.prepare(sql).all(p.id).map((x) => path.join(d, x.file)).filter((f) => fs.existsSync(f));
  let files = of('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 3', dir);
  if (!files.length) files = of('SELECT file FROM shop_images WHERE product_id=? AND gen=0 ORDER BY id LIMIT 3', dir);
  if (!files.length) files = of("SELECT m.file FROM bank_media m JOIN bank_products b ON b.id=m.bank_id WHERE b.product_id=? AND m.kind='image' AND m.gone=0 AND m.review=0 AND m.file IS NOT NULL ORDER BY m.ord LIMIT 3", bank);
  if (!files.length) throw new Error('مفيش صورة للمنتج نولّد منها — ارفع صورة الأول');
  if (busy.has(p.id)) throw new Error('فيه صورة بتتولد دلوقتي — استناها تخلص');
  busy.add(p.id);
  try {
    const { buffer, mime } = await shot({ files, name: p.name, i: n.g + 1, aspectRatio: '1:1' });
    const file = `p${p.id}_gem_${Date.now()}.${/png/.test(mime) ? 'png' : /webp/.test(mime) ? 'webp' : 'jpg'}`;
    fs.writeFileSync(path.join(dir, file), buffer);
    if (old && db.prepare('UPDATE shop_images SET file=?, gen=? WHERE id=?').run(file, n.g + 1, old.id).changes) {
      fs.rmSync(path.join(dir, old.file), { force: true });
      return { ok: true, id: old.id, file, message: '✨ الصورة اتبدلت' };
    }
    const id = db.prepare('INSERT INTO shop_images (product_id, file, gen) VALUES (?,?,?)').run(p.id, file, n.g + 1).lastInsertRowid;
    return { ok: true, id, file, message: '✨ الصورة اتولدت — راجعها قبل النشر' };
  } finally { busy.delete(p.id); }
}
module.exports = { shot, forShop };
