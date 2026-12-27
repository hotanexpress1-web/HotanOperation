// Green API — واتساب: بعت رسالة (بأزرار أو من غير) + ربط الـ webhook
// التوثيق: https://green-api.com/en/docs/api — التوكن بيبقى جوه اللينك، فممنوع اللينك يظهر في أي خطأ أو سجل
const crypto = require('crypto');
const settings = require('../settings');
const { getState, setState } = require('../jobs/util');

const ready = () => !!(settings.get('wa_instance') && settings.get('wa_token'));
const cleanUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const base = () => cleanUrl(process.env.GREENAPI_BASE_URL || settings.get('wa_api_url'));
// دومينات Green API بس (التوكن بيتبعت هناك)
const validUrl = (u) => /^https:\/\/([a-z0-9-]+\.)*(green-api|greenapi)\.com$/i.test(cleanUrl(u));

class WaError extends Error { constructor(msg, { retry = false, status = 0 } = {}) { super(msg); this.retry = retry; this.status = status; } }

async function call(method, name, body, query = '') {
  if (!ready()) throw new WaError('بيانات Green API مش متسجلة — حطها من الإعدادات');
  let res;
  try {
    res = await fetch(`${base()}/waInstance${settings.get('wa_instance')}/${name}/${encodeURIComponent(settings.get('wa_token'))}${query}`, {
      method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    // اتقطع في النص: ممكن تكون وصلت، فمنكررهاش لوحدنا
    if (e.name === 'TimeoutError') throw new WaError('واتساب: Green API اتأخر في الرد — ممكن تكون اتبعتت');
    throw new WaError('واتساب: مش عارف أوصل لـ Green API', { retry: ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(e.cause?.code) });
  }
  const d = await res.json().catch(() => ({}));
  if (res.ok) return d;
  const s = res.status;
  if (s === 401 || s === 403) throw new WaError('واتساب: الـ idInstance أو التوكن غلط، أو الاشتراك خلص', { status: s });
  if (s === 466) throw new WaError('واتساب: باقة Green API وصلت للحد بتاعها', { status: s });
  if (s === 429) throw new WaError('واتساب: طلبات كتير على Green API', { retry: true, status: s });
  throw new WaError(`واتساب: ${String(d.message || d.error || 'خطأ ' + s).slice(0, 200)}`, { status: s });
}

// 01xxxxxxxxx ← 201xxxxxxxxx@c.us
const chatOf = (phone) => (/^01[0125]\d{8}$/.test(phone || '') ? `2${phone}@c.us` : null);
const sendText = async (chatId, message) => (await call('POST', 'sendMessage', { chatId, message })).idMessage;
const sendButtons = async (chatId, body, footer, buttons) => (await call('POST', 'sendInteractiveButtonsReply', { chatId, body, ...(footer ? { footer } : {}), buttons })).idMessage;
const state = async () => (await call('GET', 'getStateInstance')).stateInstance;

// ───── الـ webhook: Green API بيبعت السر في Authorization ─────
const webhookUrl = () => (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, '')}/greenapi/webhook` : null);
function webhookSecret() {
  let s = getState('wa_webhook_secret');
  if (!s) { s = crypto.randomBytes(24).toString('hex'); setState('wa_webhook_secret', s); }
  return s;
}
function verify(header) {
  const got = Buffer.from(String(header || '').replace(/^Bearer\s+/i, '')), want = Buffer.from(webhookSecret());
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const incomingLog = (minutes) => call('GET', 'lastIncomingMessages', null, `?minutes=${minutes}`);
const getSettings = () => call('GET', 'getSettings');
const setWebhook = () => call('POST', 'setSettings', {
  webhookUrl: webhookUrl(), webhookUrlToken: `Bearer ${webhookSecret()}`,
  incomingWebhook: 'yes', outgoingWebhook: 'yes', stateWebhook: 'yes',
});

module.exports = { WaError, ready, cleanUrl, validUrl, chatOf, sendText, sendButtons, state, webhookUrl, webhookSecret, verify, incomingLog, getSettings, setWebhook };
