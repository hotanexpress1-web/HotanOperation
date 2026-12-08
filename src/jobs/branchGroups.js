// جروبات تليجرام للفروع: كل أوردر بيتبعت في جروب فرعه + الجروبات المجمّعة (كل الأوردرات)
// التسجيل من جوه الجروب: «/branch» (يختار الفرع بأزرار) أو «/allorders» للمجمّع — و«/stopgroup» يوقف الجروب
const { db, log } = require('../db');
const settings = require('../settings');

const read = (k, def) => { try { return JSON.parse(settings.get(k) || '') ?? def; } catch { return def; } };
const branchChats = () => read('tg_branch_chats', {});   // { "3": ["-100…"], … }
const allChats = () => read('tg_all_chats', []);         // ["-100…", …]

function addBranchChat(branchId, chatId) {
  const m = branchChats();
  for (const k of Object.keys(m)) m[k] = (m[k] || []).filter((c) => c !== String(chatId)); // الجروب لفرع واحد بس
  m[branchId] = [...new Set([...(m[branchId] || []), String(chatId)])];
  settings.setMany({ tg_branch_chats: JSON.stringify(m) });
}
function addAllChat(chatId) {
  settings.setMany({ tg_all_chats: JSON.stringify([...new Set([...allChats(), String(chatId)])]) });
}
function removeChat(chatId) {
  const m = branchChats();
  for (const k of Object.keys(m)) m[k] = (m[k] || []).filter((c) => c !== String(chatId));
  settings.setMany({ tg_branch_chats: JSON.stringify(m), tg_all_chats: JSON.stringify(allChats().filter((c) => c !== String(chatId))) });
}

// أسماء الفروع من Stores Empire (كاش 6 ساعات)
let names = null, namesAt = 0;
async function branchNames() {
  if (names && Date.now() - namesAt < 6 * 3600e3) return names;
  try {
    const se = require('../clients/empire');
    names = Object.fromEntries(se.list(await se.req('GET', '/api/branches/branches/')).map((b) => [String(b.id), b.name]));
    namesAt = Date.now();
  } catch { names = names || { 1: 'Rocket', 2: 'Turbo store', 3: 'Dabbour Empire', 4: 'ANAQA' }; }
  return names;
}

function orderText(row, { serial, branch, branchName, district, error } = {}) {
  const d = JSON.parse(row.details || '{}');
  const t = new Date(row.created_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' });
  const items = (d.items || []).map((i) => `• ${i.title}${i.variant ? ` (${i.variant})` : ''} × ${i.qty}${i.weight ? ` — وزن ${i.weight}` : ''}`).join('\n');
  return `🛒 أوردر جديد ${row.name} — ${branchName || 'فرع ' + branch}
🕒 ${t}
👤 ${d.customer || '—'} · 📞 ${d.phone || '—'}
📍 ${district || [d.province, d.city].filter(Boolean).join(' / ') || '—'}
🏠 ${d.address || '—'}
${items}
💰 الإجمالي: ${Math.round(Number(row.amount) || 0)} ج
${serial ? `🧾 فاتورة ${serial}` : error ? `⚠️ متسجلش في Stores Empire: ${error}` : '🧾 الفاتورة بتتسجل…'}`;
}

// بيتنادى بعد ما الروبوت يسجّل الأوردر (أو يفشل أول مرة)
async function notifyOrder(row, info = {}) {
  const tg = require('../clients/telegram');
  const b = String(info.branch || '');
  const chats = [...new Set([...(branchChats()[b] || []), ...allChats()])];
  if (!chats.length) return;
  const text = orderText(row, { ...info, branchName: (await branchNames())[b] });
  for (const c of chats) await tg.call('sendMessage', { chat_id: c, text }).catch((e) => log('warn', `جروب ${c}: ${e.message}`));
}

// تجربة: رسالة أوردر وهمية في كل جروب متسجل
async function testAll() {
  const tg = require('../clients/telegram');
  const n = await branchNames();
  const fake = { name: '#TEST', created_at: new Date().toISOString(), amount: 478,
    details: JSON.stringify({ customer: 'عميل تجربة', phone: '01000000000', province: 'القاهرة', city: 'مدينة نصر', address: 'عنوان تجربة — مش أوردر حقيقي', items: [{ title: 'هودي شتوي', variant: 'اسود', qty: 2 }] }) };
  const out = [];
  const send = async (chat, label, branch) => {
    const text = '🧪 تجربة — مش أوردر حقيقي\n\n' + orderText(fake, { serial: 'D-TEST', branch, branchName: label, district: 'القاهره والجيزه والقليوبيه 1' });
    try { await tg.call('sendMessage', { chat_id: chat, text }); out.push({ chat, label, ok: true }); }
    catch (e) { out.push({ chat, label, ok: false, error: e.message }); }
  };
  for (const [b, chats] of Object.entries(branchChats())) for (const c of chats || []) await send(c, n[b] || 'فرع ' + b, b);
  for (const c of allChats()) await send(c, 'كل الفروع (مجمّع)', '');
  return { names: n, sent: out };
}

module.exports = { testAll, notifyOrder, addBranchChat, addAllChat, removeChat, branchNames, branchChats, allChats };
