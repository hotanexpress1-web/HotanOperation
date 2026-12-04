// تنبيهات الرصيد على تليجرام — مرة واحدة كل ٦ ساعات لكل خدمة عشان متتزعجش
const { db, log } = require('./db');
const telegram = require('./clients/telegram');

const EVERY_MS = 6 * 3600 * 1000;

const INFO = {
  gemini: { name: 'Gemini (الصور)', fix: 'اشحن أو فعّل الـ Billing من aistudio.google.com ← API keys ← Set up billing', effect: 'الكريتفات الجديدة مش هتتعمل' },
  claude: { name: 'Claude (الكتابة والتحليل)', fix: 'اشحن رصيد من console.anthropic.com ← Billing', effect: 'الكريتفات والتقارير والقرارات مش هتتعمل' },
  meta: { name: 'الحساب الإعلاني على فيسبوك', fix: 'ادخل Ads Manager ← Billing & payments وادفع المستحق أو حدّث وسيلة الدفع', effect: 'الإعلانات واقفة ومفيش نشر جديد' },
};

// هل الخطأ ده معناه إن الرصيد خلص / الحد اتعدّى؟
function isBalanceError(service, status, msg) {
  const m = String(msg || '');
  if (service === 'claude') return status === 402 || /credit balance|billing|purchase credits|spend limit/i.test(m);
  if (service === 'gemini') return status === 429 || status === 402 || /quota|billing|RESOURCE_EXHAUSTED|prepay|credits|exceeded/i.test(m);
  if (service === 'meta') return /payment|billing|unsettled|outstanding balance|funding source|spending limit/i.test(m);
  return false;
}

async function balanceAlert(service, detail) {
  const key = 'state_alert_' + service;
  const last = Number(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value || 0);
  if (Date.now() - last < EVERY_MS) return false;
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(Date.now()));
  const i = INFO[service];
  const text = `💳 تنبيه رصيد — ${i.name}\n\nالرصيد خلص أو وصل للحد، و${i.effect} لحد ما تتصرف.\n\n👈 ${i.fix}\n\nالتفاصيل: ${String(detail).slice(0, 300)}`;
  log('warn', `تنبيه رصيد ${service}: ${detail}`);
  await telegram.send(text, { cat: 'service_balance' }).catch((e) => log('error', 'تنبيه الرصيد مبعتش: ' + e.message));
  return true;
}

// لو الخطأ خطأ رصيد → ابعت تنبيه (من غير ما يوقف الشغل)
function check(service, status, msg) {
  if (isBalanceError(service, status, msg)) balanceAlert(service, msg).catch(() => {});
}

module.exports = { isBalanceError, balanceAlert, check };
