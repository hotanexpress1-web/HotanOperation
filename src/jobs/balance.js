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

async function getBalance() {
  const { act } = meta.cfg();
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
  return { remaining, currency: cur, source, display, due: Number(a.balance || 0) / 100, cap, spent, status: Number(a.account_status) };
}

// تقدير الوقت الباقي من الميزانيات اليومية الشغالة
function hoursLeft(remaining) {
  const daily = db.prepare("SELECT COALESCE(SUM(daily_budget),0) b FROM creatives WHERE status='live'").get().b;
  if (!daily || remaining == null) return null;
  return remaining / (daily / 24);
}

// زرار «شحن الحساب» — فيسبوك مفيهوش API للشحن، فبنفتح صفحة الشحن (Billing Hub) على طول
function topupUrl() {
  const id = String(require('../settings').get('meta_ad_account') || '').replace(/^act_/, '');
  return `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${id}&payment_account_id=${id}&placement=ads_manager`;
}
const topupButton = () => ({ reply_markup: { inline_keyboard: [[{ text: '➕ شحن الحساب الإعلاني (فوري / كارت)', url: topupUrl() }]] } });

async function sendTopup() {
  const b = await check().catch(() => null);
  const s = require('../settings');
  const daily = require('./generate').committedBudget();
  const lines = ['💳 شحن الحساب الإعلاني'];
  if (b && b.remaining != null) lines.push(`المتبقي دلوقتي: ${Math.round(b.remaining).toLocaleString('en')} ج`);
  if (daily > 0) lines.push(`ميزانيات الإعلانات الشغالة: ${Math.round(daily).toLocaleString('en')} ج/يوم — يعني ${[3, 7].map((d) => `${d} أيام = ${(daily * d).toLocaleString('en')} ج`).join(' · ')}`);
  lines.push('', 'دوس الزرار تحت ← Add funds ← اكتب المبلغ ← اختار فوري ← Continue', 'هيطلعلك رقم مرجعي فوري — ادفعه من أي ماكينة أو من التطبيق، والرصيد بيتضاف خلال دقايق ويوصلك هنا «✅ الرصيد اتشحن».');
  return require('../clients/telegram').send(lines.join('\n'), topupButton());
}

function line(b) {
  if (!b) return '';
  if (b.remaining == null) return `💳 الحساب بيدفع بالكارت (${b.display || 'من غير رصيد مسبق'})${b.due ? ` · مستحق: ${Math.round(b.due).toLocaleString('en')} ج` : ''}`;
  const h = hoursLeft(b.remaining);
  return `💳 الرصيد المتبقي في الحساب الإعلاني: ${Math.round(b.remaining).toLocaleString('en')} ج${h != null ? ` (يكفي حوالي ${h < 48 ? Math.max(0, Math.round(h)) + ' ساعة' : Math.round(h / 24) + ' يوم'} بالميزانيات الحالية)` : ''}`;
}

// بيتنادى كل ربع ساعة: لو الرصيد ≤ الحد → تنبيه مرة واحدة، ويتصفّر لما تشحن
async function check() {
  let b;
  try { b = await getBalance(); } catch (e) { log('warn', 'الرصيد: ' + e.message); return null; }
  if (getState('balance_raw') !== b.display) { setState('balance_raw', b.display); log('info', `الرصيد: ${b.source} · ${b.display || '-'} · المتبقي ${b.remaining}`); }
  if (b.remaining == null) return b;
  setState('balance_last', b.remaining);
  const limit = Number(settings.get('balance_alert_egp')) || 100;
  const alerted = getState('balance_alerted') === '1';
  if (b.remaining <= limit && !alerted) {
    setState('balance_alerted', '1');
    const h = hoursLeft(b.remaining);
    await telegram.send(`🚨 الرصيد قرب يخلص — اشحن دلوقتي\n\n💳 المتبقي: ${Math.round(b.remaining).toLocaleString('en')} ج (الحد اللي محدده: ${limit} ج)${h != null ? `\n⏳ يكفي حوالي ${Math.max(0, Math.round(h * 10) / 10)} ساعة بالميزانيات الحالية` : ''}\n\n👇 دوس الزرار ← Add funds ← المبلغ ← فوري\nلما الرصيد يخلص الإعلانات كلها هتقف.`, { ...topupButton(), cat: 'balance' }).catch((e) => log('error', e.message));
  } else if (b.remaining > limit && alerted) {
    setState('balance_alerted', '0');
    await telegram.send(`✅ الرصيد اتشحن — المتبقي دلوقتي ${Math.round(b.remaining).toLocaleString('en')} ج`, { cat: 'balance' }).catch(() => {});
  }
  return b;
}

module.exports = { getBalance, check, line, parseMoney, hoursLeft, topupUrl, topupButton, sendTopup };
