// موافقة الصور قبل النشر (إعداد image_approval):
// الكريتفات الجديدة بتتعمل وتقف في حالة review ← توافق أو ترفض كل صورة (من اللوحة أو تليجرام)
// ← لما الدفعة كلها تتحسم: الموافق عليها بس بتتحط على Shopify وتتعمل إعلانات، والمرفوضة بتتشال (ومن Shopify لو كانت هناك)
const { db, log } = require('../db');
const settings = require('../settings');
const telegram = require('../clients/telegram');
const { publicUrl, withLock } = require('./util');

const enabled = () => settings.get('image_approval') !== '0';
const tg = (t, extra = {}) => telegram.send(t, { cat: 'review', ...extra }).catch((e) => log('error', 'تليجرام: ' + e.message));
const panelUrl = () => (process.env.PUBLIC_URL || '').replace(/\/$/, '');

// plan: { page: 'pipeline' | 'add' | null, ads: true/false }
// approved = كريتفات من صورك/فيديوهاتك: مش محتاجة موافقة، بس بتستنى الدفعة عشان تتنشر معاها
async function hold(product, ids, plan, approved = []) {
  const st = db.prepare("UPDATE creatives SET status='review', review_ok=NULL, review_plan=? WHERE id=?");
  for (const id of ids) st.run(JSON.stringify(plan), id);
  const ok = db.prepare("UPDATE creatives SET status='review', review_ok=1, review_plan=? WHERE id=?");
  for (const id of approved) ok.run(JSON.stringify(plan), id);
  const after = [plan.page && '🛒 تتضاف لصفحة Shopify', plan.ads && '📣 تتعمل إعلانات'].filter(Boolean).join(' و') || 'تفضل مسودة';
  await tg(`👀 «${product.name}»: اتعمل ${ids.length} كريتف ومستنيين موافقتك قبل أي نشر\nبعد الموافقة الصور الموافق عليها بس هـ${after}.${approved.length ? `\n(ومعاهم ${approved.length} من صورك/فيديوهاتك — دول متوافق عليهم وهيتنشروا مع الدفعة)` : ''}\n\nدوس ✅ أو ❌ تحت كل صورة، أو راجعهم من كارت المنتج في اللوحة${panelUrl() ? `:\n${panelUrl()}` : '.'}`);
  for (const id of ids) {
    const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(id);
    const file = JSON.parse(c.files || '[]')[0];
    const cap = `C${c.id} · ${require('./media').kindLabel(c.kind)} — «${product.name}»\n📝 ${c.headline || ''}\n💡 ${c.angle || '-'}`;
    const kb = { reply_markup: { inline_keyboard: [[{ text: '✅ تمام', callback_data: `rv:${c.id}:yes` }, { text: '❌ امسحها', callback_data: `rv:${c.id}:no` }]] } };
    if (file) await telegram.sendPhoto(publicUrl('creatives/' + file), cap, { cat: 'review', ...kb }).catch(() => tg(cap, kb));
    else await tg(cap, kb);
  }
  await tg(`«${product.name}» — أو احسمهم كلهم مرة واحدة:`, { reply_markup: { inline_keyboard: [[{ text: '✅ وافق على الباقي كله', callback_data: `rva:${product.id}:yes` }, { text: '❌ ارفض الباقي', callback_data: `rva:${product.id}:no` }]] } });
}

// رفض: الصورة متتنشرش، ولو كانت على Shopify تتشال من هناك
async function rejectOne(c) {
  db.prepare("UPDATE creatives SET status='rejected', review_ok=0 WHERE id=?").run(c.id);
  if (c.on_shopify) await require('./shopifyProduct').removeCreative(c.id).catch((e) => log('warn', `شيل C${c.id} من Shopify: ${e.message}`));
}

// decisions: { [creativeId]: true/false }
async function decide(productId, decisions) {
  let ok = 0, no = 0;
  for (const [id, yes] of Object.entries(decisions)) {
    const c = db.prepare("SELECT * FROM creatives WHERE id=? AND product_id=? AND status='review'").get(Number(id), productId);
    if (!c) continue;
    if (yes) { db.prepare('UPDATE creatives SET review_ok=1 WHERE id=?').run(c.id); ok++; }
    else { await rejectOne(c); no++; }
  }
  const left = pendingCount(productId);
  // لما الدفعة تتحسم: النشر بيكمّل في الخلفية (ممكن ياخد دقايق) والنتيجة على تليجرام
  if (!left && (ok || no)) finishLater(productId);
  return { ok, no, left, started: !left && (ok || no) > 0 };
}

async function decideRest(productId, yes) {
  const ids = db.prepare("SELECT id FROM creatives WHERE product_id=? AND status='review' AND review_ok IS NULL").all(productId).map((r) => r.id);
  return decide(productId, Object.fromEntries(ids.map((id) => [id, yes])));
}

const pendingCount = (productId) => db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='review' AND review_ok IS NULL").get(productId).n;

// لو النشر لسه ماسك المنتج (مثلاً وافقت بسرعة قبل ما زرار النشر يخلص) نستنى ونحاول تاني
function finishLater(productId, tries = 0) {
  finish(productId).then((r) => log('info', `موافقة الصور #${productId}: ${r}`)).catch((e) => {
    if (/شغالة دلوقتي/.test(e.message) && tries < 60) return setTimeout(() => finishLater(productId, tries + 1), 10000);
    log('error', `موافقة الصور #${productId}: ${e.message}`);
    telegram.send(`❌ النشر بعد الموافقة وقف — ${e.message}\n(الكريتفات الموافق عليها محفوظة مسودة في كارت المنتج)`, { cat: 'publishing' }).catch(() => {});
  });
}

// الدفعة اتحسمت: الموافق عليها تكمّل حسب الخطة
async function finish(productId) {
  return withLock(`pipeline_${productId}`, async () => {
    const rows = db.prepare("SELECT id, review_plan FROM creatives WHERE product_id=? AND status='review' AND review_ok=1 ORDER BY id").all(productId);
    const product = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
    if (!rows.length) {
      await tg(`🗑 «${product.name}»: كل الصور اترفضت — مفيش حاجة اتنشرت. دوس «🚀 نشر» تاني عشان دفعة جديدة.`);
      return 'كل الصور اترفضت — مفيش حاجة اتنشرت';
    }
    const ids = rows.map((r) => r.id);
    db.prepare(`UPDATE creatives SET status='draft' WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
    const plan = (() => { try { return JSON.parse(rows[rows.length - 1].review_plan || '{}'); } catch { return {}; } })();
    const send = (t) => telegram.send(t, { cat: 'publishing' }).catch((e) => log('error', 'تليجرام: ' + e.message));
    await send(`👌 «${product.name}»: اتوافق على ${ids.length} كريتف (${ids.map((i) => 'C' + i).join('، ')}) — بكمّل النشر`);
    const out = [];
    try {
      if (plan.page === 'pipeline') out.push('🛒 ' + await require('./pipeline').ensurePage(productId, ids, send));
      else if (plan.page === 'add') {
        const p = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
        if (p.shopify_product_id && p.shopify_status === 'active') {
          const n = await require('./shopifyProduct').addCreatives(productId, ids);
          if (n) { out.push(`🖼 ${n} صورة اتضافت لصفحة Shopify`); await send(`🖼 ضفت ${n} صورة لصفحة «${p.name}» على Shopify\n🔗 ${p.shop_url}`); }
        }
      }
    } catch (e) {
      log('error', `Shopify بعد الموافقة «${product.name}»: ${e.message}`);
      await send(`⚠️ صفحة Shopify فشلت بعد الموافقة — «${product.name}»: ${e.message}${plan.ads ? '\nمش هعمل إعلانات قبل ما الصفحة تتظبط (الكريتفات محفوظة مسودة).' : ''}`);
      return '⚠️ Shopify فشل: ' + e.message;
    }
    if (plan.ads) {
      const fresh = db.prepare('SELECT * FROM products WHERE id=?').get(productId);
      if (plan.page === 'pipeline' || fresh.ad_goal === 'website') db.prepare(`UPDATE creatives SET ad_goal=? WHERE id IN (${ids.map(() => '?').join(',')})`).run(fresh.ad_goal === 'website' ? 'website' : 'messages', ...ids);
      const r = await require('./generate').publishWithReport(fresh, ids);
      out.push(`📣 ${r.published} من ${r.created} إعلان اتنشر`);
    } else {
      out.push('الكريتفات محفوظة مسودة (من غير إعلانات)');
    }
    return out.join(' · ');
  });
}

// صورة مش عاجباك بعد ما اتنشرت: تتشال من صفحة Shopify (والإعلان بتاعها بيتوقف لو شغال)
async function removeFromShop(creativeId, { pauseAd = true } = {}) {
  const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(creativeId);
  if (!c) throw new Error('الكريتف مش موجود');
  const n = await require('./shopifyProduct').removeCreative(c.id);
  let paused = false;
  if (pauseAd && c.status === 'live') {
    await require('./analyze').setCreativeStatus(c, false);
    paused = true;
  }
  return `${n ? `🗑 صورة C${c.id} اتشالت من صفحة Shopify` : `مكانتش صورة C${c.id} على صفحة Shopify`}${paused ? ' وإعلانها اتوقف ⏸' : ''}`;
}

module.exports = { enabled, hold, decide, decideRest, finish, removeFromShop, pendingCount };
