// بنك المنتجات: كتالوج المورد (الفولدر اللي طالع من تصدير تليجرام) بيترفع هنا للفرز، بعيد عن منتجات الإعلانات.
// الفرز: new (لسه) · yes (هنجربه) · later (بعدين) · no (لأ). اللي بيتنقل بيبقى منتج عادي «مقفول» ومربوط هنا بـ product_id.
// سعر الكتالوج = سعر المورد (جملة) ← بيتحط في التكلفة بس، وعمره ما بيتحط كسعر بيع لوحده.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { db, log, DATA_DIR } = require('../db');
const settings = require('../settings');
const bankCats = require('./bankCats');

const DIR = path.join(DATA_DIR, 'media', 'bank');
fs.mkdirSync(DIR, { recursive: true });
const RESERVE = 2 * 1024 ** 3; // مساحة لازم تفضل فاضية على السيرفر (قاعدة البيانات والإعلانات محتاجينها)
const STATUSES = ['new', 'yes', 'later', 'no', 'wrong']; // wrong = المنتج متسجل غلط

db.exec(`CREATE TABLE IF NOT EXISTS bank_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                    -- اسم المورد (من اسم الفولدر)
  ref INTEGER NOT NULL,                    -- رقم السجل في الكتالوج
  name TEXT NOT NULL,
  name_edited INTEGER NOT NULL DEFAULT 0,  -- الاسم اتعدل بإيدك: الرفع الجديد ميغيروش
  no_name INTEGER NOT NULL DEFAULT 0,
  variant TEXT, code TEXT,
  cost REAL,                               -- تكلفة القطعة (أعلى سعر أساسي لو فيه كذا مقاس)
  cost_min REAL,
  prices TEXT,                             -- JSON: كل الأسعار زي ما اتكتبت [{price,qty,basis,line}]
  posts TEXT,                              -- JSON: آخر البوستات [{id,date,text}]
  posts_n INTEGER NOT NULL DEFAULT 1,
  last_seen TEXT, price_date TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  note TEXT,
  product_id INTEGER,                      -- المنتج اللي اتنقل ليه
  moved_at TEXT,
  search TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (source, ref)
);
CREATE TABLE IF NOT EXISTS bank_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_id INTEGER NOT NULL REFERENCES bank_products(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  key TEXT NOT NULL,                       -- رقم الرسالة/اسم الملف
  kind TEXT NOT NULL,                      -- image | video
  ord INTEGER NOT NULL DEFAULT 0,
  file TEXT, thumb TEXT,                   -- أسماء الملفات في media/bank (فاضي = لسه مترفعش)
  UNIQUE (source, key)
);
CREATE INDEX IF NOT EXISTS idx_bank_status ON bank_products (status, last_seen);
CREATE INDEX IF NOT EXISTS idx_bank_media ON bank_media (bank_id, ord);
-- كومنتات على المنتج (مثلًا: ناقص تفاصيل). المفتوح بيعلّم الكارت لحد ما حد يحله
CREATE TABLE IF NOT EXISTS bank_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_id INTEGER NOT NULL REFERENCES bank_products(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  by_name TEXT, by_uid INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  resolved_by TEXT, resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bank_cmt ON bank_comments (bank_id, resolved_at);`);
{ // بيانات بيكمّلها الموظف (من الأوبريشن) أو الأدمن — بتتنقل مع المنتج
  const have = new Set(db.prepare('PRAGMA table_info(bank_products)').all().map((c) => c.name));
  for (const [c, t] of Object.entries({ sell_price: 'REAL', final_price: 'REAL', category: 'TEXT', sizes: 'TEXT', colors: 'TEXT', description: 'TEXT', creative_notes: 'TEXT', edited_by: 'TEXT', edited_at: 'TEXT', done_by: 'TEXT', done_at: 'TEXT' }))
    if (!have.has(c)) db.exec(`ALTER TABLE bank_products ADD COLUMN ${c} ${t}`);
  // gone: ملف مكرر اتشال من الكتالوج الجديد — بيختفي من غير ما يتمسح
  const mc = db.prepare('PRAGMA table_info(bank_media)').all().map((c) => c.name);
  if (!mc.includes('gone')) db.exec('ALTER TABLE bank_media ADD COLUMN gone INTEGER NOT NULL DEFAULT 0');
  // added_by: صورة/فيديو اتضاف من اللوحة (مش من كتالوج المورد) — اسم اللي ضافه
  if (!mc.includes('added_by')) db.exec('ALTER TABLE bank_media ADD COLUMN added_by TEXT');
  // added_uid: رقم يوزر الموظف اللي ضافه (فاضي = الأدمن) — علشان الموظف يمسح اللي ضافه هو بس
  if (!mc.includes('added_uid')) db.exec('ALTER TABLE bank_media ADD COLUMN added_uid INTEGER');
  // cat_auto: اتعمله تصنيف أوتوماتيك قبل كده (مبيتعملش تاني حتى لو التصنيف اتمسح)
  // العلامة القديمة «متسجل غلط» بقت تاب لوحدها
  if (have.has('wrong_at')) db.exec("UPDATE bank_products SET status='wrong', wrong_at=NULL WHERE wrong_at IS NOT NULL");
  if (!have.has('cat_auto')) db.exec('ALTER TABLE bank_products ADD COLUMN cat_auto INTEGER');
}

const montage = require('./montage'); // بعد الجداول: بيضيف أعمدة لـ bank_media (review: فيديو مونتاج مستني الموافقة)
if (!db.prepare('PRAGMA table_info(bank_products)').all().some((c) => c.name === 'prev_ids')) db.exec('ALTER TABLE bank_products ADD COLUMN prev_ids TEXT'); // المنتجات القديمة (في السلة) اللي اتعمل بعدها درافت جديد — علشان أرقامها تفضل باينة
const dups = require('./dups'); // اقتراحات الدمج: merged_into (المدموج مستخبي) و dup_of
const json = (s, d = []) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const str = (s, n) => String(s ?? '').slice(0, n);
const latin = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const toNum = (s) => { const t = latin(s).replace(/٫/g, '.').replace(/[^\d.]/g, ''); return t && Number.isFinite(Number(t)) ? Number(t) : null; };
const normal = (s) => latin(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064b-\u065f\u0640]/g, '');
const searchOf = (r) => normal([r.ref, r.name, r.variant, r.code, r.category, ...json(r.posts).map((p) => p.text)].join(' ')).slice(0, 4000);
const freeBytes = () => { try { const s = fs.statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; } };
// me: مين اللي فاتح — { admin } أو { uid, name }. الأدمن يمسح أي إضافة، والموظف اللي ضافه هو بس
const mayDel = (m, me) => !!m.added_by && (!me || me.admin || (m.added_uid != null ? m.added_uid === me.uid : m.added_by === me.name));
const withOwn = (rows, me) => rows.map(({ added_uid, ...m }) => ({ ...m, own: mayDel({ ...m, added_uid }, me) }));
const get = (id) => { const r = db.prepare('SELECT * FROM bank_products WHERE id=?').get(Number(id)); if (!r) throw new Error('المنتج مش موجود في البنك'); if (r.merged_into) throw new Error('المنتج ده اتدمج في منتج تاني — حدّث الصفحة'); return r; };

// وصف المنتج من بوست المورد — من غير سطور الأسعار والكراتين والأرقام واللينكات والأكواد واسم المورد (العميل ميشوفش سعر الجملة)
function cleanText(text, source) {
  const who = normal(source).trim();
  return String(text || '').split('\n').map((l) => l.trim()).filter((l) => {
    const t = latin(l);
    if (!/[\p{L}\d]/u.test(t)) return false;
    if (/\d\s*(ج(?![\u0621-\u064a])|جني|egp|le\b)/i.test(t)) return false;
    if (/سعر(?!ات)|كرتون[ةه](?![\u0621-\u064a])|الدست|دست[ةه]|جمل[ةه](?![\u0621-\u064a])/.test(t)) return false;
    if (/^كود/.test(t.replace(/^[^\p{L}\d]+/u, '')) || (who.length > 3 && normal(t).includes(who))) return false;
    if (/واتس|https?:|t\.me|wa\.me|@\w|(?:\+?2)?01[0125][\d\s-]{8,}/i.test(t)) return false;
    return true;
  }).join('\n').slice(0, 2000);
}

// دمج سجل في سجل: العلامة الأقوى بتفضل، والخانات الفاضية بتتملى من التاني، والملاحظات المختلفة بتتحفظ الاتنين
// تصنيف أوتوماتيك للمنتجات اللي لسه متصنفتش — مبيلمسش تصنيف حد كتبه
function autoCats() {
  const rows = db.prepare('SELECT * FROM bank_products WHERE cat_auto IS NULL').all();
  if (!rows.length) return 0;
  const set = db.prepare('UPDATE bank_products SET category=?, search=?, cat_auto=1 WHERE id=?'), mark = db.prepare('UPDATE bank_products SET cat_auto=1 WHERE id=?');
  let n = 0;
  db.transaction(() => { for (const r of rows) {
    const c = r.category ? null : bankCats.pick(r);
    if (c) { set.run(c, searchOf({ ...r, category: c }), r.id); n++; } else mark.run(r.id);
  } })();
  if (n) log('info', `بنك المنتجات: تصنيف أوتوماتيك لـ ${n} منتج`);
  return n;
}
const rank = (r) => (r.product_id ? 4 : 0) + (r.status !== 'new' ? 2 : 0) + (r.edited_at ? 1 : 0);
function mergeInto(cur, o) {
  if (o.name_edited && !cur.name_edited) Object.assign(cur, { name: o.name, name_edited: 1 });
  for (const k of ['sell_price', 'final_price', 'category', 'sizes', 'colors', 'description', 'edited_by', 'edited_at', 'done_by', 'done_at']) cur[k] ??= o[k];
  for (const k of ['note', 'creative_notes']) if (o[k] && !String(cur[k] || '').includes(o[k])) cur[k] = [cur[k], o[k]].filter(Boolean).join('\n');
  db.prepare('UPDATE bank_products SET name_edited=?, sell_price=?, final_price=?, category=?, sizes=?, colors=?, description=?, edited_by=?, edited_at=?, done_by=?, done_at=?, note=?, creative_notes=? WHERE id=?')
    .run(cur.name_edited, cur.sell_price, cur.final_price, cur.category, cur.sizes, cur.colors, cur.description, cur.edited_by, cur.edited_at, cur.done_by, cur.done_at, cur.note, cur.creative_notes, cur.id);
  db.prepare('UPDATE bank_media SET bank_id=? WHERE bank_id=?').run(cur.id, o.id);
  db.prepare('UPDATE bank_products SET merged_into=? WHERE merged_into=? AND id<>?').run(cur.id, o.id, cur.id);
  db.prepare('DELETE FROM bank_products WHERE id=?').run(o.id);
}

// بعد آخر دفعة: اللي اتشال من الكتالوج (في نفس مدى رسايله) — الملفات المكررة تختفي، والسجل اللي محدش لمسه يتشال
const finish = db.transaction((source, refs, keys) => {
  const R = new Set(refs.map(Number)), K = new Set(keys.map(String));
  if (!R.size || !K.size) throw new Error('بيانات الكتالوج ناقصة');
  const mids = [...K].map((k) => parseInt(k, 10)), from = mids.reduce((a, b) => Math.min(a, b)), to = mids.reduce((a, b) => Math.max(a, b));
  const hide = db.prepare('UPDATE bank_media SET gone=1 WHERE id=?');
  let hidden = 0, removed = 0;
  for (const m of db.prepare('SELECT id, key FROM bank_media WHERE source=? AND gone=0').all(source)) {
    const mid = parseInt(m.key, 10);
    if (mid >= from && mid <= to && !K.has(m.key)) { hide.run(m.id); hidden++; }
  }
  for (const r of db.prepare("SELECT id, ref FROM bank_products WHERE source=? AND ref BETWEEN ? AND ? AND status='new' AND product_id IS NULL AND edited_at IS NULL AND merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM bank_products k WHERE k.merged_into=bank_products.id)").all(source, from, to)) {
    if (R.has(r.ref)) continue;
    const files = db.prepare('SELECT file, thumb FROM bank_media WHERE bank_id=?').all(r.id);
    db.prepare('DELETE FROM bank_media WHERE bank_id=?').run(r.id);
    db.prepare('DELETE FROM bank_products WHERE id=?').run(r.id);
    for (const f of files) { unlink(f.file); unlink(f.thumb); }
    removed++;
  }
  return { hidden, removed };
});

// دفعة من الكتالوج (اللوحة بتبعتها على دفعات). بترجّع الملفات اللي لسه ناقصة علشان تترفع
const importRows = db.transaction((source, rows) => {
  const out = { added: 0, updated: 0, media: [] };
  const byRef = db.prepare('SELECT * FROM bank_products WHERE source=? AND ref=?');
  const ins = db.prepare(`INSERT INTO bank_products (source, ref, name, no_name, variant, code, cost, cost_min, prices, posts, posts_n, last_seen, price_date, search)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const upd = db.prepare(`UPDATE bank_products SET ref=?, name=?, no_name=?, variant=?, code=?, cost=?, cost_min=?, prices=?, posts=?, posts_n=?, last_seen=?, price_date=?, search=? WHERE id=?`);
  const med = db.prepare(`INSERT INTO bank_media (bank_id, source, key, kind, ord) VALUES (?,?,?,?,?)
    ON CONFLICT(source, key) DO UPDATE SET bank_id=excluded.bank_id, kind=excluded.kind, ord=excluded.ord, gone=(dup_of IS NOT NULL) RETURNING id, file, thumb`);
  for (const r of rows) {
    const ref = Number(r.ref);
    if (!Number.isSafeInteger(ref) || !r.name) continue;
    // نفس المنتج من رفع قديم: رقم سجله القديم بيبقى واحد من بوستات السجل الجديد
    const old = [...new Set([ref, ...(r.ids || []).map(Number)])].map((i) => byRef.get(source, i)).filter(Boolean)
      .sort((a, b) => rank(b) - rank(a) || (b.ref === ref) - (a.ref === ref));
    let cur = old[0];
    if (cur) for (let o of old.slice(1)) if (!o.product_id) { // سجلات اتدمجت في الكتالوج الجديد
      let to = dups.root(cur);
      if (to.id === o.id) { if (cur.product_id) continue; [cur, o] = [o, cur]; to = cur; } // الأساسي ميتمسحش لحساب المدموج فيه
      mergeInto(to.id === cur.id ? cur : to, o);
    }
    const main = (r.prices || []).filter((p) => p.main && Number(p.price) > 0);
    // «سعر الدستة» = سعر الـ 12 قطعة مع بعض
    const unit = main.map((p) => +(p.basis === 'سعر الدستة' ? p.price / 12 : p.price).toFixed(2));
    const v = {
      ref, name: cur?.name_edited ? cur.name : str(r.name, 200), variant: str(r.variant, 200), code: str(r.code, 60),
      cost: unit.length ? Math.max(...unit) : null, cost_min: unit.length ? Math.min(...unit) : null,
      prices: JSON.stringify((r.prices || []).slice(0, 30).map((p) => ({ price: Number(p.price), qty: p.qty ? Number(p.qty) : null, basis: str(p.basis, 80), line: str(p.line, 200) }))),
      posts: JSON.stringify((r.posts || []).slice(0, 6).map((p) => ({ id: Number(p.id), date: str(p.date, 19), text: str(p.text, 2500) }))),
    };
    const noName = cur?.name_edited ? 0 : +/^منتج من البوست/.test(v.name);
    const tail = [v.ref, v.name, noName, v.variant, v.code, v.cost, v.cost_min, v.prices, v.posts, Number(r.posts_n) || 1, str(r.date, 19), str(r.price_date, 19) || null, searchOf({ ...v, category: cur?.category })];
    let id;
    if (cur) {
      upd.run(...tail, cur.id); id = cur.id; out.updated++;
    } else { id = Number(ins.run(source, ...tail).lastInsertRowid); out.added++; }
    const home = cur?.merged_into ? dups.root(cur).id : id; // المدموج: صوره عند الأساسي
    (r.media || []).slice(0, 100).forEach((m, i) => {
      const x = med.get(home, source, str(m.key, 200), m.kind === 'image' ? 'image' : 'video', i);
      out.media.push({ id: x.id, key: m.key, file: !!x.file, thumb: !!x.thumb });
    });
  }
  dups.afterImport();
  return out;
});

// ───── رفع الملفات: اسم الخانة f<رقم> (الملف الأصلي) أو t<رقم> (المعاينة الصغيرة) ─────
const FIELD = /^([ft])(\d+)$/;
// النوع من الامتداد: المتصفح أحيانًا مبيبعتش نوع ملفات MOV
const EXT = { '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.webp': 'image', '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video' };
const extOf = (f) => path.extname(f.originalname || '').toLowerCase();
const upload = multer({
  storage: multer.diskStorage({
    destination: DIR,
    filename: (req, file, cb) => cb(null, `${file.fieldname}_${crypto.randomBytes(5).toString('hex')}${extOf(file)}`),
  }),
  limits: { fileSize: 95 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, FIELD.test(file.fieldname) && !!EXT[extOf(file)]),
});
const unlink = (f) => { if (f) fs.rmSync(path.join(DIR, path.basename(f)), { force: true }); };
function saveFiles(files) {
  let saved = 0;
  for (const f of files) {
    const [, t, id] = f.fieldname.match(FIELD);
    const m = db.prepare('SELECT * FROM bank_media WHERE id=?').get(Number(id));
    const isVid = EXT[extOf(f)] === 'video';
    if (!m || (t === 't' ? isVid : isVid !== (m.kind === 'video'))) { unlink(f.filename); continue; }
    const col = t === 'f' ? 'file' : 'thumb';
    db.prepare(`UPDATE bank_media SET ${col}=? WHERE id=?`).run(f.filename, m.id);
    unlink(m[col]);
    saved++;
  }
  return { saved };
}

// ───── القايمة والفلاتر ─────
// in_bank: لسه في البنك (متنقلش، أو المنتج اللي اتنقل ليه اتمسح نهائي)
const FROM = 'FROM bank_products b LEFT JOIN products p ON p.id=b.product_id';
const IMG = "EXISTS (SELECT 1 FROM bank_media m WHERE m.bank_id=b.id AND m.gone=0 AND m.kind='image')";
// vids: اللي الفريق رفعله فيديوهات الأول (آخر فيديو اترفع فوق)
const VID = "(SELECT MAX(m.id) FROM bank_media m WHERE m.bank_id=b.id AND m.gone=0 AND m.review=0 AND m.kind='video' AND m.added_by IS NOT NULL)";
// عدد الفيديوهات اللي الفريق رفعها (فيديوهات المورد مش محسوبة)
const VIDN = "(SELECT COUNT(*) FROM bank_media m WHERE m.bank_id=b.id AND m.gone=0 AND m.review=0 AND m.kind='video' AND m.added_by IS NOT NULL)";
const OPEN = 'EXISTS (SELECT 1 FROM bank_comments c WHERE c.bank_id=b.id AND c.resolved_at IS NULL)';
const SORTS = { vids: `${VID} IS NULL, ${VID} DESC, b.last_seen DESC, b.id DESC`, cmt: `NOT ${OPEN}, b.last_seen DESC, b.id DESC`, recent: 'b.last_seen DESC, b.id DESC', cheap: 'b.cost IS NULL, b.cost, b.id', dear: 'b.cost IS NULL, b.cost DESC, b.id', repeat: 'b.posts_n DESC, b.last_seen DESC, b.id' };

function where(q, withTab = true) {
  const w = ['b.merged_into IS NULL'], a = [];
  if (withTab) {
    if (q.tab === 'moved') w.push('p.id IS NOT NULL');
    else if (STATUSES.includes(q.tab)) { w.push('p.id IS NULL AND b.status=?'); a.push(q.tab); }
  }
  for (const t of normal(str(q.q, 100)).split(/\s+/).filter(Boolean)) { const like = '%' + t.replace(/[\\%_]/g, '\\$&') + '%'; w.push("(b.search LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM bank_products k WHERE k.merged_into=b.id AND k.search LIKE ? ESCAPE '\\'))"); a.push(like, like); }
  const min = toNum(q.min), max = toNum(q.max);
  if (min != null) { w.push('b.cost>=?'); a.push(min); }
  if (max != null) { w.push('b.cost<=?'); a.push(max); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.since || '')) { w.push('b.last_seen>=?'); a.push(q.since); }
  const gap = { ready: `b.no_name=0 AND b.cost IS NOT NULL AND ${IMG}`, noname: 'b.no_name=1', noprice: 'b.cost IS NULL', noimg: `NOT ${IMG}`, todo: 'b.done_at IS NULL', done: 'b.done_at IS NOT NULL', cmt: OPEN, montage: 'EXISTS (SELECT 1 FROM bank_media m WHERE m.bank_id=b.id AND m.review=1)' }[q.gap];
  if (q.cat) { w.push('b.category=?'); a.push(str(q.cat, 60)); }
  if (gap) w.push(gap);
  // عدد فيديوهات الفريق: 0 / 1 / 2 / 3 / 4 أو أكتر
  if (/^[0-4]$/.test(q.vn || '')) w.push(`${VIDN}${q.vn === '4' ? '>=' : '='}${q.vn}`);
  return { sql: w.length ? ' WHERE ' + w.join(' AND ') : '', a };
}

// نتيجة المنتج اللي اتنقل: من أول ما اتنقل. المكسب = سعر البيع − التكلفة (قبل الشحن والمرتجع)
// أرقام المرات القديمة (اللي لسه في السلة)
function before(ids) {
  const l = json(ids).map((x) => result(x)).filter(Boolean);
  return l.length ? { spend: l.reduce((n, x) => n + x.spend, 0), orders: l.reduce((n, x) => n + x.orders, 0) } : null;
}
function result(pid) {
  const p = db.prepare('SELECT id, name, price, unit_cost, mode, ad_goal, deleted_at FROM products WHERE id=?').get(pid);
  if (!p) return null;
  const s = db.prepare(`SELECT COALESCE(SUM(i.spend),0) spend, COALESCE(SUM(i.messages),0) messages,
    COALESCE(SUM(CASE WHEN c.ad_goal='website' THEN i.spend ELSE 0 END),0) web FROM insights i JOIN creatives c ON c.id=i.creative_id WHERE c.product_id=?`).get(pid);
  const orders = db.prepare('SELECT COUNT(*) n FROM shopify_orders o JOIN creatives c ON c.id=o.creative_id WHERE c.product_id=? AND o.cancelled=0').get(pid).n;
  const live = db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='live'").get(pid).n;
  const price = toNum(p.price);
  const margin = price != null && p.unit_cost != null ? +(price - p.unit_cost).toFixed(2) : null;
  const cpo = orders ? Math.round(s.web / orders) : null;
  const verdict = s.spend <= 0 && !orders ? 'untested' : orders ? (margin == null ? 'orders' : cpo < margin ? 'good' : 'costly') : s.web > 0 ? 'none' : 'messages';
  return { id: p.id, name: p.name, price, cost: p.unit_cost, mode: p.mode, trashed: !!p.deleted_at, live, spend: Math.round(s.spend), messages: s.messages, orders, cpo, margin, verdict };
}

const PAGE = 48;
// الأقسام الثابتة الأول، وبعدها أي قسم حد كتبه بإيده
const catList = () => [...new Set([...bankCats.LIST, ...db.prepare('SELECT DISTINCT category c FROM bank_products WHERE category IS NOT NULL ORDER BY 1 LIMIT 300').all().map((x) => x.c)])];
// staff = الموظف من الأوبريشن: من غير أرقام الإعلانات والمكسب
// nocost: موظف مش مسموحله يشوف أسعار المورد والتكلفة — بتتشال من الرد نفسه (مش من الشاشة بس)
function hideCost(q) { const { min, max, ...rest } = q; return { ...rest, sort: ['cheap', 'dear'].includes(q.sort) ? 'recent' : q.sort }; }
function list(q, staff, nocost, me) {
  if (nocost) q = hideCost(q);
  const tab = [...STATUSES, 'moved', 'all'].includes(q.tab) ? q.tab : 'new';
  const f = where({ ...q, tab });
  const order = SORTS[q.sort] || SORTS.recent;
  const offset = Math.max(0, Math.floor(Number(q.offset)) || 0);
  const rows = db.prepare(`SELECT b.id, b.ref, b.name, b.no_name, b.variant, b.code, b.cost, b.cost_min, b.prices, b.last_seen, b.posts_n, b.status, b.note, b.name_edited, b.category, b.sell_price, b.final_price, b.done_by, b.done_at, b.prev_ids, p.id pid ${FROM}${f.sql} ORDER BY ${order} LIMIT ${PAGE} OFFSET ?`).all(...f.a, offset);
  const media = db.prepare('SELECT id, kind, file, thumb, added_by, added_uid, review, job_id IS NOT NULL ai FROM bank_media WHERE bank_id=? AND gone=0 ORDER BY ord');
  const cmts = db.prepare('SELECT id, text, by_name, created_at FROM bank_comments WHERE bank_id=? AND resolved_at IS NULL ORDER BY id DESC');
  // أعداد التابات بنفس الفلاتر
  const g = where(q, false);
  const tabs = { new: 0, yes: 0, later: 0, no: 0, wrong: 0, moved: 0 };
  for (const r of db.prepare(`SELECT CASE WHEN p.id IS NOT NULL THEN 'moved' ELSE b.status END t, COUNT(*) n ${FROM}${g.sql} GROUP BY 1`).all(...g.a)) tabs[r.t] = r.n;
  return {
    offset, page: PAGE, tabs, total: tab === 'all' ? Object.values(tabs).reduce((x, y) => x + y, 0) : tabs[tab],
    ...db.prepare('SELECT COUNT(*) bank, COUNT(done_at) done FROM bank_products WHERE merged_into IS NULL').get(),
    dups: staff ? null : dups.count(),
    cats: catList(),
    catN: (() => { const h = where({ ...q, tab, cat: '' }); return Object.fromEntries(db.prepare(`SELECT b.category c, COUNT(*) n ${FROM}${h.sql}${h.sql ? ' AND' : ' WHERE'} b.category IS NOT NULL GROUP BY 1`).all(...h.a).map((x) => [x.c, x.n])); })(),
    nocost: !!nocost,
    rows: rows.map(({ prices, pid, ...r }) => {
      const m = withOwn(media.all(r.id), me), images = m.filter((x) => x.kind === 'image').length;
      return { ...r, prev_ids: undefined, comments: cmts.all(r.id), carton: json(prices).find((x) => x.qty)?.qty || null, media: m, images, videos: m.length - images, moved: !!pid, result: pid && !staff ? { ...result(pid), before: before(r.prev_ids) } : null, montage: staff ? null : montage.cardState(r.id), ...(nocost ? { cost: null, cost_min: null, carton: null } : {}) };
    }),
  };
}

function detail(id, staff, nocost, me) {
  const r = get(id);
  const posts = json(r.posts);
  const { search, ...rest } = r;
  const moved = !!(r.product_id && db.prepare('SELECT 1 FROM products WHERE id=?').get(r.product_id));
  return {
    ...rest, prices: json(r.prices), posts, description: r.description ?? (posts.map((p) => cleanText(p.text, r.source)).sort((a, b) => b.length - a.length)[0] || ''), // أوفى بوست لحد ما حد يكتب وصف
    comments: db.prepare('SELECT * FROM bank_comments WHERE bank_id=? ORDER BY resolved_at IS NULL DESC, id DESC LIMIT 50').all(r.id),
    media: withOwn(db.prepare('SELECT id, key, kind, file, thumb, added_by, added_uid, review, job_id IS NOT NULL ai FROM bank_media WHERE bank_id=? AND gone=0 ORDER BY ord').all(r.id), me),
    moved, result: moved && !staff ? { ...result(r.product_id), before: before(r.prev_ids) } : null, montage: staff ? null : montage.cardState(r.id),
    ...(nocost ? { nocost: true, cost: null, cost_min: null, prices: [], posts: posts.map((p) => ({ ...p, text: cleanText(p.text, r.source) })) } : {}),
  };
}

const setStatus = db.transaction((ids, status) => {
  if (!STATUSES.includes(status)) throw new Error('حالة غير معروفة');
  if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw new Error('اختار منتج واحد على الأقل');
  const u = db.prepare('UPDATE bank_products SET status=? WHERE id=? AND merged_into IS NULL');
  let n = 0;
  for (const id of ids) n += u.run(status, Number(id)).changes;
  montage.onStatus(ids, status);
  return { changed: n };
});

const composed = (r) => [r.name, r.name_edited ? '' : r.variant].filter(Boolean).join(' — ');
// admin: السعر النهائي بيحطه الأدمن بس، والموظف بيشوفه
function edit(id, b, who, admin) {
  const r = get(id), f = {};
  if (r.product_id && db.prepare('SELECT 1 FROM products WHERE id=?').get(r.product_id)) throw new Error('المنتج ده اتنقل خلاص — بيتعدل من كارت المنتج في الرئيسية');
  if ('name' in b) {
    const name = str(b.name, 200).trim();
    if (!name) throw new Error('اكتب اسم المنتج');
    if (name !== composed(r)) Object.assign(f, { name, name_edited: 1, no_name: 0 });
  }
  if ('sell_price' in b) {
    f.sell_price = b.sell_price === '' || b.sell_price == null ? null : toNum(b.sell_price);
    if (b.sell_price && !f.sell_price) throw new Error('سعر البيع: رقم');
  }
  if (admin && 'final_price' in b) {
    f.final_price = b.final_price === '' || b.final_price == null ? null : toNum(b.final_price);
    if (b.final_price && !f.final_price) throw new Error('السعر النهائي: رقم');
  }
  for (const [k, n] of Object.entries({ category: 60, sizes: 300, colors: 300, description: 4000, creative_notes: 2000, note: 500 })) if (k in b) f[k] = str(b[k], n).trim() || (k === 'description' ? '' : null);
  if (b.done && (f.no_name ?? r.no_name)) throw new Error('اكتب اسم المنتج الأول');
  if ('done' in b) Object.assign(f, b.done ? { done_by: who, done_at: new Date().toISOString() } : { done_by: null, done_at: null });
  Object.assign(f, { edited_by: who, edited_at: new Date().toISOString(), search: searchOf({ ...r, ...f }) });
  const keys = Object.keys(f);
  db.prepare(`UPDATE bank_products SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`).run(...keys.map((k) => f[k]), r.id);
  return { ok: true, message: b.done ? '✔️ اتحفظ وخلصت بياناته' : 'اتحفظ ✅' };
}

// ───── النقل لمنتجات الإعلانات (مقفول دايمًا — مفيش إعلان بيشتغل لوحده) ─────
// درافت: كل بيانات المنتج وصوره وفيديوهاته تتنقل بضغطة، والناقص (السعر / السيستم / الفرع) يتكمل من «تعديل» في الرئيسية
// اللي سيرفر المونتاج بيشوفه: من غير تكلفة ولا بوستات المورد. السعر النهائي بس (المقترح مش مؤكد)
function forMontage(id) {
  const d = detail(id, true, true);
  return { name: composed(get(id)), price: d.final_price || null, category: d.category || '', sizes: d.sizes || '', colors: d.colors || '', description: d.description || '', usage: d.creative_notes || '' };
}
// b (من نافذة الدرافت): media = فيديوهات الإعلان + صوره · ad_images: own | gemini | none · shop_media = صور صفحة Shopify
// لو المنتج اتنقل قبل كده وهو في السلة: درافت جديد بصفحة Shopify جديدة، وبياناته (السعر والسيستم والاستهداف…) بتتاخد من القديم
const CARRY = ['price', 'old_price', 'description', 'offer', 'sizes', 'colors', 'creative_notes', 'order_system', 'hotan_branch', 'se_branch', 'ad_goal', 'ask_weight', 'qty_offers', 'geo_regions', 'meta_acc', 'age_min', 'age_max', 'genders', 'interest_keywords', 'creatives_per_day', 'budget_per_creative', 'unit_cost'];
function sendDraft(id, createProduct, b = {}) {
  const r = get(id), d = detail(id), def = json(settings.get('product_defaults'), {});
  const old = r.product_id ? db.prepare('SELECT * FROM products WHERE id=? AND deleted_at IS NOT NULL').get(r.product_id) : null;
  const ok = new Map(d.media.filter((m) => m.file && !m.review).map((m) => [m.id, m])), ids = (l) => [...new Set((Array.isArray(l) ? l : []).map(Number))].filter((x) => ok.has(x));
  const pick = {};
  if (Array.isArray(b.media)) {
    if (!['own', 'gemini', 'none'].includes(b.ad_images)) throw new Error('اختار صور الإعلان');
    pick.media = ids(b.media).filter((x) => ok.get(x).kind === 'video' || b.ad_images !== 'none');
    const vids = pick.media.some((x) => ok.get(x).kind === 'video'), imgs = pick.media.some((x) => ok.get(x).kind === 'image');
    if (!vids && b.ad_images === 'none') throw new Error('اختار فيديو للإعلان، أو اختار صور');
    if (b.ad_images !== 'none' && !imgs) throw new Error('اختار صورة للمنتج');
    pick.shop_media = ids(b.shop_media).filter((x) => ok.get(x).kind === 'image').slice(0, 15);
    pick.set = { media_source: b.ad_images === 'gemini' ? 'generate' : 'own', video_mode: vids ? 'own' : 'none' };
  }
  if (old) {
    const carry = Object.fromEntries(CARRY.filter((k) => old[k] != null && old[k] !== '').map((k) => [k, old[k]]));
    if (carry.qty_offers) carry.qty_offers = require('../offers').toText(json(carry.qty_offers)); // بيتراجع تاني زي ما بيتكتب في الخانة
    return move(id, { media: d.media.map((m) => m.id), ...carry, order_system: old.order_system || '', se_branch: old.se_branch || '', name: old.name, price: r.final_price ?? old.price, ...pick, draft: true, set: { ...carry, price: undefined, ...(pick.set || {}) } }, createProduct);
  }
  if (r.no_name) throw new Error('المنتج ده من غير اسم — افتحه واكتب اسمه الأول');
  const price = r.final_price ?? r.sell_price ?? '';
  return move(id, {
    draft: true, name: composed(r), price, unit_cost: r.cost, description: d.description, sizes: r.sizes || '', colors: r.colors || '', creative_notes: r.creative_notes || '',
    order_system: def.order_system || '', hotan_branch: def.hotan_branch || '', se_branch: def.se_branch || '', ad_goal: def.ad_goal || 'website', media: d.media.map((m) => m.id), ...pick,
  }, createProduct);
}
function move(id, b, createProduct) {
  const r = get(id);
  const linked = r.product_id && db.prepare('SELECT deleted_at FROM products WHERE id=?').get(r.product_id);
  if (linked && !(b.draft && linked.deleted_at)) throw new Error(linked.deleted_at ? 'المنتج ده اتنقل قبل كده وهو في السلة — رجّعه من الرئيسية' : 'المنتج ده اتنقل قبل كده');
  const price = toNum(b.price), cost = b.unit_cost === '' || b.unit_cost == null ? null : toNum(b.unit_cost);
  if (!String(b.name || '').trim()) throw new Error('اكتب اسم المنتج');
  if (!price && !b.draft) throw new Error('اكتب سعر البيع');
  if (!b.draft && !['empire', 'hotan'].includes(b.order_system)) throw new Error('اختار السيستم اللي أوردراته هتتسجل فيه');
  const hotan = b.order_system === 'hotan'; // فروعه: products / furniture / clothes (createProduct بيراجعها)
  if (!b.draft && !hotan && (b.se_branch === undefined || b.se_branch === null || b.se_branch === '')) throw new Error('اختار فرع Stores Empire');
  const want = new Set((b.media || []).map(Number));
  const media = db.prepare('SELECT * FROM bank_media WHERE bank_id=? AND gone=0 AND review=0 AND file IS NOT NULL ORDER BY ord').all(r.id).filter((m) => want.has(m.id));
  const made = [];
  try {
    return db.transaction(() => {
      const set = Object.fromEntries(Object.entries(b.set || {}).filter(([, v]) => v !== undefined));
      const p = createProduct({
        ...set,
        name: String(b.name).trim(), price: price ? String(price) : '', old_price: toNum(b.old_price) ? String(toNum(b.old_price)) : '', unit_cost: cost,
        description: str(b.description, 4000).trim(), ...(hotan ? { order_system: 'hotan', hotan_branch: b.hotan_branch } : { order_system: b.order_system, se_branch: String(b.se_branch) }), ad_goal: b.ad_goal,
        sizes: str(b.sizes, 300).trim(), colors: str(b.colors, 300).trim(), creative_notes: str(b.creative_notes, 2000).trim(),
        // مقاسات الأدوات مش مقاسات هدوم: من غير كده السيستم هيعتبره ملابس (حساب الملابس + سؤال الوزن)
        ...(str(b.sizes, 300).trim() ? { meta_acc: '2', ask_weight: '0' } : {}),
        // فيديوهات المورد اتنقلت ← المنتج يستخدمها بدل الـ slideshow
        ...(media.some((m) => m.kind === 'video') ? { video_mode: 'own' } : {}),
        ...(b.set?.media_source ? { media_source: b.set.media_source, video_mode: b.set.video_mode } : {}),
        ...(b.set?.ask_weight != null ? { ask_weight: b.set.ask_weight } : {}), ...(b.set?.meta_acc ? { meta_acc: b.set.meta_acc } : {}),
      }, !!b.draft);
      media.forEach((m, i) => {
        const name = `${m.kind === 'video' ? 'v' : 'p'}${p.id}_bank${m.id}_${Date.now()}_${i}${path.extname(m.file)}`;
        const to = path.join(DATA_DIR, 'media', 'products', name), from = path.join(DIR, m.file);
        made.push(to);
        try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); } // نفس الملف على الهارد من غير مساحة زيادة
        db.prepare(`INSERT INTO ${m.kind === 'video' ? 'product_videos' : 'product_images'} (product_id, file) VALUES (?, ?)`).run(p.id, name);
      });
      for (const [i, mid] of (b.shop_media || []).entries()) {
        const m = db.prepare('SELECT * FROM bank_media WHERE id=? AND bank_id=?').get(mid, r.id), name = `p${p.id}_shop${m.id}_${Date.now()}_${i}${path.extname(m.file)}`, to = path.join(DATA_DIR, 'media', 'products', name);
        made.push(to);
        try { fs.linkSync(path.join(DIR, m.file), to); } catch { fs.copyFileSync(path.join(DIR, m.file), to); }
        db.prepare('INSERT INTO shop_images (product_id, file) VALUES (?, ?)').run(p.id, name);
      }
      const prev = linked ? JSON.stringify([...json(r.prev_ids), r.product_id]) : r.prev_ids;
      db.prepare("UPDATE bank_products SET product_id=?, prev_ids=?, status='yes', moved_at=datetime('now') WHERE id=?").run(p.id, prev, r.id);
      log('info', `بنك المنتجات: «${b.name}» اتنقل لمنتج #${p.id} (${media.length} صورة/فيديو)`);
      return { ok: true, id: p.id, message: b.draft ? `📝 «${String(b.name).trim()}» نزل درافت في الرئيسية بـ ${media.length} صورة/فيديو` : `✅ «${String(b.name).trim()}» اتنقل للرئيسية — مقفول لحد ما تشغله بنفسك` };
    })();
  } catch (e) {
    for (const f of made) fs.rmSync(f, { force: true });
    throw e;
  }
}

const body = (req) => req.body || {};
// صور وفيديوهات زيادة للمنتج (الموظف جايبها من النت مثلًا)
const extra = multer({
  storage: multer.diskStorage({ destination: DIR, filename: (req, file, cb) => cb(null, `u_${crypto.randomBytes(6).toString('hex')}${extOf(file)}`) }),
  limits: { fileSize: 200 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, file.fieldname === 'file' && !!EXT[extOf(file)]),
});
// غلاف الفيديو اللي اترفع من اللوحة: المتصفح بياخد لقطة مرة واحدة وبتتحفظ هنا، علشان القايمة متفتحش الفيديوهات نفسها
const poster = multer({
  storage: multer.diskStorage({ destination: DIR, filename: (req, file, cb) => cb(null, `t_${crypto.randomBytes(6).toString('hex')}.jpg`) }),
  limits: { fileSize: 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, file.fieldname === 'thumb' && file.mimetype === 'image/jpeg'),
});
const receivePoster = (req, res, next) => poster.single('thumb')(req, res, (e) => (e ? res.status(400).json({ error: 'الغلاف مترفعش: ' + e.message }) : next()));
function savePoster(mid, file) {
  if (!file) throw new Error('الغلاف مترفعش');
  const n = db.prepare("UPDATE bank_media SET thumb=? WHERE id=? AND kind='video' AND thumb IS NULL").run(file.filename, Number(mid)).changes;
  if (!n) unlink(file.filename); // اتعمله غلاف قبل كده أو اتمسح
  return { thumb: db.prepare('SELECT thumb FROM bank_media WHERE id=?').get(Number(mid))?.thumb || null };
}
const notMoved = (r) => { if (r.product_id && db.prepare('SELECT 1 FROM products WHERE id=? AND deleted_at IS NULL').get(r.product_id)) throw new Error('المنتج ده اتنقل خلاص — ضيف الصور من كارت المنتج في الرئيسية'); };
function receive(req, res, next) {
  if (freeBytes() - Number(req.get('content-length') || 0) < RESERVE) return res.status(507).json({ error: 'المساحة على السيرفر قربت تخلص' });
  extra.array('file', 20)(req, res, (e) => (e ? res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'الملف أكبر من 200 ميجا' : 'الملف مترفعش: ' + e.message }) : next()));
}
function addMedia(id, files, who, uid = null) {
  const r = get(id);
  try { notMoved(r); } catch (e) { for (const f of files) unlink(f.filename); throw e; }
  if (!files.length) throw new Error('اختار صور أو فيديوهات (jpg, png, webp, mp4, mov)');
  let ord = db.prepare('SELECT COALESCE(MAX(ord), 0) n FROM bank_media WHERE bank_id=?').get(r.id).n;
  const ins = db.prepare('INSERT INTO bank_media (bank_id, source, key, kind, ord, file, added_by, added_uid) VALUES (?,?,?,?,?,?,?,?)');
  for (const f of files) ins.run(r.id, r.source, 'u:' + f.filename, EXT[extOf(f)], ++ord, f.filename, who, uid);
  db.prepare('UPDATE bank_products SET edited_by=?, edited_at=? WHERE id=?').run(who, new Date().toISOString(), r.id);
  return { ok: true, message: `اتضاف ${files.length} ✅` };
}
function delMedia(mid, me) {
  const m = db.prepare('SELECT * FROM bank_media WHERE id=?').get(Number(mid));
  if (!m || !m.added_by) throw new Error('ينفع تمسح الصور والفيديوهات اللي اتضافت بس — صور المورد بتفضل');
  if (!mayDel(m, me)) throw new Error(`ده ضافه «${m.added_by}» — تقدر تمسح اللي إنت ضفته بس`);
  notMoved(get(m.bank_id));
  db.prepare('DELETE FROM bank_media WHERE id=?').run(m.id);
  unlink(m.file); unlink(m.thumb);
  return { ok: true, message: 'اتمسح' };
}
// ───── الكومنتات: أي حد بيكتب، وأي حد (الأدمن أو موظف تاني أو نفس الموظف) بيحل ─────
function addComment(id, text, who, uid = null) {
  const r = get(id), t = str(text, 1000).trim();
  if (!t) throw new Error('اكتب الكومنت');
  db.prepare('INSERT INTO bank_comments (bank_id, text, by_name, by_uid) VALUES (?,?,?,?)').run(r.id, t, who, uid);
  return { ok: true, message: '💬 الكومنت اتضاف' };
}
function resolveComment(cid, who) {
  const c = db.prepare('SELECT * FROM bank_comments WHERE id=?').get(Number(cid));
  if (!c) throw new Error('الكومنت مش موجود');
  if (c.resolved_at) return { ok: true, message: 'الكومنت ده اتحل قبل كده' };
  db.prepare('UPDATE bank_comments SET resolved_by=?, resolved_at=? WHERE id=?').run(who, new Date().toISOString(), c.id);
  return { ok: true, message: '✅ الكومنت اتحل' };
}
function mount(app, { wrap, createProduct }) {
  dups.mount(app, { wrap }); // قبل /api/bank/:id
  app.post('/api/bank/:id/comments', wrap((req) => addComment(req.params.id, body(req).text, 'الأدمن')));
  app.post('/api/bank/comments/:cid/resolve', wrap((req) => resolveComment(req.params.cid, 'الأدمن')));
  app.get('/api/bank', wrap((req) => list(req.query)));
  app.get('/api/bank/space', wrap(() => ({ free: Math.max(0, freeBytes() - RESERVE) })));
  app.post('/api/bank/import', wrap((req) => {
    const source = str(body(req).source, 80).trim();
    if (!source || !Array.isArray(req.body.rows)) throw new Error('بيانات الكتالوج ناقصة');
    const out = importRows(source, req.body.rows.slice(0, 200));
    autoCats();
    return out;
  }));
  app.post('/api/bank/finish', wrap((req) => {
    const { source, refs, keys } = body(req);
    if (!source || !Array.isArray(refs) || !Array.isArray(keys)) throw new Error('بيانات الكتالوج ناقصة');
    return finish(str(source, 80).trim(), refs, keys);
  }));
  app.post('/api/bank/files', (req, res, next) => {
    if (freeBytes() - Number(req.get('content-length') || 0) < RESERVE) return res.status(507).json({ error: 'المساحة على السيرفر قربت تخلص — الرفع وقف' });
    upload.any()(req, res, (e) => (e ? res.status(400).json({ error: 'الملف مترفعش: ' + e.message }) : next()));
  }, wrap((req) => saveFiles(req.files || [])));
  app.post('/api/bank/status', wrap((req) => setStatus(body(req).ids, body(req).status)));
  app.get('/api/bank/:id', wrap((req) => detail(req.params.id)));
  app.put('/api/bank/:id', wrap((req) => edit(req.params.id, body(req), 'الأدمن', true)));
  app.post('/api/bank/:id/media', receive, wrap((req) => addMedia(req.params.id, req.files || [], 'الأدمن')));
  app.post('/api/bank/media/:mid/thumb', receivePoster, wrap((req) => savePoster(req.params.mid, req.file)));
  app.delete('/api/bank/media/:mid', wrap((req) => delMedia(req.params.mid)));
  app.post('/api/bank/:id/draft', wrap((req) => sendDraft(req.params.id, createProduct, body(req))));
  app.post('/api/bank/:id/move', wrap((req) => move(req.params.id, body(req), createProduct)));
}
// للموظف (الأوبريشن): يشوف ويكمّل البيانات ويفرز بس — من غير رفع ولا نقل ولا أرقام إعلانات
function mountStaff(router, { wrap, need }) {
  { // صلاحية «يشوف أسعار المورد والتكلفة» لكل موظف
    const cols = db.prepare('PRAGMA table_info(op_users)').all();
    if (cols.length && !cols.some((c) => c.name === 'bank_cost')) db.exec('ALTER TABLE op_users ADD COLUMN bank_cost INTEGER NOT NULL DEFAULT 0');
  }
  const staff = (fn) => wrap((req) => { need(req, 'bank'); return fn(req); });
  const nocost = (req) => !(req.user.is_admin || req.user.bank_cost);
  const me = (req) => (req.user.is_admin ? { admin: true } : { uid: req.user.id, name: req.user.name });
  router.get('/api/bank', staff((req) => list(req.query, true, nocost(req), me(req))));
  router.post('/api/bank/status', staff((req) => setStatus(body(req).ids, body(req).status)));
  router.get('/api/bank/:id', staff((req) => detail(req.params.id, true, nocost(req), me(req))));
  router.put('/api/bank/:id', staff((req) => edit(req.params.id, body(req), req.user.name, !!req.user.is_admin)));
  router.post('/api/bank/:id/media', (req, res, next) => { try { need(req, 'bank'); } catch (e) { return res.status(403).json({ error: e.message }); } receive(req, res, next); },
    staff((req) => addMedia(req.params.id, req.files || [], req.user.name, req.user.is_admin ? null : req.user.id)));
  router.post('/api/bank/media/:mid/thumb', (req, res, next) => { try { need(req, 'bank'); } catch (e) { return res.status(403).json({ error: e.message }); } receivePoster(req, res, next); },
    staff((req) => savePoster(req.params.mid, req.file)));
  router.delete('/api/bank/media/:mid', staff((req) => delMedia(req.params.mid, me(req))));
  router.post('/api/bank/:id/comments', staff((req) => addComment(req.params.id, body(req).text, req.user.name, req.user.is_admin ? null : req.user.id)));
  router.post('/api/bank/comments/:cid/resolve', staff((req) => resolveComment(req.params.cid, req.user.name)));
}

dups.init({ get, composed, searchOf, cleanText, normal });
try { autoCats(); } catch (e) { log('error', 'بنك المنتجات — تصنيف أوتوماتيك: ' + e.message); }
module.exports = { mount, mountStaff, DIR, forMontage };
