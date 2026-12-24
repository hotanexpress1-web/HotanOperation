// سلة المنتجات: «🗑 امسح» بيحط المنتج في السلة 30 يوم (تقدر ترجّعه)، وبعدها بيتمسح نهائي.
// مع المسح: إعلاناته الشغالة بتتوقف، المنتج بيتقفل (off)، وصفحته على Shopify بتتحول مسودة لو كانت منشورة.
const fs = require('fs');
const path = require('path');
const { db, log, DATA_DIR } = require('../db');

const DAYS = 30;
const get = (id) => db.prepare('SELECT * FROM products WHERE id=?').get(id);

async function trash(id) {
  const p = get(id);
  if (!p) throw new Error('المنتج مش موجود');
  if (p.deleted_at) throw new Error('المنتج في السلة بالفعل');
  const busy = db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='publishing'").get(id).n;
  if (busy) throw new Error(`فيه ${busy} إعلان بيتنشر دلوقتي — استنى النشر يخلص وبعدين امسح`);

  // 1) وقف الإعلانات الشغالة — لو واحد فشل منكمّلش (عشان ميفضلش إعلان بيصرف على منتج مستخبي)
  const { setCreativeStatus } = require('./analyze');
  const live = db.prepare("SELECT * FROM creatives WHERE product_id=? AND status='live'").all(id);
  const errors = [];
  for (const c of live) await setCreativeStatus(c, false).catch((e) => errors.push(`C${c.id}: ${e.message}`));
  if (errors.length) throw new Error(`مقدرتش أوقف كل الإعلانات، فالمنتج متمسحش:\n• ${errors.join('\n• ')}`);

  // 2) الصور اللي مستنية موافقتك متتنشرش
  db.prepare("UPDATE creatives SET status='rejected' WHERE product_id=? AND status='review'").run(id);

  // 3) صفحة Shopify ← مسودة (لو كانت منشورة)
  let shop = '', wasActive = false;
  if (p.shopify_product_id && p.shopify_status === 'active') {
    try {
      await require('../clients/shopify').draftProduct(p.shopify_product_id);
      wasActive = true; shop = '\n🛒 صفحته على Shopify بقت مسودة';
    } catch (e) {
      log('error', `Shopify مسودة «${p.name}»: ${e.message}`);
      shop = `\n⚠️ صفحة Shopify متحولتش مسودة: ${e.message} — حوّلها بإيدك من Shopify`;
    }
  }

  db.prepare("UPDATE products SET deleted_at=datetime('now'), mode='off', trash_shopify=? WHERE id=?").run(wasActive ? 'active' : null, id);
  log('info', `المنتج «${p.name}» #${id} اتحط في السلة (${live.length} إعلان اتوقف)`);
  return { ok: true, message: `🗑 «${p.name}» اتنقل للسلة — تقدر ترجّعه خلال ${DAYS} يوم${live.length ? `\n⏸ اتوقف ${live.length} إعلان` : ''}${shop}` };
}

async function restore(id) {
  const p = get(id);
  if (!p || !p.deleted_at) throw new Error('المنتج مش في السلة');
  db.prepare('UPDATE products SET deleted_at=NULL, trash_shopify=NULL WHERE id=?').run(id);
  let shop = '';
  if (p.trash_shopify === 'active' && p.shopify_product_id) {
    try {
      const url = await require('../clients/shopify').publishProduct(p.shopify_product_id);
      db.prepare('UPDATE products SET shop_url=? WHERE id=?').run(url, id);
      shop = '\n🛒 صفحته على Shopify اتنشرت تاني';
    } catch (e) {
      log('error', `Shopify نشر «${p.name}» تاني: ${e.message}`);
      shop = `\n⚠️ صفحة Shopify لسه مسودة: ${e.message}`;
    }
  }
  log('info', `المنتج «${p.name}» #${id} رجع من السلة`);
  return { ok: true, message: `↩️ «${p.name}» رجع للرئيسية — مقفول، والإعلانات متوقفة لحد ما تشغلها بنفسك${shop}` };
}

// المسح النهائي: المنتج وكريتفاته وأرقامه (cascade) + ملفات الصور والفيديوهات
function purge(id) {
  const p = get(id);
  if (!p) return false;
  const files = [
    ...db.prepare('SELECT file FROM product_images WHERE product_id=?').all(id).map((r) => path.join('products', r.file)),
    ...db.prepare('SELECT file FROM shop_images WHERE product_id=?').all(id).map((r) => path.join('products', r.file)),
    ...db.prepare('SELECT file FROM product_videos WHERE product_id=?').all(id).map((r) => path.join('products', r.file)),
  ];
  for (const c of db.prepare('SELECT files FROM creatives WHERE product_id=?').all(id)) {
    try { for (const f of JSON.parse(c.files || '[]')) if (f) files.push(path.join('creatives', path.basename(String(f)))); } catch {}
  }
  db.prepare('DELETE FROM products WHERE id=?').run(id);
  for (const f of files) fs.rmSync(path.join(DATA_DIR, 'media', f), { force: true });
  log('info', `المنتج «${p.name}» #${id} اتمسح نهائي`);
  return true;
}

function forever(id) {
  const p = get(id);
  if (!p || !p.deleted_at) throw new Error('حط المنتج في السلة الأول');
  purge(id);
  return { ok: true, message: `❌ «${p.name}» اتمسح نهائي` };
}

function list() {
  const img = db.prepare('SELECT file FROM product_images WHERE product_id=? ORDER BY id LIMIT 1');
  return db.prepare('SELECT id, name, price, deleted_at, trash_shopify FROM products WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all().map((p) => {
    const gone = Date.parse(p.deleted_at.replace(' ', 'T') + 'Z') + DAYS * 86400000;
    return { ...p, image: img.get(p.id)?.file || null, days_left: Math.max(0, Math.ceil((gone - Date.now()) / 86400000)) };
  });
}

// كل يوم: اللي عدّى عليه 30 يوم في السلة بيتمسح نهائي
function purgeOld() {
  const old = db.prepare(`SELECT id FROM products WHERE deleted_at IS NOT NULL AND deleted_at <= datetime('now', '-${DAYS} days')`).all();
  for (const r of old) { try { purge(r.id); } catch (e) { log('error', `مسح نهائي #${r.id}: ${e.message}`); } }
  return old.length;
}

// مسح إعلان فشل أو مسودة (عمره ما اشتغل على فيسبوك) — وصورك/فيديوهاتك اللي اتعمل بيها ترجع «جديدة» عشان تتستخدم تاني
async function deleteCreative(id) {
  const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(id);
  if (!c) throw new Error('الإعلان مش موجود');
  if (!['failed', 'draft'].includes(c.status) || c.meta_ad_id) throw new Error('ينفع تمسح الإعلان اللي فشل أو اللي لسه منشرش بس');
  const group = [c, ...db.prepare("SELECT * FROM creatives WHERE grouped_in=? AND status='grouped'").all(id)];
  for (const g of group) {
    if (g.on_shopify) await require('./shopifyProduct').removeCreative(g.id).catch((e) => log('warn', `شيل C${g.id} من Shopify: ${e.message}`));
  }
  const files = new Set();
  for (const g of group) { try { for (const f of JSON.parse(g.files || '[]')) if (f) files.add(path.basename(String(f))); } catch {} }
  const ids = group.map((g) => g.id);
  db.prepare(`DELETE FROM creatives WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
  // الملف لو مش مستخدم في إعلان تاني: يتمسح، وصورتك/فيديوك الأصلي يرجع «جديد»
  const usedElsewhere = db.prepare("SELECT 1 FROM creatives WHERE product_id=? AND status NOT IN ('rejected') AND files LIKE ? LIMIT 1");
  let freed = 0;
  for (const f of files) {
    if (usedElsewhere.get(c.product_id, `%"${f}"%`)) continue;
    const m = f.match(/^(own|clip)_(.+)$/);
    if (m) freed += db.prepare(`UPDATE ${m[1] === 'own' ? 'product_images' : 'product_videos'} SET ad_used=0 WHERE product_id=? AND file=? AND ad_used=1`).run(c.product_id, m[2]).changes;
    fs.rmSync(path.join(DATA_DIR, 'media', 'creatives', f), { force: true });
  }
  log('info', `C${id} (${c.status}) اتمسح${freed ? ` — ${freed} صورة/فيديو رجعوا جداد` : ''}`);
  return { ok: true, freed, message: `🗑 C${id} اتمسح${freed ? ` — ${freed} من صورك/فيديوهاتك رجعت جديدة وتقدر تعمل بيها إعلان تاني` : ''}` };
}

module.exports = { trash, restore, forever, list, purgeOld, deleteCreative, DAYS };
