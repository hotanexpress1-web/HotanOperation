const settings = require('../settings');
const notify = require('../notify');
const { log } = require('../db');

// extra.cat = نوع الإشعار (src/notify.js). لو النوع مقفول من الإعدادات الرسالة مبتتبعتش وبترجع null
function blocked(extra) {
  const cat = extra?.cat;
  if (notify.allowed(cat)) return false;
  log('info', `إشعار تليجرام «${cat}» مقفول من الإعدادات — متبعتش`);
  return true;
}
const clean = (extra = {}) => { const { cat, ...rest } = extra; return rest; };
// القناة حسب نوع الرسالة (src/notify.js) — من غير نوع أو قناة فاضية = التشانل الرئيسي
// الإشعار ممكن يكون متضاف في كذا قناة ← بيتبعت لكل واحدة، وبيرجع نتيجة أول واحدة
const chatsOf = (extra) => notify.chatsFor(extra?.cat);
async function each(extra, fn) {
  const chats = chatsOf(extra);
  if (!chats.length) { log('info', `إشعار تليجرام «${extra?.cat}» مش متضاف في أي قناة — متبعتش`); return null; }
  let first, err;
  for (const id of chats) {
    try { const r = await fn(id); if (first === undefined) first = r; }
    catch (e) { err = err || e; if (chats.length > 1) log('warn', `تليجرام (${id}): ${e.message}`); }
  }
  if (first === undefined && err) throw err;
  return first;
}

const API = process.env.TELEGRAM_BASE_URL || 'https://api.telegram.org';

async function call(method, body) {
  const token = settings.get('telegram_token');
  if (!token) throw new Error('توكن تليجرام مش متسجل');
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error('Telegram: ' + data.description);
  return data.result;
}

// يقسم الرسايل الطويلة (حد تليجرام 4096 حرف)
async function send(text, extra = {}) {
  if (blocked(extra)) return null;
  const route = extra;
  extra = clean(extra);
  const chunks = [];
  let rest = String(text);
  while (rest.length > 3900) {
    let cut = rest.lastIndexOf('\n', 3900);
    if (cut < 1000) cut = 3900;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  chunks.push(rest);
  return each(route, async (chat_id) => {
    let last;
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      last = await call('sendMessage', { chat_id, text: chunks[i], disable_web_page_preview: true, ...(isLast ? extra : {}) });
    }
    return last;
  });
}

async function sendPhoto(photoUrl, caption, extra = {}) {
  if (blocked(extra)) return null;
  const route = extra;
  extra = clean(extra);
  return each(route, (chat_id) => call('sendPhoto', { chat_id, photo: photoUrl, caption: caption?.slice(0, 1000), ...extra }));
}

async function sendVideo(videoUrl, caption, extra = {}) {
  if (blocked(extra)) return null;
  const route = extra;
  extra = clean(extra);
  return each(route, (chat_id) => call('sendVideo', { chat_id, video: videoUrl, caption: caption?.slice(0, 1000), supports_streaming: true, ...extra }));
}

// إرسال ملف (Excel مثلاً) للتشانل
async function sendDocument(buffer, filename, caption, extra = {}) {
  if (blocked(extra)) return null;
  return each(extra, (chat_id) => sendDocumentTo(chat_id, buffer, filename, caption));
}
// ملف لجروب معيّن (زي جروب مكتب الشحن)
async function sendDocumentTo(chat_id, buffer, filename, caption) {
    const token = settings.get('telegram_token');
    if (!token) throw new Error('توكن تليجرام مش متسجل');
    const fd = new FormData();
    fd.append('chat_id', String(chat_id));
    if (caption) fd.append('caption', caption.slice(0, 1000));
    fd.append('document', new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    const res = await fetch(`${API}/bot${token}/sendDocument`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.ok) throw new Error('Telegram: ' + data.description);
    return data.result;
}

module.exports = { call, send, sendPhoto, sendDocument, sendDocumentTo, sendVideo };
