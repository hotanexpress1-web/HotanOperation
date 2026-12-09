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
    // الميزانية لو اتغيرت من Ads Manager مباشرة → اللوحة تعرف الرقم الحقيقي
    if (s.budget) db.prepare('UPDATE creatives SET daily_budget=? WHERE id=? AND (daily_budget IS NULL OR ABS(daily_budget-?) >= 1)').run(s.budget, r.id, s.budget);
    // تنبيه مرة واحدة لما الإعلان يدخل حالة سيئة
    if (BAD.includes(s.status) && s.status !== r.meta_status) {
      const p = db.prepare('SELECT name FROM products WHERE id=?').get(r.product_id);
      await telegram.send(`🚫 إعلان ${AR[s.status] || s.status} على فيسبوك — C${r.id} («${p?.name || ''}»)${s.review ? `\n📝 السبب: ${s.review.slice(0, 500)}` : ''}\n\n👈 افتح Ads Manager وشوف التفاصيل، أو وقّف الكريتف ده من اللوحة.`, { cat: 'ad_status' }).catch((e) => log('error', e.message));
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
      // مشكلة صلاحية = هتفشل مع كل البوستات: نوقف المحاولات كلها ونبعت رسالة واحدة بالحل
      if (/permission|\(#10\)|\(#100\)|\(#200\)|pages_manage_posts/i.test(e.message)) {
        db.prepare("UPDATE creatives SET feed_tries=6, feed_error=? WHERE meta_post_id IS NULL AND feed_tries < 6").run(e.message.slice(0, 300));
        const { getState, setState } = require('./util');
        const last = Number(getState('feed_perm_alert') || 0);
        if (Date.now() - last > 24 * 3600000) {
          setState('feed_perm_alert', String(Date.now()));
          await telegram.send(`⚠️ بوستات الإعلانات مش بتتنشر على صفحة الفيس لأن التطبيق ناقصه صلاحية النشر (pages_manage_posts).\nالإعلانات نفسها شغالة عادي.\n\nالحل: Meta for Developers ← تطبيقك ← Use cases / Permissions ← ضيف pages_manage_posts و pages_read_engagement، وبعدها Business settings ← System users ← hotan-ads ← Generate new token واختار الصلاحيتين دول، وحط التوكن الجديد في الإعدادات.\n\n(مش هبعت الرسالة دي تاني قبل 24 ساعة، والمحاولات اتوقفت لحد ما التوكن يتغيّر)`, { cat: 'feed_posts' }).catch(() => {});
        }
        break;
      }
      db.prepare('UPDATE creatives SET feed_tries=?, feed_error=? WHERE id=?').run(tries, e.message.slice(0, 300), r.id);
      if (tries >= 6) {
        await telegram.send(`⚠️ C${r.id} («${r.name}»): الإعلان شغال عادي، بس البوست متنشرش على صفحة الفيس.\nالسبب من فيسبوك: ${e.message.slice(0, 300)}`, { cat: 'feed_posts' }).catch(() => {});
      }
    }
  }
  if (done) await telegram.send(`📌 اتنشر ${done} بوست من الإعلانات على صفحة الفيس`, { cat: 'feed_posts' }).catch(() => {});
  return done;
}

// فيديو فشل عشان فيسبوك اتأخر في تجهيزه → نعيد النشر بنفس الفيديو (لحد 4 مرات)
async function retryVideos() {
  const rows = db.prepare(`SELECT c.id, p.name FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.kind IN ('video','clip') AND c.status='failed' AND c.meta_video_id IS NOT NULL AND c.error LIKE '%اتأخر في التجهيز%' AND COALESCE(c.feed_tries,0) < 4`).all();
  for (const r of rows) {
    db.prepare('UPDATE creatives SET feed_tries=COALESCE(feed_tries,0)+1 WHERE id=?').run(r.id);
    try {
      if (!await require('./publish').publishCreative(r.id)) continue; // لسه فاشل — المحاولة الجاية بعد ربع ساعة
      db.prepare('UPDATE creatives SET feed_tries=0 WHERE id=?').run(r.id);
      const cap = `✅ فيديو C${r.id} («${r.name}») اتجهّز واتنشر إعلانه`;
      const vid = db.prepare('SELECT meta_video_id FROM creatives WHERE id=?').get(r.id).meta_video_id;
      const src = vid ? await meta.videoSource(vid) : null;
      await (src ? telegram.sendVideo(src, cap, { cat: 'publishing' }) : telegram.send(cap, { cat: 'publishing' })).catch(() => telegram.send(cap, { cat: 'publishing' }).catch(() => {}));
    } catch (e) { log('warn', `إعادة نشر فيديو C${r.id}: ${e.message}`); }
  }
}

module.exports = { sync, feedPosts, retryVideos, AR };
