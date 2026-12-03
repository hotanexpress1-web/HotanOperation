// فهم وقت بداية ونهاية من رسالة تليجرام (بتوقيت القاهرة)
// أمثلة: «10 14» · «2/12 10:00 3/12 9:00» · «امبارح 8 النهارده 8» · «2/12 3/12» · «1/12» · «10م 2ص»
const TZ = 'Africa/Cairo';

const AR = '٠١٢٣٤٥٦٧٨٩';
const norm = (s) => String(s || '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/[،,]/g, ' ').trim();

// فرق توقيت القاهرة عن UTC في لحظة معيّنة (بيراعي التوقيت الصيفي)
function offsetMs(utcMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}
function cairo(y, mo, d, h = 0, mi = 0, s = 0) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  return new Date(guess - offsetMs(guess - offsetMs(guess)));
}
function today() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day };
}
const shift = (dt, days) => { const x = new Date(Date.UTC(dt.y, dt.m - 1, dt.d + days)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };

function parseDate(t) {
  const now = today();
  if (/^(النهارده|النهاردة|اليوم|today)$/i.test(t)) return now;
  if (/^(امبارح|إمبارح|أمس|امس|yesterday)$/i.test(t)) return shift(now, -1);
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = t.match(/^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{2,4}))?$/);
  if (!m) return null;
  let y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.y;
  const r = { y, m: +m[2], d: +m[1] };
  if (r.m < 1 || r.m > 12 || r.d < 1 || r.d > 31) return null;
  if (!m[3] && (r.m > now.m || (r.m === now.m && r.d > now.d))) r.y = now.y - 1; // تاريخ من غير سنة في المستقبل = السنة اللي فاتت
  return r;
}
function parseTime(t) {
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(ص|م|am|pm|صباحا|مساء|بالليل|الصبح)?$/i);
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').toLowerCase();
  if (/^(م|pm|مساء|بالليل)$/.test(ap) && h < 12) h += 12;
  if (/^(ص|am|صباحا|الصبح)$/.test(ap) && h === 12) h = 0;
  if (h > 24 || mi > 59) return null;
  return { h, mi };
}

// بيرجّع { since, until } كـ Date أو { error }
function parse(text) {
  const toks = norm(text).split(/\s+/).filter(Boolean)
    .flatMap((t) => (/^(من|لحد|لغاية|لغايه|الى|إلى|to|from|-|←|الساعة|الساعه|ساعة|يوم)$/i.test(t) ? [] : [t]));
  const dates = [], times = [], order = [];
  for (const t of toks) {
    const d = parseDate(t);
    if (d) { dates.push(d); order.push('d'); continue; }
    const tm = parseTime(t);
    if (tm) { times.push(tm); order.push('t'); continue; }
    return { error: `مش فاهم «${t}»` };
  }
  if (!dates.length && !times.length) return { error: 'محتاج وقت بداية' };
  if (dates.length > 2 || times.length > 2) return { error: 'كتير — اكتب بداية ونهاية بس' };
  let d1 = dates[0] || today();
  // من غير تاريخ ووقت البداية لسه مجاش النهارده (زي «10م 2ص» الساعة 12 الضهر) → يبقى امبارح
  if (!dates.length && times[0] && cairo(d1.y, d1.m, d1.d, times[0].h, times[0].mi) > new Date()) d1 = shift(d1, -1);
  const d2 = dates[1] || d1;
  // لو وقت واحد ومعاه تاريخين: الوقت ده تبع أنهي تاريخ؟ حسب الترتيب
  let t1 = times[0], t2 = times[1];
  if (times.length === 1 && dates.length === 2 && order.indexOf('t') > order.lastIndexOf('d')) { t2 = t1; t1 = null; }
  const since = cairo(d1.y, d1.m, d1.d, t1 ? t1.h : 0, t1 ? t1.mi : 0);
  let until;
  if (t2) {
    until = cairo(d2.y, d2.m, d2.d, t2.h, t2.mi);
    if (!dates[1] && until <= since) until = new Date(until.getTime() + 86400000); // «10م 2ص» = لحد 2 الصبح اليوم اللي بعده
  } else if (dates.length === 2 || (!times.length)) until = new Date(cairo(d2.y, d2.m, d2.d, 0, 0).getTime() + 86400000 - 1000); // آخر اليوم
  else until = new Date(); // وقت بداية بس → لحد دلوقتي
  if (until > new Date()) until = new Date();
  if (until <= since) return { error: 'وقت النهاية لازم يكون بعد وقت البداية' };
  if (until - since > 92 * 86400000) return { error: 'أقصى مدة 92 يوم' };
  return { since, until };
}

const show = (d) => d.toLocaleString('ar-EG', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });

module.exports = { parse, show, cairo };
