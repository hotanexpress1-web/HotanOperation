// «شيت»: اختيار وقت بداية ونهاية الأوردرات بزراير تليجرام (تليجرام مفيهوش تقويم في القنوات)
// الخطوات: يوم البداية ← ساعة البداية ← يوم النهاية ← ساعة النهاية ← ملف إكسيل
// كل الحالة جوه callback_data (أقل من 64 حرف): os:a:YYYYMMDD · os:b:YMD:HH · os:c:YMD:HH:YMD2 · os:d:YMD:HH:YMD2:HH2
const telegram = require('../clients/telegram');
const { cairo } = require('./timerange');
const TZ = 'Africa/Cairo';

const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
const fromYmd = (s) => ({ y: +s.slice(0, 4), m: +s.slice(4, 6), d: +s.slice(6, 8) });
const at = (s, h) => (h >= 24 ? new Date(cairo(fromYmd(s).y, fromYmd(s).m, fromYmd(s).d).getTime() + 86400000 - 1000) : cairo(fromYmd(s).y, fromYmd(s).m, fromYmd(s).d, h));
const dayLabel = (s) => {
  const today = ymd(new Date()), yest = ymd(new Date(Date.now() - 86400000));
  const d = cairo(fromYmd(s).y, fromYmd(s).m, fromYmd(s).d, 12);
  const base = d.toLocaleDateString('ar-EG', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric' });
  return s === today ? `النهارده (${base})` : s === yest ? `امبارح (${base})` : base;
};
const hourLabel = (h) => (h === 0 ? '12 بالليل' : h < 12 ? `${h} ص` : h === 12 ? '12 الضهر' : h === 24 ? 'آخر اليوم' : `${h - 12} م`);
const show = (d) => d.toLocaleString('ar-EG', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });
const rows = (btns, n) => btns.reduce((a, b, i) => (i % n ? a[a.length - 1].push(b) : a.push([b]), a), []);
const cancel = [{ text: '✖️ إلغاء', callback_data: 'os:x' }];

function days(page = 0, fromS = null) {
  // 8 أيام في الصفحة، الأحدث الأول؛ لو fromS متحدد (يوم النهاية) منعرضش أيام قبله
  const out = [];
  for (let i = page * 8; i < page * 8 + 8; i++) {
    const s = ymd(new Date(Date.now() - i * 86400000));
    if (fromS && s < fromS) break;
    out.push(s);
  }
  return out;
}

function screenStartDay(page = 0) {
  const btns = days(page).map((s) => ({ text: dayLabel(s), callback_data: `os:a:${s}` }));
  const nav = [{ text: '⏪ أيام أقدم', callback_data: `os:p:${page + 1}` }];
  if (page > 0) nav.push({ text: 'أحدث ⏩', callback_data: `os:p:${page - 1}` });
  return { text: '📊 شيت الأوردرات\n\n1️⃣ اختار **يوم البداية**:', kb: [...rows(btns, 2), nav, cancel] };
}
function screenHour(prefix, dayS, minH, maxH, extra = []) {
  const btns = [];
  for (let h = minH; h <= maxH; h++) btns.push({ text: hourLabel(h), callback_data: `${prefix}:${h}` });
  return [...rows(btns, 4), ...extra, cancel];
}

async function start() {
  const s = screenStartDay(0);
  return telegram.send(s.text.replace(/\*\*/g, ''), { reply_markup: { inline_keyboard: s.kb } });
}

async function edit(q, text, kb) {
  return telegram.call('editMessageText', { chat_id: q.message.chat.id, message_id: q.message.message_id, text, reply_markup: { inline_keyboard: kb || [] } }).catch(() => {});
}

async function handle(q) {
  const p = String(q.data).split(':');
  const step = p[1];
  const nowH = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const today = ymd(new Date());
  if (step === 'x') return edit(q, '✖️ اتلغى شيت الأوردرات');
  if (step === 'p') { const s = screenStartDay(Number(p[2]) || 0); return edit(q, s.text.replace(/\*\*/g, ''), s.kb); }
  if (step === 'a') { // اختار يوم البداية → ساعة البداية
    const d1 = p[2];
    return edit(q, `📊 شيت الأوردرات\nمن: ${dayLabel(d1)}\n\n2️⃣ اختار **ساعة البداية**:`.replace(/\*\*/g, ''),
      screenHour(`os:b:${d1}`, d1, 0, d1 === today ? nowH : 23));
  }
  if (step === 'b') { // ساعة البداية → يوم النهاية
    const [d1, h1] = [p[2], Number(p[3])];
    const ds = days(0, d1).length ? days(0, d1) : [today];
    const btns = ds.map((s) => ({ text: dayLabel(s), callback_data: `os:c:${d1}:${h1}:${s}` }));
    return edit(q, `📊 شيت الأوردرات\nمن: ${show(at(d1, h1))}\n\n3️⃣ اختار **يوم النهاية**:`.replace(/\*\*/g, ''),
      [[{ text: '⚡ لحد دلوقتي', callback_data: `os:d:${d1}:${h1}:${today}:n` }], ...rows(btns, 2), cancel]);
  }
  if (step === 'c') { // يوم النهاية → ساعة النهاية
    const [d1, h1, d2] = [p[2], Number(p[3]), p[4]];
    const minH = d2 === d1 ? h1 + 1 : 0;
    const maxH = d2 === today ? nowH : 23;
    const extra = [[d2 === today ? { text: '⚡ لحد دلوقتي', callback_data: `os:d:${d1}:${h1}:${d2}:n` } : { text: 'آخر اليوم (11:59 م)', callback_data: `os:d:${d1}:${h1}:${d2}:24` }]];
    return edit(q, `📊 شيت الأوردرات\nمن: ${show(at(d1, h1))}\nلحد: ${dayLabel(d2)}\n\n4️⃣ اختار **ساعة النهاية**:`.replace(/\*\*/g, ''),
      screenHour(`os:d:${d1}:${h1}:${d2}`, d2, Math.min(minH, maxH), maxH, extra));
  }
  if (step === 'd') { // خلاص → ملف الإكسيل
    const [d1, h1, d2, h2] = [p[2], Number(p[3]), p[4], p[5]];
    const since = at(d1, h1);
    let until = h2 === 'n' ? new Date() : at(d2, Number(h2));
    if (until > new Date()) until = new Date();
    if (until <= since) return edit(q, '❌ وقت النهاية لازم يكون بعد وقت البداية — اكتب «شيت» تاني');
    await edit(q, `📊 شيت الأوردرات\nمن: ${show(since)}\nلحد: ${show(until)}\n\n⏳ بسحب من Shopify وبجهز الملف...`);
    const days_ = Math.min(60, Math.ceil((Date.now() - since.getTime()) / 86400000) + 1);
    await require('./analyze').syncOrders(days_).catch(() => {});
    const r = await require('./excel').sendNewOrders(since.toISOString(), until.toISOString(), { title: '📊 شيت الأوردرات', mark: false, full: true });
    return edit(q, `✅ شيت الأوردرات اتبعت (${r.orders} أوردر)\nمن: ${show(since)}\nلحد: ${show(until)}`);
  }
}

module.exports = { start, handle };
