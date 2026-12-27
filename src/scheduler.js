// بيصحى كل دقيقة ويشوف لو جه وقت مهمة (بتوقيت القاهرة)
const cron = require('node-cron');
const settings = require('./settings');
const { db, log } = require('./db');
const { cairoDate, cairoHM, getState, setState } = require('./jobs/util');
const { runDaily } = require('./jobs/generate');
const { dailyReport, decide } = require('./jobs/analyze');

async function once(key, fn) {
  const today = cairoDate();
  if (getState(key) === today) return;
  setState(key, today);
  try { await fn(); } catch (e) { log('error', `${key}: ${e.message}`); }
}

// بعد أي restart: الكريتفات اللي كانت «بتتنشر» واتقطعت — نوقف الـ ad set لو اتعمل ونعلّمها فاشلة عشان تتعاد
async function recoverInterrupted() {
  const rows = db.prepare("SELECT id, meta_adset_id FROM creatives WHERE status='publishing'").all();
  if (!rows.length) return;
  const meta = require('./clients/meta');
  for (const r of rows) {
    if (r.meta_adset_id) await meta.setStatus(r.meta_adset_id, 'PAUSED').catch(() => {});
    db.prepare("UPDATE creatives SET status='failed', error=? WHERE id=?").run('النشر اتقطع (السيرفر اتعمله restart) — دوس «انشر تاني»', r.id);
  }
  log('warn', `${rows.length} كريتف كان بيتنشر واتقطع — اتعلّم فاشل`);
  require('./clients/telegram').send(`⚠️ ${rows.length} كريتف كان بيتنشر لما السيرفر اتعمله restart — اتعلّموا «فشل» وتقدر تعيد نشرهم من صفحة الكريتفات (C${rows.map((r) => r.id).join('، C')})`, { cat: 'system' }).catch(() => {});
}

function start() {
  if (!getState('mig_loss_20h')) {
    if (settings.get('loss_check_hours') === '12') settings.setMany({ loss_check_hours: '20' });
    setState('mig_loss_20h', '1');
  }
  if (!getState('mig_spend_hourly')) {
    if (settings.get('spend_every_hours') === '4') settings.setMany({ spend_every_hours: '1' });
    setState('mig_spend_hourly', '1');
  }
  recoverInterrupted().catch((e) => log('warn', 'استرجاع بعد restart: ' + e.message));
  // الأوبريشن: سحب الأوردرات الجديدة/المتعدلة من Shopify كل دقيقتين (احتياطي للـ webhook اللحظي)، وحالة شحنات بوسطة كل نص ساعة
  cron.schedule('*/2 * * * *', () => require('./ops/core').pollShopify().catch((e) => log('warn', 'الأوبريشن — سحب Shopify: ' + e.message)));
  cron.schedule('3,18,33,48 * * * *', async () => {
    // صرف الإعلانات أول بأول لصفحة التتبع: النهارده كل ربع ساعة، وكل ساعة كمان امبارح (فيسبوك بيعدّل أرقامه متأخر)
    await require('./jobs/analyze').syncInsights(new Date().getMinutes() < 10 ? 1 : 0)
      .then(() => require('./jobs/util').setState('insights_at', new Date().toISOString()))
      .catch((e) => log('warn', 'سحب صرف الإعلانات: ' + e.message));
    await require('./jobs/tracking').sync().catch((e) => log('warn', 'تتبع الأوردرات: ' + e.message));
  });
  // سلة المنتجات: اللي عدّى عليه 30 يوم بيتمسح نهائي (كل يوم 4:20 الفجر)
  cron.schedule('20 4 * * *', () => { try { require('./jobs/trash').purgeOld(); } catch (e) { log('warn', 'سلة المنتجات: ' + e.message); } }, { timezone: 'Africa/Cairo' });
  cron.schedule('7,37 * * * *', () => require('./ops/core').pollBosta().catch((e) => log('warn', 'الأوبريشن — بوسطة: ' + e.message)));
  // واتساب العملاء: اللي لسه في الطابور (بعد restart أو إعادة محاولة)
  cron.schedule('30 * * * * *', () => require('./op/whatsapp').pullReplies().catch((e) => log('warn', 'واتساب — سحب الردود: ' + e.message)));
  setTimeout(() => require('./op/whatsapp').ensureLink(), 15000);
  cron.schedule('*/5 * * * *', () => require('./op/whatsapp').ensureLink());
  cron.schedule('* * * * *', () => require('./op/whatsapp').pump().catch((e) => log('warn', 'واتساب: ' + e.message)));
  cron.schedule('* * * * *', async () => {
    // ملف الأوردرات كل N ساعة (٨ الصبح و٤ العصر و١٢ بالليل لو كل ٨) — مش بيصرف فلوس فبيشتغل حتى لو الأتمتة مقفولة
    const every = Number(settings.get('orders_every_hours')) || 0;
    const [h, m] = cairoHM().split(':').map(Number);
    if (every > 0 && m < 10 && (((h - 8) % every) + every) % every === 0) {
      once(`orders_${h}`, async () => {
        const until = new Date().toISOString();
        const since = getState('orders_last_sent') || new Date(Date.now() - every * 3600000).toISOString();
        const { syncOrders } = require('./jobs/analyze');
        await syncOrders(2);
        await require('./jobs/excel').sendNewOrders(since, until, { cat: 'orders_file' });
        setState('orders_last_sent', until);
      });
    }
    // تقرير السحب كل N ساعة + تقرير آخر اليوم (مش بيصرفوا فلوس فبيشتغلوا حتى لو الأتمتة مقفولة)
    const sp = Number(settings.get('spend_every_hours')) || 0;
    const hmNow = cairoHM();
    const endAt = settings.get('day_end_time');
    if (sp > 0 && h >= 8 && m < 10 && (((h - 8) % sp) + sp) % sp === 0 && hmNow !== endAt) {
      once(`spend_${h}`, async () => {
        await require('./jobs/analyze').syncInsights(0).catch((e) => log('warn', 'سحب الأرقام: ' + e.message));
        await require('./jobs/analyze').syncOrders(1).catch((e) => log('warn', 'سحب الطلبات: ' + e.message));
        await require('./jobs/spend').sendSoFar();
        log('info', `تقرير السحب والربح (الساعة ${h}) اتحفظ في اللوحة${settings.get('notify_spend_hourly') === '0' ? ' (تليجرام مقفول)' : ' واتبعت على تليجرام'}`);
      });
    }
    if (hmNow === endAt) {
      once('day_end', async () => {
        await require('./jobs/analyze').syncInsights(0).catch((e) => log('warn', 'سحب الأرقام: ' + e.message));
        await require('./jobs/analyze').syncOrders(1).catch((e) => log('warn', 'سحب الطلبات: ' + e.message));
        await require('./jobs/spend').sendEndOfDay();
      });
    }

    // وقف الخسرانين كل N ساعة من آخر مراجعة (أول مرة 10 الصبح) — حتى لو الأتمتة مقفولة، بيحمي الفلوس
    const lh = Number(settings.get('loss_check_hours')) || 0;
    if (settings.get('auto_pause_losers') === '1' && lh > 0 && m === 0) {
      const last = getState('losers_last');
      const due = last ? (Date.now() - new Date(last).getTime()) >= (lh * 3600000 - 120000) : h === 10;
      if (due) {
        setState('losers_last', new Date().toISOString());
        require('./jobs/losers').run().catch((e) => log('error', 'وقف الخسرانين: ' + e.message));
      }
    }

    if (hmNow === settings.get('op_follow_alert_time')) once('op_follow_alert', () => require('./op/ship').dailyAlert());

    // الرصيد كل ربع ساعة (حتى لو الأتمتة مقفولة)
    if (m % 15 === 0 && settings.get('meta_token')) {
      require('./jobs/balance').check().catch(() => {});
      require('./jobs/adstatus').sync().catch((e) => log('warn', 'حالة الإعلانات: ' + e.message));
      require('./jobs/adstatus').feedPosts().catch((e) => log('warn', 'بوستات الصفحة: ' + e.message));
      require('./jobs/adstatus').retryVideos().catch((e) => log('warn', 'إعادة الفيديوهات: ' + e.message));
    }

    if (settings.get('automation_enabled') !== '1') return;
    const hm = cairoHM();
    if (hm === settings.get('generate_time')) once('gen', () => runDaily());
    if (hm === settings.get('report_time')) {
      once('report', async () => {
        await dailyReport();
        const every = Number(settings.get('decision_every_hours')) || 48;
        const last = Number(getState('last_decision') || 0);
        if (Date.now() - last >= (every - 1) * 3600000) await decide();
      });
    }
  });
  log('info', 'المجدول اشتغل');
}

module.exports = { start };
