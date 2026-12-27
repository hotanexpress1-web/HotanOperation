// واتساب العملاء (Green API): رسالة تسجيل الأوردر + التأكيد بالأزرار، ورد العميل بيتسجل على الأوردر
// الرسايل بتتحط في طابور (op_wa_msgs) وبتتبعت واحدة واحدة، فلو السيرفر عمل restart مفيش رسالة بتضيع ولا بتتكرر
const settings = require('../settings');
const { db, log, nowUtc, WA_USER } = require('./db');
const G = require('../clients/greenapi');
const { getState, setState } = require('../jobs/util');

db.exec(`
CREATE TABLE IF NOT EXISTS op_wa_msgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER,
  kind TEXT NOT NULL,                         -- info (تسجيل بس) | confirm (بأزرار) | reply | test
  auto INTEGER NOT NULL DEFAULT 0,            -- اتبعتت لوحدها مع الأوردر
  chat_id TEXT NOT NULL,
  text TEXT,                                  -- للرد والتجربة. رسالة الأوردر بتتكتب وقت الإرسال
  sig TEXT,                                   -- بصمة التفاصيل اللي العميل شافها
  status TEXT NOT NULL DEFAULT 'queued',      -- queued | sending | sent | failed | skipped
  tries INTEGER NOT NULL DEFAULT 0, next_at TEXT, error TEXT,
  message_id TEXT, delivery TEXT,             -- sent | delivered | read
  answer TEXT, answer_at TEXT, in_id TEXT,    -- yes | no
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), sent_at TEXT
);
CREATE TABLE IF NOT EXISTS op_wa_in (id TEXT PRIMARY KEY, at TEXT DEFAULT (datetime('now')));  -- ردود اتعالجت (من الـ webhook أو السحب)
CREATE INDEX IF NOT EXISTS idx_op_wa_order ON op_wa_msgs (order_id, id);
CREATE INDEX IF NOT EXISTS idx_op_wa_mid ON op_wa_msgs (message_id);
CREATE INDEX IF NOT EXISTS idx_op_wa_status ON op_wa_msgs (status, id);
`);

if (!db.prepare('PRAGMA table_info(op_wa_msgs)').all().some((c) => c.name === 'bulk')) db.exec('ALTER TABLE op_wa_msgs ADD COLUMN bulk INTEGER NOT NULL DEFAULT 0');

const orders = () => require('./orders');
const MODES = ['off', 'info', 'confirm'];
const mode = () => (MODES.includes(settings.get('wa_new')) ? settings.get('wa_new') : 'off');
const BUTTONS = [{ buttonId: 'yes', buttonText: '✅ تأكيد الأوردر' }, { buttonId: 'no', buttonText: '❌ إلغاء الأوردر' }];
const HOWTO = 'للتأكيد دوس الزرار أو ابعت 1\nوللإلغاء ابعت 2';
const HOWTO_TEXT = 'للتأكيد ابعت 1\nوللإلغاء ابعت 2';
const brand = () => settings.get('op_branch_name') || settings.get('brand_name') || 'Hotan Express';
const egp = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج`;
const tell = (text) => { try { require('../clients/telegram').send(text, { cat: 'whatsapp' }).catch(() => {}); } catch {} };

// ───── نص الرسالة ─────
const VARS = {
  'الاسم': (o) => o.name, 'رقم_الأوردر': (o) => o.code, 'البراند': () => brand(),
  'المنتجات': (o) => o.items.map((l) => `• ${[l.title, l.color, l.size].filter(Boolean).join(' - ')} × ${l.qty} = ${egp(l.qty * l.price)}`).join('\n'),
  'الشحن': (o) => egp(o.shipping), 'الخصم': (o) => egp(o.discount),
  'الإجمالي': (o) => egp(o.total) + (o.prepaid ? ' (مدفوع)' : ''),
  'المحافظة': (o) => o.gov || '', 'العنوان': (o) => o.address || '', 'الموبايل': (o) => o.phone || '',
};
// دالة في replace علشان «$» في اسم المنتج متتفهمش غلط
const fill = (tpl, o) => String(tpl).replace(/\{([^{}\n]{1,20})\}/g, (m, k) => (VARS[k.trim()] ? VARS[k.trim()](o) : m)).trim();
function orderText(o, withButtons) {
  let t = fill(settings.get('wa_text_order'), o);
  if (o.discount > 0 && !/\{\s*الخصم\s*\}/.test(settings.get('wa_text_order'))) t += `\n(بعد خصم ${egp(o.discount)})`;
  return withButtons ? `${t}\n\n${withButtons === 'buttons' ? HOWTO : HOWTO_TEXT}` : t;
}
const sigOf = (o) => JSON.stringify([o.total, o.gov, o.address, o.items.map((l) => [l.title, l.color, l.size, l.qty, l.price])]);

// ───── الطابور ─────
function enqueue({ order_id = null, kind, auto = 0, chat, text = null, user = null, bulk = 0 }) {
  const id = db.prepare('INSERT INTO op_wa_msgs (order_id, kind, auto, chat_id, text, created_by, bulk) VALUES (?,?,?,?,?,?,?)').run(order_id, kind, auto, chat, text, user, bulk).lastInsertRowid;
  setImmediate(() => pump().catch((e) => log('warn', 'واتساب: ' + e.message)));
  return Number(id);
}
// أوردر جديد (موظف أو Shopify). أي مشكلة هنا متوقفش تسجيل الأوردر
function onNewOrder(id) {
  try {
    const m = mode();
    if (m === 'off' || !G.ready()) return;
    const o = orders().get(id), chat = o && G.chatOf(o.phone);
    if (!o) return;
    if (!chat) return orders().event(id, null, '📲 واتساب: الرقم مش مظبوط، الرسالة متبعتتش');
    enqueue({ order_id: id, kind: m, auto: 1, chat });
  } catch (e) { log('warn', 'واتساب: ' + e.message); }
}
// زرار «ابعت تأكيد» من كارت الأوردر
function askConfirm(user, id) {
  if (!G.ready()) throw new Error('واتساب مش متوصل — الأدمن يحط بيانات Green API في الإعدادات');
  const o = orders().get(id);
  if (!o) throw new Error('الفاتورة مش موجودة');
  if (!orders().OPEN.includes(o.status)) throw new Error('الأوردر ده مش مستني تأكيد');
  const chat = G.chatOf(o.phone);
  if (!chat) throw new Error('رقم العميل مش رقم موبايل مصري مظبوط');
  if (db.prepare("SELECT 1 FROM op_wa_msgs WHERE order_id=? AND kind='confirm' AND (status IN ('queued','sending') OR (status='sent' AND answer IS NULL AND sent_at>=datetime('now','-2 minutes')))").get(id)) throw new Error('الرسالة لسه مبعوتة حالًا — استنى دقيقتين');
  enqueue({ order_id: id, kind: 'confirm', chat, user: user.id });
  db.prepare('UPDATE op_orders SET wa_flag=NULL WHERE id=?').run(id);
  orders().event(id, user.id, '📲 بعت طلب تأكيد على واتساب');
  return o;
}
// إرسال جماعي: اللي رد، أو اتبعتله في آخر 24 ساعة، أو رقمه غلط، بيتساب
function askMany(user, ids) {
  if (!G.ready()) throw new Error('واتساب مش متوصل — الأدمن يحط بيانات Green API في الإعدادات');
  ids = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger))].slice(0, 500);
  if (!ids.length) throw new Error('علّم على أوردر واحد على الأقل');
  const r = { sent: 0, recent: 0, bad: 0, closed: 0 };
  for (const id of ids) {
    const o = orders().get(id);
    if (!o || !orders().OPEN.includes(o.status)) { r.closed++; continue; }
    const chat = G.chatOf(o.phone);
    if (!chat) { r.bad++; continue; }
    if (db.prepare("SELECT 1 FROM op_wa_msgs WHERE order_id=? AND kind='confirm' AND (answer IS NOT NULL OR status IN ('queued','sending') OR (status='sent' AND sent_at>=datetime('now','-24 hours')))").get(id)) { r.recent++; continue; }
    enqueue({ order_id: id, kind: 'confirm', chat, user: user.id, bulk: 1 });
    orders().event(id, user.id, '📲 طلب تأكيد على واتساب (إرسال جماعي)');
    r.sent++;
  }
  return r;
}
const bulkLeft = () => db.prepare("SELECT COUNT(*) n FROM op_wa_msgs WHERE bulk=1 AND status='queued'").get().n;
const stopBulk = () => db.prepare("UPDATE op_wa_msgs SET status='skipped', error='الإرسال الجماعي اتوقف' WHERE bulk=1 AND status='queued'").run().changes;
function sendTest(user, phone) {
  const chat = G.chatOf(require('../ops/core').normPhone(phone));
  if (!chat) throw new Error('رقم الموبايل غلط');
  enqueue({ kind: 'test', chat, user: user.id, text: `رسالة تجربة من ${brand()} ✅\nدوس أي زرار علشان نتأكد إن الردود بتوصل للسيستم.` });
}

const GAP = Number(process.env.WA_GAP_MS || 3000); // بين كل رسالة والتانية علشان الرقم ميتحظرش
let busy = null;
function pump() { return (busy ||= drain().finally(() => { busy = null; })); }
async function drain() {
  while (G.ready()) {
    // الردود الأول (العميل مستني)
    const m = db.prepare("SELECT * FROM op_wa_msgs WHERE status='queued' AND (next_at IS NULL OR next_at<=?) ORDER BY kind='reply' DESC, bulk, id LIMIT 1").get(nowUtc());
    if (!m) return;
    // الجماعي أبطأ (8 لـ 15 ثانية) علشان واتساب ميحظرش الرقم
    if (await deliver(m)) await new Promise((r) => setTimeout(r, m.bulk && GAP >= 1000 ? 8000 + Math.random() * 7000 : GAP));
  }
}
async function deliver(m) {
  const set = (f) => db.prepare(`UPDATE op_wa_msgs SET ${Object.keys(f).map((k) => `${k}=@${k}`).join(', ')} WHERE id=@id`).run({ ...f, id: m.id });
  let text = m.text, sig = null;
  if (m.kind === 'info' || m.kind === 'confirm') {
    const o = orders().get(m.order_id);
    // اتأكد أو اتلغى قبل ما تتبعت، أو الطابور واقف من بدري
    const old = m.auto && Date.now() - Date.parse(m.created_at.replace(' ', 'T') + 'Z') > 12 * 3600000;
    if (!o || old || !orders().OPEN.includes(o.status) || (m.auto && mode() === 'off')) { set({ status: 'skipped' }); return false; }
    m.chat_id = G.chatOf(o.phone) || m.chat_id; // الرقم ممكن يكون اتصلح بعدها
    text = o; sig = sigOf(o);
  }
  set({ status: 'sending', tries: m.tries + 1, sig, chat_id: m.chat_id });
  try {
    const ask = m.kind === 'confirm' || m.kind === 'test';
    const body = (w) => (m.kind === 'test' ? `${text}\n\n${w === 'buttons' ? HOWTO : HOWTO_TEXT}` : m.kind === 'reply' ? text : orderText(text, ask && w));
    let mid;
    if (ask && settings.get('wa_buttons') !== '0') {
      // الأزرار «تجريبية» عند Green API: لو اترفضت نبعت نفس الرسالة نص والعميل يرد بـ 1 أو 2
      try { mid = await G.sendButtons(m.chat_id, body('buttons'), brand(), BUTTONS); }
      catch (e) { if (e.retry || !e.status || [401, 403, 466].includes(e.status)) throw e; log('warn', `${e.message} — الأزرار اترفضت، اتبعتت نص`); }
    }
    if (!mid) mid = await G.sendText(m.chat_id, body('text'));
    set({ status: 'sent', message_id: mid || null, sent_at: nowUtc(), delivery: 'sent', error: null });
    if (m.auto) orders().event(m.order_id, null, m.kind === 'confirm' ? '📲 اتبعت للعميل تفاصيل الأوردر وطلب التأكيد على واتساب' : '📲 اتبعت للعميل رسالة تسجيل الأوردر على واتساب');
  } catch (e) {
    if (e.retry && m.tries < 5) set({ status: 'queued', next_at: new Date(Date.now() + 60000 * 2 ** m.tries).toISOString().slice(0, 19).replace('T', ' '), error: e.message });
    else failed(m, e.message);
  }
  return true;
}
let toldAt = 0;
function failed(m, why) {
  db.prepare("UPDATE op_wa_msgs SET status='failed', error=? WHERE id=?").run(why, m.id);
  log('warn', `${why}${m.order_id ? ` (فاتورة ${orders().get(m.order_id)?.code})` : ''}`);
  if (m.order_id && m.kind !== 'reply') orders().event(m.order_id, null, `📲 رسالة الواتساب متبعتتش — ${why}`);
  // مشكلة عامة (توكن / باقة) ← تنبيه مرة كل ساعة
  if (!/مفيهوش واتساب/.test(why) && Date.now() - toldAt > 3600000) { toldAt = Date.now(); tell(`⚠️ رسايل الواتساب للعملاء مش بتتبعت\n${why}`); }
}
// restart في نص الإرسال: منعرفش وصلت ولا لأ، فمنكررهاش
db.prepare("UPDATE op_wa_msgs SET status='failed', error='السيرفر عمل restart وقت الإرسال — ممكن تكون وصلت' WHERE status='sending'").run();

// ───── رد العميل ─────
const plain = (s) => String(s || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
// كلمات صريحة بس: «تمام» و«اه» ممكن يكونوا رد على كلام تاني مع الموظف
const YES = ['1', 'yes', 'تاكيد', 'اكد', 'تاكيد الاوردر'], NO = ['2', 'no', 'الغاء', 'الغي', 'الغاء الاوردر'];
const parse = (s) => { const t = plain(s).toLowerCase(); return YES.includes(t) ? 'yes' : NO.includes(t) ? 'no' : null; };
const reply = (chat, order, text) => enqueue({ order_id: order?.id ?? null, kind: 'reply', chat, text });

function flag(o, text, alert = false) {
  db.prepare('UPDATE op_orders SET wa_flag=? WHERE id=?').run(text, o.id);
  orders().event(o.id, WA_USER, `⚠️ ${text}`);
  if (alert) tell(`⚠️ ${o.code} — ${text}\n👤 ${o.name} — ${o.phone || ''}`);
}
function answered(m, ans, inId) {
  if (m.in_id && m.in_id === inId) return; // نفس الرد وصل تاني من Green API
  if (m.answer === ans) return;
  db.prepare('UPDATE op_wa_msgs SET answer=?, answer_at=?, in_id=? WHERE id=?').run(ans, nowUtc(), inId || null, m.id);
  if (m.kind === 'test') { reply(m.chat_id, null, `وصل ردك للسيستم ✅ (${ans === 'yes' ? 'تأكيد' : 'إلغاء'})`); return; }
  const O = orders(), user = { id: WA_USER, name: 'العميل' };
  let o = O.get(m.order_id);
  if (!o) return;
  const say = (k) => reply(m.chat_id, o, fill(settings.get(k), o));
  const wait = (text, alert) => { flag(o, text, alert); say('wa_text_wait'); };
  if (ans === 'yes') {
    if (o.status === 'confirmed' || (o.status === 'handed' && !o.cs_back)) {
      // كان طلب إلغاء بعد التأكيد ورجع أكد
      db.prepare('UPDATE op_orders SET wa_flag=NULL WHERE id=?').run(o.id);
      O.event(o.id, WA_USER, 'أكد الأوردر على واتساب'); return say('wa_text_yes');
    }
    if (o.status === 'handed') return wait('العميل أكد على واتساب والأوردر عند مكتب الشحن — راجعه');
    if (o.status === 'cancelled' && (o.status_by !== WA_USER || o.shopify_cancelled)) return wait('العميل أكد على واتساب بس الأوردر ملغي — كلّمه', true);
    if (m.sig !== sigOf(o)) return wait('العميل أكد على واتساب بس الفاتورة اتعدلت بعد الرسالة — ابعتله تاني أو كلّمه');
    try {
      if (o.status === 'cancelled') { O.setStatus(user, o.id, { to: 'new' }); o = O.get(o.id); }
      O.setStatus(user, o.id, { to: 'confirmed' });
    } catch (e) { return wait(`العميل أكد على واتساب بس محتاج مراجعة: ${e.message}`); }
    return say('wa_text_yes');
  }
  if (o.status === 'cancelled') { O.event(o.id, WA_USER, 'لغى على واتساب'); return say('wa_text_no'); }
  if (!O.OPEN.includes(o.status)) return wait(`العميل طلب إلغاء على واتساب بعد ما الأوردر ${o.status === 'handed' ? 'اتسلم للمكتب' : 'اتأكد'}`, true);
  if (settings.get('wa_no_action') === 'flag') return wait('العميل اختار «إلغاء» على واتساب — كلّمه');
  O.setStatus(user, o.id, { to: 'cancelled', note: 'العميل لغى على واتساب' });
  say('wa_text_no');
}

// ───── الـ webhook ─────
function incoming(p) {
  if (String(p?.instanceData?.idInstance ?? '') !== String(settings.get('wa_instance'))) return;
  setState('wa_hook_at', String(Date.now()));
  if (p.typeWebhook === 'outgoingMessageStatus') return delivery(p);
  if (p.typeWebhook === 'stateInstanceChanged') {
    if (['notAuthorized', 'blocked', 'suspended', 'yellowCard'].includes(p.stateInstance)) tell(`⚠️ واتساب العملاء ${p.stateInstance === 'notAuthorized' ? 'اتفصل — ادخل Green API واعمل مسح QR تاني' : `موقوف مؤقتًا (${p.stateInstance})`}`);
    return;
  }
  if (p.typeWebhook !== 'incomingMessageReceived') return;
  handleIn(p);
}
// رسالة من عميل — من الـ webhook أو من سجل Green API. كل رسالة بتتعالج مرة واحدة
function handleIn(p) {
  const d = p.messageData || {};
  let chat = String(p.senderData?.chatId || '');
  if (/@lid$/.test(chat) && /@c\.us$/.test(p.senderData?.sender || '')) chat = p.senderData.sender;
  if (/@g\.us$/.test(chat)) return;
  if (p.idMessage && !db.prepare('INSERT OR IGNORE INTO op_wa_in (id) VALUES (?)').run(String(p.idMessage)).changes) return;
  // شكل رد الزرار مختلف في التوثيق نفسه، فبنقبل كل الأشكال
  const b = d.templateButtonReplyMessage || d.interactiveButtonsResponse || d.interactiveButtonsReplyMessage || d.buttonsResponseMessage;
  const ans = b ? parse(b.selectedId || b.selectedButtonId) || parse(b.selectedDisplayText || b.selectedButtonText) : parse(d.textMessageData?.textMessage ?? d.extendedTextMessageData?.text);
  if (!ans) { if (b || /button/i.test(d.typeMessage || '')) log('warn', `واتساب: رد زرار مش مفهوم (${d.typeMessage})`); return; }
  const quoted = b?.stanzaId || d.quotedMessage?.stanzaId || d.extendedTextMessageData?.stanzaId;
  if (quoted) {
    const m = db.prepare("SELECT * FROM op_wa_msgs WHERE message_id=? AND kind IN ('confirm','test')").get(quoted);
    // لازم نفس الشات اللي اتبعتله (‎@lid = واتساب مخبّي الرقم)
    if (m && (m.chat_id === chat || /@lid$/.test(chat))) return answered(m, ans, p.idMessage);
    if (!b || m) return; // رد على رسالة تانية
  }
  // من غير اقتباس: آخر رسالة مستنية رد من نفس الرقم
  const wait = db.prepare(`SELECT m.* FROM op_wa_msgs m LEFT JOIN op_orders o ON o.id=m.order_id WHERE m.chat_id=? AND m.kind IN ('confirm','test') AND m.status='sent' AND m.answer IS NULL AND m.sent_at>=datetime('now','-3 days')
    AND (m.kind='test' OR o.status IN ('new','no_answer','closed')) ORDER BY m.id DESC`).all(chat)
    // رسالة قديمة من قبل ما نسأله مش رد (الساعة ممكن تفرق ثواني)
    .filter((m) => !p.timestamp || p.timestamp * 1000 >= Date.parse(m.sent_at.replace(' ', 'T') + 'Z') - 10000);
  if (!wait.length) return;
  if (new Set(wait.map((m) => m.order_id)).size > 1) return void reply(chat, null, 'عندك أكتر من أوردر 🙏\nاعمل «رد» (Reply) على رسالة الأوردر اللي تقصده وابعت 1 للتأكيد أو 2 للإلغاء.');
  answered(wait[0], ans, p.idMessage);
}
const RANK = { sent: 1, delivered: 2, read: 3 };
function delivery(p) {
  const m = p.idMessage && db.prepare('SELECT * FROM op_wa_msgs WHERE message_id=?').get(p.idMessage);
  if (!m) return;
  if (RANK[p.status]) { if (RANK[p.status] > (RANK[m.delivery] || 0)) db.prepare("UPDATE op_wa_msgs SET delivery=?, status='sent' WHERE id=?").run(p.status, m.id); return; }
  if (m.status === 'failed' || RANK[m.delivery] > 1) return;
  if (p.status === 'noAccount') failed(m, 'الرقم مفيهوش واتساب');
  else if (p.status === 'failed') failed(m, `واتساب: ${String(p.description || 'الإرسال فشل').slice(0, 150)}`);
}

// آخر رسالة أوردر — للكارت
const stateOf = (orderId) => db.prepare("SELECT kind, status, delivery, answer, answer_at, sent_at, error FROM op_wa_msgs WHERE order_id=? AND kind IN ('info','confirm') AND status<>'skipped' ORDER BY id DESC LIMIT 1").get(orderId) || null;

// ───── الربط من الإعدادات ─────
async function connect({ force = false } = {}) {
  const url = G.webhookUrl();
  if (!url) throw new Error('لينك السيرفر (PUBLIC_URL) مش متسجل في ‎.env');
  const st = await G.state();
  if (st !== 'authorized') throw new Error(st === 'notAuthorized' ? 'البيانات صح بس الواتساب مش متربوط — امسح الـ QR من حسابك على Green API الأول' : `حالة الواتساب على Green API: ${st}`);
  const cur = await G.getSettings();
  if (cur.webhookUrl && cur.webhookUrl !== url && !force) return { other: cur.webhookUrl };
  await G.setWebhook();
  link(true, 'الردود متوصلة');
  return { ok: true, message: 'الواتساب متوصل ✅ — استنى 5 دقايق وابعت رسالة تجربة' };
}

// ───── الردود لازم توصل: بنراجع الربط لوحدنا، وبنسحب الردود لو اللحظي واقف ─────
const link = (ok, msg) => setState('wa_link', JSON.stringify({ ok, msg }));
function linkState() { try { return G.ready() ? JSON.parse(getState('wa_link') || 'null') : null; } catch { return null; } }
let toldLink = '';
async function ensureLink() {
  if (!G.ready()) return;
  try {
    const url = G.webhookUrl();
    if (!url) return link(false, 'لينك السيرفر (PUBLIC_URL) مش متسجل');
    const st = await G.state();
    if (st !== 'authorized') { const m = st === 'notAuthorized' ? 'الواتساب مش متربوط على Green API — امسح الـ QR تاني' : `حالة الواتساب على Green API: ${st}`; link(false, m); if (toldLink !== m) { toldLink = m; tell(`⚠️ واتساب العملاء: ${m}`); } return; }
    const c = await G.getSettings();
    if (c.webhookUrl && c.webhookUrl !== url) return link(false, 'الردود بتروح لسيستم تاني — دوس «احفظ ووصّل» في الإعدادات وحوّلها هنا');
    // setSettings بيعمل restart للواتساب هناك، فمبتتبعتش إلا لو فيه حاجة ناقصة
    if (c.webhookUrl !== url || !G.verify(c.webhookUrlToken) || c.incomingWebhook !== 'yes' || c.outgoingWebhook !== 'yes') {
      if (Date.now() - Number(getState('wa_set_at') || 0) < 15 * 60000) return;
      setState('wa_set_at', String(Date.now()));
      await G.setWebhook();
      log('info', 'واتساب: ربط الردود اتظبط لوحده');
    }
    toldLink = ''; link(true, 'الردود متوصلة');
  } catch (e) { link(false, e.message); }
}
// سجل Green API ← نفس شكل الـ webhook
const asHook = (e) => ({ idMessage: e.idMessage, timestamp: e.timestamp, senderData: { chatId: e.chatId, sender: e.senderId }, messageData: {
  typeMessage: e.typeMessage, templateButtonReplyMessage: e.templateButtonReplyMessage || e.templateButtonsReplyMessage || e.interactiveButtonsResponse || e.interactiveButtonsReplyMessage || e.buttonsResponseMessage,
  textMessageData: e.textMessage ? { textMessage: e.textMessage } : undefined, extendedTextMessageData: e.extendedTextMessage || e.extendedTextMessageData, quotedMessage: e.quotedMessage } });
let pulling = false;
async function pullReplies() {
  if (pulling || !G.ready()) return 0;
  const w = db.prepare("SELECT MIN(sent_at) t FROM op_wa_msgs WHERE kind IN ('confirm','test') AND status='sent' AND answer IS NULL AND sent_at>=datetime('now','-3 days')").get().t;
  if (!w) return 0;
  pulling = true;
  try {
    const since = Date.parse(w.replace(' ', 'T') + 'Z'), rows = await G.incomingLog(Math.min(4320, Math.ceil((Date.now() - since) / 60000) + 2));
    if (!Array.isArray(rows)) return 0;
    // الأقدم الأول، وأي حاجة قبل أول رسالة مستنية ملهاش لازمة
    for (const e of rows.filter((x) => x.timestamp * 1000 >= since - 10000).sort((a, b) => a.timestamp - b.timestamp)) {
      try { handleIn(asHook(e)); } catch (er) { log('error', 'واتساب — رد عميل: ' + er.message); }
    }
    return rows.length;
  } finally { pulling = false; }
}

module.exports = { ensureLink, linkState, pullReplies, MODES, mode, onNewOrder, askConfirm, askMany, bulkLeft, stopBulk, sendTest, pump, incoming, stateOf, connect, ready: G.ready };
