// نظام الأوبريشن: الأوردرات (من Shopify) ← التأكيد ← التجهيز ← الشحن (بوسطة) ← التسليم، والستوك
// الستوك: الأوردر أول ما يتعمل الكمية «بتتحجز» (برتقاني)، ولما يتسلم فعلًا بتتخصم من الموجود.
const { db, log } = require('../db');
const settings = require('../settings');
const { cairoDate, getState, setState } = require('../jobs/util');

db.exec(`
CREATE TABLE IF NOT EXISTS ops_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,                       -- admin | support | warehouse | shipping
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ops_sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,                 -- 0 = الأدمن الرئيسي (كلمة سر اللوحة)
  created_at TEXT DEFAULT (datetime('now')),
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS ops_orders (
  id TEXT PRIMARY KEY,                      -- gid://shopify/Order/...
  name TEXT,                                -- #1001
  created_at TEXT,
  date TEXT,                                -- يوم الأوردر بتوقيت القاهرة
  customer TEXT, phone TEXT, phone2 TEXT, email TEXT,
  address TEXT, city TEXT, province TEXT, customer_note TEXT,
  amount REAL DEFAULT 0, shipping REAL DEFAULT 0, cod REAL DEFAULT 0, financial TEXT, customer_orders INTEGER,
  creative_id INTEGER, source TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  stock_state TEXT NOT NULL DEFAULT 'reserved', -- reserved (محجوز) | deducted (اتخصم) | released (مش محسوب)
  delivery_date TEXT,                       -- ميعاد التسليم اللي العميل اتفق عليه
  call_attempts INTEGER DEFAULT 0,
  next_call_at TEXT,                        -- إمتى نتصل تاني (مردش / مؤجل)
  report TEXT,                              -- آخر تقرير من خدمة العملاء
  dup_of TEXT,                              -- أوردر مفتوح تاني لنفس الرقم
  tracking TEXT, bosta_id TEXT, bosta_state INTEGER, bosta_text TEXT, bosta_reason TEXT, bosta_at TEXT,
  cancel_reason TEXT, cancelled_by INTEGER, cancelled_at TEXT, shopify_cancelled INTEGER DEFAULT 0,
  confirmed_by INTEGER, confirmed_at TEXT, ready_at TEXT, shipped_at TEXT, delivered_at TEXT, returned_at TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ops_status ON ops_orders (status, created_at);
CREATE INDEX IF NOT EXISTS idx_ops_phone ON ops_orders (phone);
CREATE INDEX IF NOT EXISTS idx_ops_tracking ON ops_orders (tracking);
CREATE TABLE IF NOT EXISTS ops_order_items (
  order_id TEXT NOT NULL,
  line_id TEXT NOT NULL,
  stock_key TEXT NOT NULL,
  title TEXT, variant TEXT, sku TEXT, weight TEXT,
  qty INTEGER NOT NULL DEFAULT 1,
  price REAL DEFAULT 0,
  PRIMARY KEY (order_id, line_id)
);
CREATE INDEX IF NOT EXISTS idx_ops_items_key ON ops_order_items (stock_key);
CREATE TABLE IF NOT EXISTS ops_stock (
  key TEXT PRIMARY KEY,                     -- v:<variant id> أو t:<اسم|نوع>
  title TEXT, variant TEXT, sku TEXT,
  on_hand INTEGER NOT NULL DEFAULT 0,       -- الموجود فعلًا في المخزن
  low_alert INTEGER,                        -- حد التنبيه للصنف ده (فاضي = الإعداد العام)
  tracked INTEGER NOT NULL DEFAULT 0,       -- الأدمن حط له كمية قبل كده
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ops_stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT, order_id TEXT, user_id INTEGER, note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ops_moves ON ops_stock_moves (key, id);
CREATE TABLE IF NOT EXISTS ops_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT, user_id INTEGER, kind TEXT, from_status TEXT, to_status TEXT, text TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ops_events ON ops_events (order_id, id);
CREATE INDEX IF NOT EXISTS idx_ops_events_user ON ops_events (user_id, created_at);
`);

// ───── الحالات والأدوار ─────
const STATUSES = {
  new: { t: 'جديد', c: 'orange', hint: 'لسه محدش كلم العميل' },
  no_answer: { t: 'مردش', c: 'orange', hint: 'اتصلنا ومردش — هنتصل تاني' },
  postponed: { t: 'مؤجل', c: 'orange', hint: 'العميل طلب نكلمه في ميعاد تاني' },
  confirmed: { t: 'اتأكد', c: 'blue', hint: 'العميل أكد — مستني التجهيز في المخزن' },
  ready: { t: 'متجهز للشحن', c: 'blue', hint: 'اتغلف ومستني يتسلم لبوسطة' },
  shipped: { t: 'مع بوسطة', c: 'purple', hint: 'اتسلم لشركة الشحن' },
  out_for_delivery: { t: 'خرج للتوصيل', c: 'purple', hint: 'المندوب في الطريق للعميل' },
  delivery_failed: { t: 'مشكلة في التوصيل', c: 'red', hint: 'المندوب ملحقش يسلم — محتاج متابعة' },
  delivered: { t: 'اتسلم', c: 'green', hint: 'العميل استلم — الكمية اتخصمت من الستوك' },
  returned: { t: 'مرتجع', c: 'red', hint: 'راجع للمخزن — مستني أمين المخازن يستلمه' },
  return_received: { t: 'المرتجع وصل المخزن', c: 'grey', hint: 'أمين المخازن استلمه ورجع للستوك' },
  cancelled: { t: 'ملغي', c: 'grey', hint: 'اتلغى — مش بيتمسح، بيفضل موجود للسجل' },
};
const OPEN = ['new', 'no_answer', 'postponed', 'confirmed', 'ready', 'shipped', 'out_for_delivery', 'delivery_failed', 'returned'];
const ROLES = {
  admin: { t: 'أدمن', icon: '👑' },
  support: { t: 'خدمة العملاء', icon: '📞' },
  warehouse: { t: 'أمين المخازن', icon: '📦' },
  shipping: { t: 'متابعة الشحن', icon: '🚚' },
};
// كل أكشن: مين يقدر يعمله، ومن أنهي حالات، ويودّي لأنهي حالة
const ACTIONS = {
  confirm: { t: '✅ أكد الأوردر', roles: ['support'], from: ['new', 'no_answer', 'postponed'], to: 'confirmed' },
  no_answer: { t: '📵 مردش', roles: ['support'], from: ['new', 'no_answer', 'postponed'], to: 'no_answer' },
  postpone: { t: '🕒 أجّل', roles: ['support'], from: ['new', 'no_answer', 'postponed', 'confirmed'], to: 'postponed' },
  ready: { t: '📦 اتجهز', roles: ['warehouse'], from: ['confirmed'], to: 'ready' },
  unready: { t: '↩️ رجّعه «اتأكد»', roles: ['warehouse'], from: ['ready'], to: 'confirmed' },
  ship: { t: '🚚 اتسلم لبوسطة', roles: ['warehouse'], from: ['confirmed', 'ready'], to: 'shipped' },
  out_for_delivery: { t: '🛵 خرج للتوصيل', roles: ['shipping'], from: ['shipped', 'delivery_failed'], to: 'out_for_delivery' },
  delivered: { t: '🎉 اتسلم للعميل', roles: ['shipping'], from: ['shipped', 'out_for_delivery', 'delivery_failed'], to: 'delivered' },
  delivery_failed: { t: '⚠️ مشكلة في التوصيل', roles: ['shipping'], from: ['shipped', 'out_for_delivery'], to: 'delivery_failed' },
  returned: { t: '↩️ مرتجع', roles: ['shipping'], from: ['shipped', 'out_for_delivery', 'delivery_failed'], to: 'returned' },
  return_received: { t: '📥 استلمت المرتجع', roles: ['warehouse'], from: ['returned'], to: 'return_received' },
  cancel: { t: '🚫 إلغاء', roles: ['support', 'shipping'], from: ['new', 'no_answer', 'postponed', 'confirmed', 'ready'], to: 'cancelled' },
};
const can = (user, action) => user && (user.role === 'admin' || ACTIONS[action]?.roles.includes(user.role));

// ───── أدوات ─────
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const cairoDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(iso));
// رقم مصري → 01xxxxxxxxx (عشان نقارن الأرقام ونفتح واتساب)
function normPhone(p) {
  let d = String(p || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (d.startsWith('0020')) d = d.slice(4); else if (d.startsWith('20') && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d.startsWith('1')) d = '0' + d;
  return d || null;
}
function stockKey(i) {
  if (i.variant_id) return 'v:' + String(i.variant_id).replace(/\D/g, '');
  return 't:' + `${i.title || ''}|${i.variant || ''}`.trim().toLowerCase();
}
function event(orderId, userId, kind, text, from = null, to = null) {
  db.prepare('INSERT INTO ops_events (order_id, user_id, kind, from_status, to_status, text) VALUES (?,?,?,?,?,?)').run(orderId, userId ?? null, kind, from, to, text || null);
}
function ensureStock(key, i) {
  db.prepare(`INSERT INTO ops_stock (key, title, variant, sku) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET title=COALESCE(excluded.title, title), variant=COALESCE(excluded.variant, variant), sku=COALESCE(NULLIF(excluded.sku,''), sku)`)
    .run(key, i.title || null, i.variant || null, i.sku || null);
}

// ───── الستوك ─────
// المحجوز = مجموع قطع الأوردرات اللي لسه متسلمتش (ومش ملغية)
function reservedOf(key) {
  return db.prepare(`SELECT COALESCE(SUM(i.qty),0) n FROM ops_order_items i JOIN ops_orders o ON o.id=i.order_id WHERE i.stock_key=? AND o.stock_state='reserved'`).get(key).n;
}
function stockRow(s) {
  const reserved = reservedOf(s.key);
  const limit = s.low_alert ?? (Number(settings.get('ops_low_stock')) || 0);
  const available = s.on_hand - reserved;
  return { ...s, reserved, available, limit, low: !!s.tracked && available <= limit };
}
function moveStock(key, delta, reason, orderId, userId, note) {
  if (!delta) return;
  db.prepare("UPDATE ops_stock SET on_hand=on_hand+?, updated_at=datetime('now') WHERE key=?").run(delta, key);
  db.prepare('INSERT INTO ops_stock_moves (key, delta, reason, order_id, user_id, note) VALUES (?,?,?,?,?,?)').run(key, delta, reason, orderId || null, userId ?? null, note || null);
}
// لما الحالة تتغير: الستوك يمشي معاها (اتسلم ← اتخصم، ملغي/المرتجع وصل ← الحجز اتفك، غير كده ← محجوز)
function applyStock(o, toStatus, userId) {
  const wasDeducted = o.stock_state === 'deducted';
  const willDeduct = toStatus === 'delivered';
  const items = db.prepare('SELECT * FROM ops_order_items WHERE order_id=?').all(o.id);
  if (wasDeducted !== willDeduct) {
    for (const i of items) {
      ensureStock(i.stock_key, i);
      if (willDeduct) moveStock(i.stock_key, -i.qty, 'اتسلم للعميل', o.id, userId);
      else moveStock(i.stock_key, i.qty, toStatus === 'return_received' ? 'مرتجع رجع المخزن' : 'رجوع عن «اتسلم»', o.id, userId);
    }
  }
  const state = willDeduct ? 'deducted' : OPEN.includes(toStatus) ? 'reserved' : 'released';
  db.prepare('UPDATE ops_orders SET stock_state=? WHERE id=?').run(state, o.id);
  // تنبيه لو صنف قرب يخلص (بعد الحجز أو الخصم)
  if (state !== 'released' || wasDeducted) for (const i of items) checkLow(i.stock_key);
}
function checkLow(key) {
  const s = db.prepare('SELECT * FROM ops_stock WHERE key=?').get(key);
  if (!s || !s.tracked) return;
  const r = stockRow(s);
  if (!r.low) return;
  const mark = `ops_low_${key}`;
  if (getState(mark) === cairoDate(0)) return;
  setState(mark, cairoDate(0));
  require('../clients/telegram').send(`📦 صنف قرب يخلص من الستوك\n• ${s.title || '؟'}${s.variant ? ' — ' + s.variant : ''}\nالمتاح: ${r.available} (الموجود ${s.on_hand} − محجوز ${r.reserved})\n👈 زوّد الكمية من لوحة الأوبريشن ← الستوك`, { cat: 'ops_stock' }).catch(() => {});
}

// ───── استيراد الأوردرات من Shopify ─────
// بيتنادى بعد أي سحب أوردرات (webhook لحظي + كل دقيقتين + السحب العادي)
// الأوردرات القديمة (قبل تشغيل الأوبريشن بأكتر من يومين) مش بتدخل — عشان اللوحة متتملاش بأوردرات خلصت
if (!getState('ops_started_at')) setState('ops_started_at', new Date().toISOString());
const importFrom = () => new Date(new Date(getState('ops_started_at')).getTime() - 2 * 86400000).toISOString();

function importOrders(list) {
  if (!list?.length) return { added: 0, updated: 0 };
  const from = importFrom();
  const get = db.prepare('SELECT * FROM ops_orders WHERE id=?');
  let added = 0, updated = 0;
  const tx = db.transaction(() => {
    for (const o of list) {
      const d = o.details || {};
      const phone = normPhone(d.phone);
      const cur = get.get(o.order_id);
      const fields = {
        id: o.order_id, name: o.name, created_at: o.created_at, date: cairoDay(o.created_at),
        customer: d.customer || null, phone, email: d.email || null, address: d.address || null, city: d.city || null, province: d.province || o.province || null,
        customer_note: d.note || null, amount: Number(o.amount) || 0, shipping: Number(d.shipping) || 0,
        cod: String(d.financial || '').toUpperCase() === 'PAID' ? 0 : Number(o.amount) || 0, // الدفع عند الاستلام
        financial: d.financial || null, customer_orders: d.customer_orders ?? null, creative_id: o.creative_id || null,
        source: o.utm_source || d.visit_source || null,
      };
      if (!cur) {
        if (new Date(o.created_at).toISOString() < from) continue;
        // أوردر مفتوح تاني لنفس الرقم في آخر ٧ أيام؟
        const dup = phone ? db.prepare(`SELECT name FROM ops_orders WHERE phone=? AND id<>? AND status IN (${OPEN.map(() => '?').join(',')}) AND created_at>=? ORDER BY created_at DESC LIMIT 1`)
          .get(phone, o.order_id, ...OPEN, new Date(Date.now() - 7 * 86400000).toISOString()) : null;
        const cancelled = !!o.cancelled;
        db.prepare(`INSERT INTO ops_orders (id, name, created_at, date, customer, phone, email, address, city, province, customer_note, amount, shipping, cod, financial, customer_orders, creative_id, source, status, stock_state, dup_of, shopify_cancelled, cancel_reason, cancelled_at)
          VALUES (@id, @name, @created_at, @date, @customer, @phone, @email, @address, @city, @province, @customer_note, @amount, @shipping, @cod, @financial, @customer_orders, @creative_id, @source, @status, @stock_state, @dup_of, @shopify_cancelled, @cancel_reason, @cancelled_at)`)
          .run({ ...fields, status: cancelled ? 'cancelled' : 'new', stock_state: cancelled ? 'released' : 'reserved', dup_of: dup?.name || null, shopify_cancelled: cancelled ? 1 : 0,
            cancel_reason: cancelled ? `اتلغى على Shopify${d.cancel_reason ? ' (' + d.cancel_reason + ')' : ''}` : null, cancelled_at: cancelled ? now() : null });
        setItems(o.order_id, d.items || []);
        event(o.order_id, null, 'created', `الأوردر وصل من Shopify${dup ? ` — ⚠️ فيه أوردر مفتوح تاني لنفس الرقم (${dup.name})` : ''}`, null, cancelled ? 'cancelled' : 'new');
        if (!cancelled) for (const i of db.prepare('SELECT stock_key FROM ops_order_items WHERE order_id=?').all(o.order_id)) checkLow(i.stock_key);
        added++;
        continue;
      }
      // أوردر موجود: نحدّث البيانات (والقطع طول ما لسه متسلمش)
      db.prepare(`UPDATE ops_orders SET name=@name, customer=COALESCE(@customer, customer), phone=COALESCE(@phone, phone), email=COALESCE(@email, email),
        address=COALESCE(@address, address), city=COALESCE(@city, city), province=COALESCE(@province, province), customer_note=@customer_note,
        amount=@amount, shipping=@shipping, cod=@cod, financial=@financial, customer_orders=COALESCE(@customer_orders, customer_orders),
        creative_id=COALESCE(@creative_id, creative_id), source=COALESCE(@source, source) WHERE id=@id`).run((({ created_at, date, ...rest }) => rest)(fields));
      if (cur.stock_state === 'reserved' && (d.items || []).length) setItems(o.order_id, d.items);
      // اتلغى على Shopify؟
      if (o.cancelled && !cur.shopify_cancelled) {
        db.prepare('UPDATE ops_orders SET shopify_cancelled=1 WHERE id=?').run(o.order_id);
        if (ACTIONS.cancel.from.includes(cur.status)) {
          setStatus(get.get(o.order_id), 'cancelled', null, { cancel_reason: `اتلغى على Shopify${d.cancel_reason ? ' (' + d.cancel_reason + ')' : ''}` });
        } else {
          event(o.order_id, null, 'shopify', `⚠️ الأوردر اتلغى على Shopify وهو في حالة «${STATUSES[cur.status]?.t || cur.status}» — راجعه`);
        }
      }
      updated++;
    }
  });
  tx();
  if (added) log('info', `الأوبريشن: ${added} أوردر جديد من Shopify`);
  return { added, updated };
}
function setItems(orderId, items) {
  db.prepare('DELETE FROM ops_order_items WHERE order_id=?').run(orderId);
  const ins = db.prepare('INSERT OR REPLACE INTO ops_order_items (order_id, line_id, stock_key, title, variant, sku, weight, qty, price) VALUES (?,?,?,?,?,?,?,?,?)');
  items.forEach((i, n) => {
    const key = stockKey(i);
    ensureStock(key, i);
    ins.run(orderId, String(n), key, i.title || null, i.variant || null, i.sku || null, i.weight || null, Number(i.qty) || 1, Number(i.price) || 0);
  });
}

// ───── تغيير الحالة (من غير صلاحيات — الصلاحيات في doAction) ─────
function setStatus(o, to, userId, extra = {}) {
  const from = o.status;
  const sets = { status: to, updated_at: now(), ...extra };
  if (to === 'confirmed' && !o.confirmed_at) Object.assign(sets, { confirmed_at: now(), confirmed_by: userId ?? null });
  if (to === 'ready') sets.ready_at = now();
  if (to === 'shipped' && !o.shipped_at) sets.shipped_at = now();
  if (to === 'delivered') sets.delivered_at = now();
  if (to === 'returned' && !o.returned_at) sets.returned_at = now();
  if (to === 'cancelled') Object.assign(sets, { cancelled_at: now(), cancelled_by: userId ?? null });
  if (!['no_answer', 'postponed'].includes(to)) sets.next_call_at = null;
  const keys = Object.keys(sets);
  db.prepare(`UPDATE ops_orders SET ${keys.map((k) => k + '=@' + k).join(',')} WHERE id=@_id`).run({ ...sets, _id: o.id });
  applyStock({ ...o, ...sets }, to, userId);
  return from;
}

// ───── الأكشنز من اللوحة ─────
function doAction(user, orderId, action, body = {}) {
  const A = ACTIONS[action];
  if (!A) throw new Error('أكشن مش معروف');
  if (!can(user, action)) throw new Error('الأكشن ده مش من صلاحياتك');
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(orderId);
  if (!o) throw new Error('الأوردر مش موجود');
  if (!A.from.includes(o.status)) throw new Error(`مينفعش «${A.t.replace(/^\S+\s/, '')}» والأوردر حالته «${STATUSES[o.status].t}»`);
  const note = String(body.note || '').trim().slice(0, 1000);
  const extra = {};
  let text = note;
  if (action === 'confirm') {
    if (body.delivery_date) extra.delivery_date = String(body.delivery_date).slice(0, 40);
    if (note) extra.report = note;
    text = [body.delivery_date ? `ميعاد التسليم: ${body.delivery_date}` : '', note].filter(Boolean).join(' — ');
  }
  if (action === 'no_answer') {
    const h = Number(settings.get('ops_recall_hours')) || 2;
    extra.call_attempts = (o.call_attempts || 0) + 1;
    extra.next_call_at = new Date(Date.now() + h * 3600000).toISOString();
    if (note) extra.report = note;
    text = `محاولة رقم ${extra.call_attempts}${note ? ' — ' + note : ''}`;
  }
  if (action === 'postpone') {
    if (!body.when) throw new Error('اختار هنكلمه إمتى');
    const t = new Date(body.when);
    if (isNaN(t)) throw new Error('الميعاد مش مفهوم');
    extra.next_call_at = t.toISOString();
    if (note) extra.report = note;
    text = `نكلمه ${t.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', hour: 'numeric', minute: '2-digit' })}${note ? ' — ' + note : ''}`;
  }
  if (action === 'ship') {
    const tr = String(body.tracking || '').trim();
    if (!tr && !o.tracking) throw new Error('اكتب رقم التتبع بتاع بوسطة، أو دوس «اعمل شحنة على بوسطة»');
    if (tr) extra.tracking = tr.slice(0, 40);
    text = `رقم التتبع: ${tr || o.tracking}${note ? ' — ' + note : ''}`;
  }
  if (action === 'cancel') {
    if (!note) throw new Error('اكتب سبب الإلغاء');
    extra.cancel_reason = note;
  }
  if (action === 'delivery_failed' || action === 'returned') { if (!note) throw new Error('اكتب السبب'); }
  const from = setStatus(o, A.to, user.id, extra);
  event(o.id, user.id, action, text, from, A.to);
  return db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id);
}

// الأدمن يقدر يحط أي حالة (لتصليح غلطة) — والستوك بيتظبط معاها
function forceStatus(user, orderId, to, note) {
  if (user.role !== 'admin') throw new Error('للأدمن بس');
  if (!STATUSES[to]) throw new Error('حالة مش معروفة');
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(orderId);
  if (!o) throw new Error('الأوردر مش موجود');
  if (o.status === to) return o;
  if (to === 'cancelled' && !note) throw new Error('اكتب سبب الإلغاء');
  const from = setStatus(o, to, user.id, to === 'cancelled' ? { cancel_reason: note } : {});
  event(o.id, user.id, 'force', `تغيير يدوي من الأدمن${note ? ' — ' + note : ''}`, from, to);
  return db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id);
}

// ───── بوسطة ─────
async function createShipment(user, orderId) {
  if (!can(user, 'ship')) throw new Error('الأكشن ده مش من صلاحياتك');
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(orderId);
  if (!o) throw new Error('الأوردر مش موجود');
  if (!ACTIONS.ship.from.includes(o.status)) throw new Error(`الأوردر حالته «${STATUSES[o.status].t}» — لازم يكون اتأكد أو اتجهز`);
  if (o.tracking) throw new Error(`الأوردر ليه شحنة بالفعل (${o.tracking})`);
  const items = db.prepare('SELECT title, variant, qty FROM ops_order_items WHERE order_id=?').all(o.id);
  const r = await require('../clients/bosta').createDelivery({ ...o, items });
  db.prepare('UPDATE ops_orders SET tracking=?, bosta_id=?, bosta_state=?, bosta_text=?, bosta_at=? WHERE id=?').run(r.tracking, r.id, r.state?.code ?? null, r.state?.text || null, now(), o.id);
  const fresh = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id);
  const from = setStatus(fresh, 'shipped', user.id);
  event(o.id, user.id, 'ship', `🚚 اتعملت شحنة على بوسطة — رقم التتبع ${r.tracking}`, from, 'shipped');
  return db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id);
}

// تحديث من بوسطة (webhook أو سحب)
function applyBosta({ tracking, state, type, reason, businessReference }) {
  let o = tracking ? db.prepare('SELECT * FROM ops_orders WHERE tracking=?').get(String(tracking)) : null;
  if (!o && businessReference) {
    o = db.prepare('SELECT * FROM ops_orders WHERE name=?').get(String(businessReference));
    if (o && tracking && !o.tracking) db.prepare('UPDATE ops_orders SET tracking=? WHERE id=?').run(String(tracking), o.id);
  }
  if (!o) return null;
  const B = require('../clients/bosta');
  const code = Number(state?.code ?? state);
  if (!code) return o;
  const txt = B.STATES[code] || state?.text || String(code);
  const changedState = o.bosta_state !== code;
  db.prepare('UPDATE ops_orders SET bosta_state=?, bosta_text=?, bosta_reason=?, bosta_at=? WHERE id=?').run(code, txt, reason || null, now(), o.id);
  const to = B.mapState(code, type);
  // منرجعش أوردر خلص (اتسلم/المرتجع وصل/ملغي) لورا بسبب تحديث متأخر من بوسطة
  if (to && to !== o.status && !['return_received', 'cancelled'].includes(o.status) && !(o.status === 'delivered' && to !== 'returned')) {
    const from = setStatus(db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id), to, null);
    event(o.id, null, 'bosta', `بوسطة: ${txt}${reason ? ' — ' + reason : ''}`, from, to);
  } else if (changedState) {
    event(o.id, null, 'bosta', `بوسطة: ${txt}${reason ? ' — ' + reason : ''}`);
  }
  return db.prepare('SELECT * FROM ops_orders WHERE id=?').get(o.id);
}

async function refreshBosta(orderId) {
  const o = db.prepare('SELECT * FROM ops_orders WHERE id=?').get(orderId);
  if (!o?.tracking) throw new Error('الأوردر مفيهوش رقم تتبع');
  const d = await require('../clients/bosta').getDelivery(o.tracking);
  return applyBosta({ tracking: o.tracking, state: d.state, type: d.type, reason: d.reason });
}
// كل نص ساعة: الشحنات المفتوحة
async function pollBosta() {
  if (!require('../clients/bosta').ready()) return 0;
  const rows = db.prepare("SELECT id FROM ops_orders WHERE tracking IS NOT NULL AND status IN ('shipped','out_for_delivery','delivery_failed','returned') ORDER BY bosta_at LIMIT 150").all();
  let n = 0;
  for (const r of rows) {
    try { await refreshBosta(r.id); n++; } catch (e) { log('warn', `بوسطة ${r.id}: ${e.message}`); }
    await new Promise((res) => setTimeout(res, 300));
  }
  return n;
}

// ───── سحب Shopify اللحظي ─────
let polling = null;
async function pollShopify() {
  if (polling) return polling;
  polling = (async () => {
    const { shopifyReady } = require('../jobs/analyze');
    if (!shopifyReady()) return { added: 0 };
    const startedAt = new Date().toISOString();
    // أول مرة: آخر يومين بس
    const since = getState('ops_poll_at') ? new Date(new Date(getState('ops_poll_at')).getTime() - 5 * 60000).toISOString() : new Date(Date.now() - 2 * 86400000).toISOString();
    const orders = await require('../clients/shopify').ordersSince(since, 'updated_at');
    const r = require('../jobs/analyze').saveOrders(orders);
    setState('ops_poll_at', startedAt);
    require('../op/orders').importShopify().catch((e) => require('../db').log('warn', 'فواتير Shopify: ' + e.message));
    require('../jobs/empire').ensureAlso().catch((e) => require('../db').log('warn', 'Stores Empire: ' + e.message)).then(() => require('../jobs/empire').pushNew()).catch((e) => require('../db').log('warn', 'Stores Empire: ' + e.message));
    return r;
  })().finally(() => { polling = null; });
  return polling;
}

module.exports = { STATUSES, OPEN, ROLES, ACTIONS, can, normPhone, stockKey, stockRow, moveStock, ensureStock, event, importOrders, doAction, forceStatus, createShipment, applyBosta, refreshBosta, pollBosta, pollShopify, reservedOf };
