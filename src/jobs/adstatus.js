// حالة الإعلانات على فيسبوك: بتتسحب كل ربع ساعة ومع تحديث الأرقام، وتنبيه لو إعلان اترفض
const { db, log } = require('../db');
const meta = require('../clients/meta');
const telegram = require('../clients/telegram');

const AR = {
  ACTIVE: 'شغال', PENDING_REVIEW: 'قيد المراجعة', IN_PROCESS: 'بيتجهز', PREAPPROVED: 'متوافق عليه مبدئيًا',
  DISAPPROVED: 'مرفوض', WITH_ISSUES: 'فيه مشكلة', PENDING_BILLING_INFO: 'مستني بيانات الدفع',
  PAUSED: 'متوقف', ADSET_PAUSED: 'المجموعة متوقفة', CAMPAIGN_PAUSED: 'الحملة متوقفة', ARCHIVED: 'متأرشف', DELETED: 'اتمسح',
};
const BAD = ['DISAPPROVED', 'WITH_ISSUES', 'PENDING_BILLING_INFO'];

async function sync() {
  const rows = db.prepare("SELECT id, product_id, meta_ad_id, meta_status FROM creatives WHERE meta_ad_id IS NOT NULL AND status IN ('live','paused','publishing')").all();
  if (!rows.length) return 0;
  const map = await meta.adStatuses(rows.map((r) => r.meta_ad_id));
  const up = db.prepare("UPDATE creatives SET meta_status=?, meta_review=?, meta_status_at=datetime('now') WHERE id=?");
  for (const r of rows) {
    const s = map[r.meta_ad_id];
    if (!s) continue;
    up.run(s.status, s.review, r.id);
    // تنبيه مرة واحدة لما الإعلان يدخل حالة سيئة
    if (BAD.includes(s.status) && s.status !== r.meta_status) {
      const p = db.prepare('SELECT name FROM products WHERE id=?').get(r.product_id);
      await telegram.send(`🚫 إعلان ${AR[s.status] || s.status} على فيسبوك — C${r.id} («${p?.name || ''}»)${s.review ? `\n📝 السبب: ${s.review.slice(0, 500)}` : ''}\n\n👈 افتح Ads Manager وشوف التفاصيل، أو وقّف الكريتف ده من اللوحة.`).catch((e) => log('error', e.message));
    }
    if (s.status === 'ACTIVE' && ['PENDING_REVIEW', 'IN_PROCESS'].includes(r.meta_status)) log('info', `C${r.id} عدّى المراجعة واشتغل`);
  }
  return rows.length;
}

// نشر بوستات الإعلانات على صفحة الفيس: فيسبوك ساعات بيجهّز البوست بعد ما الإعلان يتعمل بدقايق،
// فبنحاول كل ربع ساعة (لحد 6 مرات)، ولو فشل نهائي بنبعت السبب على تليجرام مرة واحدة
async function feedPosts() {
  const settings = require('../settings');
  if (settings.get('publish_to_feed') !== '1') return 0;
  const telegram = require('../clients/telegram');
  const rows = db.prepare(`SELECT c.id, c.meta_creative_id, c.feed_tries, p.name FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.meta_creative_id IS NOT NULL AND c.meta_post_id IS NULL AND c.status IN ('live','paused') AND c.feed_tries < 6 ORDER BY c.id LIMIT 20`).all();
  let done = 0;
  for (const r of rows) {
    const tries = r.feed_tries + 1;
    try {
      const postId = await meta.publishCreativePost(r.meta_creative_id);
      if (postId) {
        db.prepare('UPDATE creatives SET meta_post_id=?, feed_tries=?, feed_error=NULL WHERE id=?').run(postId, tries, r.id);
        done++;
        continue;
      }
      db.prepare('UPDATE creatives SET feed_tries=?, feed_error=? WHERE id=?').run(tries, 'البوست لسه متجهّزش من فيسبوك', r.id);
    } catch (e) {
      db.prepare('UPDATE creatives SET feed_tries=?, feed_error=? WHERE id=?').run(tries, e.message.slice(0, 300), r.id);
      if (tries >= 6) {
        await telegram.send(`⚠️ C${r.id} («${r.name}»): الإعلان شغال عادي، بس البوست متنشرش على صفحة الفيس.\nالسبب من فيسبوك: ${e.message.slice(0, 300)}`).catch(() => {});
      }
    }
  }
  if (done) await telegram.send(`📌 اتنشر ${done} بوست من الإعلانات على صفحة الفيس`).catch(() => {});
  return done;
}

module.exports = { sync, feedPosts, AR };
