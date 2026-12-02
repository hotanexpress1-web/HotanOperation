// بيصحى كل دقيقة ويشوف لو جه وقت مهمة (بتوقيت القاهرة)
const cron = require('node-cron');
const settings = require('./settings');
const { log } = require('./db');
const { cairoDate, cairoHM, getState, setState } = require('./jobs/util');
const { runDaily } = require('./jobs/generate');
const { dailyReport, decide } = require('./jobs/analyze');

async function once(key, fn) {
  const today = cairoDate();
  if (getState(key) === today) return;
  setState(key, today);
  try { await fn(); } catch (e) { log('error', `${key}: ${e.message}`); }
}

function start() {
  cron.schedule('* * * * *', async () => {
    // ملف الأوردرات كل N ساعة (٨ الصبح و٤ العصر و١٢ بالليل لو كل ٨) — مش بيصرف فلوس فبيشتغل حتى لو الأتمتة مقفولة
    const every = Number(settings.get('orders_every_hours')) || 0;
    const [h, m] = cairoHM().split(':').map(Number);
    if (every > 0 && m === 0 && (((h - 8) % every) + every) % every === 0) {
      once(`orders_${h}`, async () => {
        const until = new Date().toISOString();
        const since = getState('orders_last_sent') || new Date(Date.now() - every * 3600000).toISOString();
        const { syncOrders } = require('./jobs/analyze');
        await syncOrders(2);
        await require('./jobs/excel').sendNewOrders(since, until);
        setState('orders_last_sent', until);
      });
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
