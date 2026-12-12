// الرصيد المتبقي في الحساب الإعلاني + تنبيه قبل ما يخلص
// - حساب مسبق الدفع (prepaid): الرصيد بيتقري من نص وسيلة الدفع (funding_source_details.display_string)
// - حساب عليه سقف صرف (spend_cap): المتبقي = السقف − اللي اتصرف
// - حساب بيدفع بالكارت من غير سقف: مفيش «رصيد» — بنقول كده
const { db, log } = require('../db');
const settings = require('../settings');
const meta = require('../clients/meta');
const telegram = require('../clients/telegram');
const { getState, setState } = require('./util');

// "EGP 1,234.56" / "1.234,56 ج.م" / "(EGP1,234)" → 1234.56
function parseMoney(str) {
  const nums = String(str || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٬/g, ',').replace(/٫/g, '.').match(/\d[\d.,\s]*\d|\d/g);
  if (!nums) return null;
  let t = nums[nums.length - 1].replace(/\s/g, '');
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc > -1 && ld > -1) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc > -1) t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// acc: '1' / '2' — من غيره بيقرا حساب السياق الحالي (حساب المنتج وقت النشر، أو الأول)
async function getBalance(acc) {
  if (acc) return meta.withAcc(acc, () => getBalance());
  const { act, acc: accKey } = meta.cfg();
  const a = await meta.graph('GET', act, { fields: 'currency,is_prepay_account,funding_source_details,balance,amount_spent,spend_cap,account_status' });
  const cur = a.currency || 'EGP';
  const fsd = a.funding_source_details || {};
  const display = fsd.display_string || '';
  const cap = Number(a.spend_cap || 0) / 100, spent = Number(a.amount_spent || 0) / 100;
  let remaining = null, source = '';
  if (a.is_prepay_account || Number(fsd.type) === 20 || /balance|رصيد|prepaid/i.test(display)) {
    remaining = parseMoney(display);
    source = 'prepaid';
  }
  if (remaining === null && cap > 0) { remaining = Math.max(0, cap - spent); source = 'spend_cap'; }
  if (remaining === null) source = 'card';
  return { acc: accKey, remaining, currency: cur, source, display, due: Number(a.balance || 0) / 100, cap, spent, status: Number(a.account_status) };
}

// تقدير الوقت الباقي من الميزانيات اليومية الشغالة
function hoursLeft(remaining) {
  const daily = db.prepare("SELECT COALESCE(SUM(daily_budget),0) b FROM creatives WHERE status='live'").get().b;
  if (!daily || remaining == null) return null;
  return remaining / (daily / 24);
}

// زرار «شحن الحساب» — فيسبوك مفيهوش API للشحن، فبنفتح صفحة الشحن (Billing Hub) على طول
function topupUrl(acc = '1') {
  const id = meta.accInfo(acc).id;
  return `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${id}&payment_account_id=${id}&placement=ads_manager`;
}
// زرار لكل حساب متسجل (أو لحساب واحد لو اتحدد)
const topupButton = (acc) => {
  const list = acc ? [meta.accInfo(acc)] : meta.accounts();
  const multi = meta.accounts().length > 1;
  return { reply_markup: { inline_keyboard: list.map((a) => [{ text: `➕ شحن الحساب الإعلاني${multi ? ' ' + a.name : ''} (فوري / كارت)`, url: topupUrl(a.acc) }]) } };
};

async function sendTopup() {
  const b = await check().catch(() => null);
  const s = require('../settings');
  const daily = require('./generate').committedBudget();
  const lines = ['💳 شحن الحساب الإعلاني'];
  for (const x of b ? [b, ...(b.others || [])] : []) if (x.remaining != null) lines.push(`المتبقي دلوقتي${b.others?.length ? ' ' + meta.accInfo(x.acc).name : ''}: ${Math.round(x.remaining).toLocaleString('en')} ج`);
  if (daily > 0) lines.push(`ميزانيات الإعلانات الشغالة: ${Math.round(daily).toLocaleString('en')} ج/يوم — يعني ${[3, 7].map((d) => `${d} أيام = ${(daily * d).toLocaleString('en')} ج`).join(' · ')}`);
  lines.push('', 'دوس الزرار تحت ← Add funds ← اكتب المبلغ ← اختار فوري ← Continue', 'هيطلعلك رقم مرجعي فوري — ادفعه من أي ماكينة أو من التطبيق، والرصيد بيتضاف خلال دقايق ويوصلك هنا «✅ الرصيد اتشحن».');
  return require('../clients/telegram').send(lines.join('\n'), topupButton());
}

function line(b) {
  if (!b) return '';
  // الحساب التاني (المنتجات) بيظهر في سطر تحت الأول
  if (b.others?.length) return [{ ...b, others: null }, ...b.others].map((x) => line(x).replace('الحساب الإعلاني', `الحساب الإعلاني ${meta.accInfo(x.acc).name}`).replace('الحساب بيدفع', `الحساب ${meta.accInfo(x.acc).name} بيدفع`)).join('\n');
  if (b.remaining == null) return `💳 الحساب بيدفع بالكارت (${b.display || 'من غير رصيد مسبق'})${b.due ? ` · مستحق: ${Math.round(b.due).toLocaleString('en')} ج` : ''}`;
  const h = hoursLeft(b.remaining);
  return `💳 الرصيد المتبقي في الحساب الإعلاني: ${Math.round(b.remaining).toLocaleString('en')} ج${h != null ? ` (يكفي حوالي ${h < 48 ? Math.max(0, Math.round(h)) + ' ساعة' : Math.round(h / 24) + ' يوم'} بالميزانيات الحالية)` : ''}`;
}

// تذكير مختصر بيتكرر لحد ما تشحن — جملة مختلفة كل مرة
const REMINDERS = [
  '⏰ لسه مشحنتش{nm}! الرصيد {r} ج بس',
  '🔔 فكّرتك أهو — الرصيد{nm} {r} ج، اشحن قبل الإعلانات ما تقف',
  '😬 الرصيد{nm} لسه {r} ج… يلا اشحن',
  '⚠️ متنساش الشحن{nm} — فاضل {r} ج',
  '💸 الحساب{nm} بيفضى: {r} ج. دوسة واحدة وتشحن',
  '🚨 الرصيد{nm} {r} ج — الإعلانات قربت تقف',
  '👀 لسه مستني الشحن{nm} — المتبقي {r} ج',
  '📣 يا ريس الرصيد{nm} {r} ج، اشحن دلوقتي',
  '⛽ البنزين قرب يخلص{nm}! {r} ج بس فاضلين',
  '🙏 اشحن بقى{nm} — الرصيد {r} ج',
];
const ZERO = [
  '🛑 الرصيد{nm} خلص — الإعلانات واقفة دلوقتي! اشحن',
  '⛔ الإعلانات{nm} وقفت عشان الرصيد صفر — يلا اشحن',
  '🚫 مفيش رصيد{nm} خالص، كل دقيقة بتضيع أوردرات',
  '🔴 الحساب{nm} فاضي — اشحن عشان الإعلانات ترجع',
];
function reminderText(remaining, nm) {
  const zero = remaining < 1;
  const list = zero ? ZERO : REMINDERS;
  const i = (Number(getState('balance_remind_idx')) || 0) % list.length;
  setState('balance_remind_idx', String(i + 1));
  return list[i].replace('{nm}', nm).replace('{r}', Math.round(remaining).toLocaleString('en'));
}

// بيتنادى كل ربع ساعة لكل حساب متسجل: لو الرصيد ≤ الحد → تنبيه، وبعدين تذكير كل balance_remind_min دقيقة لحد ما تشحن
// بيرجع رصيد الحساب الأول، والحساب التاني في b.others
async function check() {
  const res = [];
  for (const a of meta.accounts()) { const b = await checkOne(a.acc); if (b) res.push(b); }
  if (!res.length) return null;
  return res.length > 1 ? { ...res[0], others: res.slice(1) } : res[0];
}

async function checkOne(acc) {
  const sfx = acc === '1' ? '' : '_' + acc;
  const multi = meta.accounts().length > 1;
  const nm = multi ? ' ' + meta.accInfo(acc).name : '';
  let b;
  try { b = await getBalance(acc); } catch (e) { log('warn', `الرصيد${nm}: ` + e.message); return null; }
  if (getState('balance_raw' + sfx) !== b.display) { setState('balance_raw' + sfx, b.display); log('info', `الرصيد${nm}: ${b.source} · ${b.display || '-'} · المتبقي ${b.remaining}`); }
  if (b.remaining == null) return b;
  setState('balance_last' + sfx, b.remaining);
  const limit = Number(settings.get('balance_alert_egp')) || 100;
  const alerted = getState('balance_alerted' + sfx) === '1';
  if (b.remaining <= limit && !alerted) {
    setState('balance_alerted' + sfx, '1');
    setState('balance_alerted_at' + sfx, String(Date.now()));
    const h = hoursLeft(b.remaining);
    await telegram.send(`🚨 الرصيد قرب يخلص${nm} — اشحن دلوقتي\n\n💳 المتبقي: ${Math.round(b.remaining).toLocaleString('en')} ج (الحد اللي محدده: ${limit} ج)${h != null ? `\n⏳ يكفي حوالي ${Math.max(0, Math.round(h * 10) / 10)} ساعة بالميزانيات الحالية` : ''}\n\n👇 دوس الزرار ← Add funds ← المبلغ ← فوري\nلما الرصيد يخلص الإعلانات${multi ? ' اللي على الحساب ده' : ' كلها'} هتقف.`, { ...topupButton(acc), cat: 'balance' }).catch((e) => log('error', e.message));
  } else if (b.remaining <= limit && alerted) {
    const every = Number(settings.get('balance_remind_min')) || 0;
    const last = Number(getState('balance_alerted_at' + sfx)) || 0;
    // سماحية دقيقتين علشان الفحص كل ربع ساعة ميتأخرش دورة كاملة
    if (every > 0 && Date.now() - last >= (every - 2) * 60000) {
      setState('balance_alerted_at' + sfx, String(Date.now()));
      await telegram.send(reminderText(b.remaining, nm), { ...topupButton(acc), cat: 'balance' }).catch((e) => log('error', e.message));
    }
  } else if (b.remaining > limit && alerted) {
    setState('balance_alerted' + sfx, '0');
    await telegram.send(`✅ الرصيد اتشحن${nm} — المتبقي دلوقتي ${Math.round(b.remaining).toLocaleString('en')} ج`, { cat: 'balance' }).catch(() => {});
  }
  return b;
}

module.exports = { reminderText, REMINDERS, ZERO, getBalance, check, line, parseMoney, hoursLeft, topupUrl, topupButton, sendTopup };
