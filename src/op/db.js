// سيستم الأوبريشن الجديد (docs/OPS_SPEC.md) — الجداول + أدوات مشتركة
// كل الجداول بتبدأ بـ op_ علشان متتلخبطش مع القديم (ops_ — على /ops-old)
const { db, log } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS op_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  emp_no TEXT,                                -- رقم الموظف (بيتكتب في عمود «شركة» في شيت الطباعة)
  pass_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_accountant INTEGER NOT NULL DEFAULT 0,   -- دور «محاسب»: السلف والحوافز وصرف المرتبات
  sections TEXT NOT NULL DEFAULT '[]',        -- الأقسام اللي يشوفها (JSON)
  daily_hours REAL NOT NULL DEFAULT 8,
  salary REAL NOT NULL DEFAULT 0,             -- المرتب الثابت الشهري
  day_off INTEGER NOT NULL DEFAULT 5,         -- يوم الإجازة الأسبوعي (0 الأحد … 5 الجمعة 6 السبت · -1 مفيش)
  start_date TEXT,                            -- أول يوم شغل (اللي قبله مش غياب)
  active INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS op_sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,                   -- 0 = الأدمن الرئيسي (كلمة سر اللوحة)
  created_at TEXT DEFAULT (datetime('now')),
  last_seen TEXT
);
-- الحضور والانصراف: كل دخول = صف (ممكن أكتر من مرة في اليوم)
CREATE TABLE IF NOT EXISTS op_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,                          -- يوم الدخول بتوقيت القاهرة
  in_at TEXT NOT NULL,                        -- UTC
  out_at TEXT,                                -- UTC — فاضي = لسه جوه / نسي الانصراف
  edited_by INTEGER,                          -- لو الأدمن/المحاسب عدّل
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_att ON op_attendance (user_id, day);
-- أيام إجازة/إذن مدفوعة (مش غياب): لموظف أو للكل (user_id=0)
CREATE TABLE IF NOT EXISTS op_excused (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL DEFAULT 0,
  day TEXT NOT NULL,
  note TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (user_id, day)
);
-- سلف / حوافز / صرف مرتب
CREATE TABLE IF NOT EXISTS op_money (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                         -- advance | bonus | salary
  amount REAL NOT NULL,
  month TEXT NOT NULL,                        -- YYYY-MM (الشهر اللي بتتحسب فيه)
  day TEXT NOT NULL,
  note TEXT,
  ledger_id INTEGER,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_money ON op_money (month, user_id);
-- الحسابات: وارد / صادر (تلقائي أو يدوي)
CREATE TABLE IF NOT EXISTS op_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dir TEXT NOT NULL,                          -- in | out
  amount REAL NOT NULL,
  category TEXT,                              -- مرتب · سلفة · بضاعة · تقفيل مكتب شحن · نثرية · …
  title TEXT,
  day TEXT NOT NULL,
  note TEXT,
  ref_type TEXT, ref_id TEXT,
  user_id INTEGER,                            -- الموظف (للمرتب/السلفة)
  auto INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_ledger ON op_ledger (day);
-- المخزون
CREATE TABLE IF NOT EXISTS op_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sizes TEXT NOT NULL DEFAULT '[]',           -- [] = لا يوجد
  colors TEXT NOT NULL DEFAULT '[]',
  sale_price REAL NOT NULL DEFAULT 0,
  shopify_id TEXT UNIQUE,                     -- gid://shopify/Product/…
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS op_variant_links (
  shopify_variant TEXT PRIMARY KEY,           -- رقم الـ variant (أرقام بس)
  product_id INTEGER NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS op_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
  opening INTEGER NOT NULL DEFAULT 0,         -- رصيد افتتاحي (من غير صادر)
  total REAL NOT NULL DEFAULT 0,
  day TEXT,
  note TEXT,
  ledger_id INTEGER,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
-- كل سطر في الباتش (منتج/لون/مقاس) = lot بسعر شرائه — الخروج بالأقدم الأول (FIFO)
CREATE TABLE IF NOT EXISTS op_lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  qty_in INTEGER NOT NULL,
  unit_cost REAL NOT NULL,
  remaining INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_lots ON op_lots (product_id, color, size, id);
-- كل حركة مخزون. qty موجب = دخول، سالب = خروج. lot_id فاضي + pending=1 = خرج والمخزون صفر (بالسالب، مستني باتش)
CREATE TABLE IF NOT EXISTS op_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL,
  lot_id INTEGER,
  unit_cost REAL,
  pending INTEGER NOT NULL DEFAULT 0,
  reason TEXT,                                -- batch | order | return | writeoff | …
  ref_type TEXT, ref_id TEXT,
  user_id INTEGER,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_moves_key ON op_moves (product_id, color, size);
CREATE INDEX IF NOT EXISTS idx_op_moves_ref ON op_moves (ref_type, ref_id);
-- العملاء (الرقم فريد)
CREATE TABLE IF NOT EXISTS op_customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,                          -- 01xxxxxxxxx (فاضي لو رقم Shopify مش مفهوم)
  phone2 TEXT,
  gov TEXT,
  address TEXT,
  created_by INTEGER,                         -- فاضي = السيستم (Shopify)
  created_at TEXT DEFAULT (datetime('now'))
);
-- الفواتير. بيانات العميل نسخة وقت الفاتورة (تعديل العميل بعدين مبيغيرش فاتورة قديمة)
CREATE TABLE IF NOT EXISTS op_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no INTEGER NOT NULL UNIQUE,                 -- 1 ← H-0001
  customer_id INTEGER,
  name TEXT NOT NULL, phone TEXT, phone2 TEXT, gov TEXT, address TEXT,
  subtotal REAL NOT NULL DEFAULT 0,
  shipping REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  extra REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  prepaid INTEGER NOT NULL DEFAULT 0,         -- مدفوع أونلاين على Shopify
  note TEXT,
  status TEXT NOT NULL DEFAULT 'new',         -- new (لم يتم التأكيد) | no_answer (لا يرد) | closed (مغلق) | cancelled (لاغي) | confirmed (تم التأكيد) | handed (اتسلم لمكتب — الموقف في ship)
  source TEXT NOT NULL DEFAULT 'manual',      -- manual | shopify
  shopify_id TEXT UNIQUE, shopify_name TEXT,
  shopify_sig TEXT,                           -- بصمة أصناف وإجمالي Shopify (لو اتعدل هناك)
  created_by INTEGER,                         -- فاضي = السيستم (Shopify)
  created_at TEXT DEFAULT (datetime('now')),
  updated_by INTEGER, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_op_orders_status ON op_orders (status, id);
CREATE INDEX IF NOT EXISTS idx_op_orders_phone ON op_orders (phone);
CREATE TABLE IF NOT EXISTS op_order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  product_id INTEGER,                         -- فاضي = صنف Shopify مش مربوط بالمخزون
  title TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL,
  price REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_op_items ON op_order_items (order_id);
CREATE TABLE IF NOT EXISTS op_order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  user_id INTEGER,
  text TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_events ON op_order_events (order_id, id);
`);

// أعمدة قسم التأكيد (على جدول موجود)
{
  const have = new Set(db.prepare('PRAGMA table_info(op_orders)').all().map((c) => c.name));
  for (const [c, t] of [['status_at', 'TEXT'], ['status_by', 'INTEGER'], ['tries', 'INTEGER NOT NULL DEFAULT 0'], ['staff_note', 'TEXT'],
    ['confirmed_by', 'INTEGER'], ['confirmed_at', 'TEXT'], ['shopify_cancelled', 'INTEGER NOT NULL DEFAULT 0']]) if (!have.has(c)) db.exec(`ALTER TABLE op_orders ADD COLUMN ${c} ${t}`);
}

// الطباعة + مكاتب الشحن + المتابعة + التقفيل
db.exec(`
CREATE TABLE IF NOT EXISTS op_offices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  refuse_pct REAL NOT NULL DEFAULT 50,        -- نسبة من سعر المحافظة على الرفض / لم يرد بعد الوصول
  chat_id TEXT,                               -- جروب تليجرام المكتب (/office)
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS op_office_prices (office_id INTEGER NOT NULL, gov TEXT NOT NULL, price REAL NOT NULL, PRIMARY KEY (office_id, gov));
-- شيت = تسليمة لمكتب شحن
CREATE TABLE IF NOT EXISTS op_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  office_id INTEGER NOT NULL,
  govs TEXT, count INTEGER, total REAL,
  sent_at TEXT, send_error TEXT,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS op_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_id INTEGER NOT NULL, office_id INTEGER NOT NULL,
  count INTEGER, expected REAL NOT NULL, received REAL NOT NULL,
  note TEXT, day TEXT, ledger_id INTEGER,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS op_ship_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL, user_id INTEGER, state TEXT NOT NULL,
  via TEXT NOT NULL,                          -- follow | settle
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_op_ship_log ON op_ship_log (created_at);
CREATE TABLE IF NOT EXISTS op_follow_govs (gov TEXT PRIMARY KEY, user_id INTEGER NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS op_follow_excuse (user_id INTEGER NOT NULL, day TEXT NOT NULL, by_user INTEGER, PRIMARY KEY (user_id, day));
`);
{
  const add = (table, cols) => {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [c, t] of cols) if (!have.has(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${t}`);
  };
  add('op_orders', [['printed_at', 'TEXT'], ['sheet_id', 'INTEGER'], ['office_id', 'INTEGER'], ['handed_at', 'TEXT'],
    ['ship', 'TEXT'], ['ship_at', 'TEXT'], ['ship_by', 'INTEGER'], ['ship_qty', 'INTEGER'], ['ship_amount', 'REAL'], ['ship_note', 'TEXT'],
    // رجع لخدمة العملاء من المتابعة (البضاعة عند المكتب والمخزون مخصوم): cs_state/cs_at = آخر محاولة اتصال
    ['cs_back', 'INTEGER NOT NULL DEFAULT 0'], ['cs_state', 'TEXT'], ['cs_at', 'TEXT'],
    ['settlement_id', 'INTEGER'], ['ship_fee', 'REAL'],
    ['ret_expected', 'INTEGER NOT NULL DEFAULT 0'], ['ret_good', 'INTEGER'], ['ret_bad', 'INTEGER'], ['ret_at', 'TEXT'], ['ret_by', 'INTEGER'], ['ret_note', 'TEXT']]);
  add('op_orders', [['wa_flag', 'TEXT']]); // رد واتساب محتاج مراجعة موظف
  add('op_order_items', [['ret_good', 'INTEGER'], ['ret_bad', 'INTEGER']]);
  db.exec('CREATE INDEX IF NOT EXISTS idx_op_orders_sheet ON op_orders (sheet_id)');
}

// ───── الأقسام (الصلاحيات) ─────
const SECTIONS = [
  { key: 'dashboard', t: 'الداشبورد', icon: '📊' },
  { key: 'users', t: 'المستخدمين', icon: '👥' },
  { key: 'stock', t: 'المخزون', icon: '📦' },
  { key: 'bank', t: 'بنك المنتجات', icon: '🗂' },
  { key: 'invoices', t: 'تسجيل الأوردر', icon: '🧾' },
  { key: 'confirm', t: 'تأكيد الأوردرات', icon: '📞' },
  { key: 'print', t: 'طباعة الأوردرات', icon: '🖨' },
  { key: 'follow', t: 'متابعة الشحن', icon: '🚚' },
  { key: 'returns', t: 'استلام المرتجع', icon: '↩️' },
  { key: 'handover', t: 'تسليم لمكتب الشحن', icon: '📤' },
  { key: 'reports', t: 'التقارير', icon: '📈' },
  { key: 'accounts', t: 'الحسابات', icon: '💰' },
];
// الأقسام اللي اتبنت لحد دلوقتي (الباقي بيظهر «قريبًا»)
const BUILT = SECTIONS.map((s) => s.key);

// ───── الوقت ─────
const nowUtc = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const cairoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
const toDate = (s) => (s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : String(s).replace(' ', 'T') + 'Z') : null);
function cairoOffsetMs(d) {
  const z = (tz) => new Date(d.toLocaleString('en-US', { timeZone: tz }));
  return z('Africa/Cairo') - z('UTC');
}
// «2026-12-09» + «09:30» بتوقيت القاهرة ← UTC
function cairoToUtc(day, hm) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day || '') || !/^\d{1,2}:\d\d$/.test(hm || '')) return null;
  const [h, m] = hm.split(':').map(Number);
  const guess = Date.parse(`${day}T00:00:00Z`) + (h * 60 + m) * 60000;
  const off = cairoOffsetMs(new Date(guess));
  return new Date(guess - off).toISOString().slice(0, 19).replace('T', ' ');
}
// «2026-12-09T14:05:30» بتوقيت القاهرة ← UTC (بالثانية)
function cairoDT(s, end = false) {
  const m = String(s || '').match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::(\d\d))?/);
  const u = m && cairoToUtc(m[1], m[2]);
  return u ? u.slice(0, 17) + (m[3] || (end ? '59' : '00')) : null;
}
const cairoHM = (utc) => { const d = toDate(utc); return d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) : ''; };
const monthOf = (day) => String(day || cairoDay()).slice(0, 7);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ───── الحسابات (وارد/صادر) — الشاشة نفسها في قسم ١١ ─────
function ledgerAdd({ dir, amount, category, title, day, note, ref_type, ref_id, user_id, auto = 1, created_by }) {
  if (!['in', 'out'].includes(dir)) throw new Error('نوع الحركة غلط');
  const a = round2(amount);
  if (!(a > 0)) return null;
  return db.prepare(`INSERT INTO op_ledger (dir, amount, category, title, day, note, ref_type, ref_id, user_id, auto, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(dir, a, category || null, title || null, day || cairoDay(), note || null, ref_type || null, ref_id != null ? String(ref_id) : null, user_id ?? null, auto ? 1 : 0, created_by ?? null).lastInsertRowid;
}
function ledgerDelete(id) { if (id) db.prepare('DELETE FROM op_ledger WHERE id=?').run(id); }

// العميل نفسه لما يأكد أو يلغي من واتساب (زي «موظف» في السجل والتقارير)
const WA_USER = -1, WA_NAME = 'العميل (واتساب)';

module.exports = { WA_USER, WA_NAME, db, log, SECTIONS, BUILT, nowUtc, cairoDay, toDate, cairoToUtc, cairoDT, cairoHM, monthOf, round2, ledgerAdd, ledgerDelete };
