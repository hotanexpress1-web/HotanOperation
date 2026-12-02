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

module.exports = { sync, AR };
