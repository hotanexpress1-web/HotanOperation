// بنك المنتجات: اقتراحات الدمج — نفس المنتج نازل أكتر من مرة بنفس الصور أو الفيديوهات (ومرة منهم no name أو no price).
// بصمة كل ملف: سيرفر المونتاج (عنده ffmpeg) بيحسبها في وقت فراغه. واللوحة نفسها بتمسك الملفات المتطابقة بالحرف من غيره.
// مفيش حاجة بتتدمج لوحدها. والدمج مبيمسحش: المنتج التاني بيستخبى (merged_into) وكل خطوة متسجلة علشان «رجّع».
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, log, DATA_DIR } = require('../db');

const DIR = path.join(DATA_DIR, 'media', 'bank');
const PX = 16 * 16 * 3; // اللقطة: 16×16 بالألوان (الألوان مهمة: كل لون منتج لوحده)
db.exec(`CREATE TABLE IF NOT EXISTS bank_fp (
  media_id INTEGER PRIMARY KEY REFERENCES bank_media(id) ON DELETE CASCADE,
  file TEXT NOT NULL,                      -- البصمة بتاعة الملف ده (لو اتغير بتتحسب تاني)
  size INTEGER, sha TEXT, dur REAL,
  frames BLOB,                             -- لقطة للصورة / 3 لقطات للفيديو
  tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER,
  err TEXT, matched INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bank_same (       -- ملفين شبه بعض: a < b
  a INTEGER NOT NULL REFERENCES bank_media(id) ON DELETE CASCADE,
  b INTEGER NOT NULL REFERENCES bank_media(id) ON DELETE CASCADE,
  level INTEGER NOT NULL,                    -- 2 = نفس الملف · 1 = شبهه
  PRIMARY KEY (a, b)
);
CREATE INDEX IF NOT EXISTS idx_bank_same_b ON bank_same (b);
CREATE TABLE IF NOT EXISTS bank_merges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                        -- merge | no (مش نفس المنتج)
  keep_id INTEGER, ids TEXT NOT NULL,        -- JSON: كل المنتجات اللي في القرار
  data TEXT NOT NULL DEFAULT '{}',           -- JSON: اللي محتاجينه للرجوع
  created_at TEXT DEFAULT (datetime('now')), undone_at TEXT
);`);
{
  const add = (t, cols) => { const have = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name); for (const [c, d] of Object.entries(cols)) if (!have.includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`); };
  add('bank_products', { merged_into: 'INTEGER', cost_from: 'INTEGER' }); // cost_from: التكلفة جاية من المنتج المدموج ده (بتتحدث مع الكتالوج)
  add('bank_media', { dup_of: 'INTEGER' }); // نسخة مكررة استخبت مع الدمج
  db.exec('CREATE INDEX IF NOT EXISTS idx_bank_merged ON bank_products (merged_into)');
}
const json = (s, d = []) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const nap = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let B = null; // أدوات من bank.js

const VISIBLE = 'gone=0 AND review=0 AND file IS NOT NULL';
const hasKids = (id) => !!db.prepare('SELECT 1 FROM bank_products WHERE merged_into=?').get(id);
function root(r) { for (let i = 0; r.merged_into && i < 50; i++) { const n = db.prepare('SELECT * FROM bank_products WHERE id=?').get(r.merged_into); if (!n) break; r = n; } return r; }

// ───── البصمات ─────
const syncFp = db.transaction(() => {
  db.exec(`DELETE FROM bank_same WHERE EXISTS (SELECT 1 FROM bank_fp f JOIN bank_media m ON m.id=f.media_id WHERE f.media_id IN (a, b) AND m.file IS NOT f.file);
    DELETE FROM bank_fp WHERE file IS NOT (SELECT m.file FROM bank_media m WHERE m.id=media_id)`);
  const ins = db.prepare('INSERT INTO bank_fp (media_id, file, size) VALUES (?,?,?)');
  for (const m of db.prepare(`SELECT id, file FROM bank_media m WHERE ${VISIBLE} AND NOT EXISTS (SELECT 1 FROM bank_fp f WHERE f.media_id=m.id)`).all()) {
    let size = null; try { size = fs.statSync(path.join(DIR, m.file)).size; } catch { /* الملف مش موجود */ }
    ins.run(m.id, m.file, size);
  }
});
const shaOf = (f) => new Promise((ok, no) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
// الملفات اللي حجمها بالبايت واحد بس هي اللي ممكن تبقى متطابقة — فمش محتاجين نقرا الباقي
async function hashTwins() {
  for (const f of db.prepare('SELECT media_id id, file FROM bank_fp WHERE sha IS NULL AND err IS NULL AND size IN (SELECT size FROM bank_fp WHERE size>0 GROUP BY size HAVING COUNT(*)>1)').all()) {
    try { db.prepare('UPDATE bank_fp SET sha=?, matched=0 WHERE media_id=? AND file=?').run(await shaOf(path.join(DIR, f.file)), f.id, f.file); } catch { /* اتمسح في النص */ }
    await nap(20);
  }
}
// سيرفر المونتاج: دفعة ملفات محتاجة بصمة. اللي مرجعش في 15 دقيقة بيتبعت تاني، و3 مرات بالكتير
const nextFp = db.transaction(() => {
  const now = Date.now();
  const l = db.prepare(`SELECT f.media_id id, m.kind, f.file FROM bank_fp f JOIN bank_media m ON m.id=f.media_id WHERE f.frames IS NULL AND f.err IS NULL AND f.size>0 AND f.tries<3 AND (f.sent_at IS NULL OR f.sent_at<?) ORDER BY m.kind='video', f.tries, f.media_id LIMIT 12`).all(now - 15 * 60000);
  for (const f of l) db.prepare('UPDATE bank_fp SET sent_at=?, tries=tries+1 WHERE media_id=?').run(now, f.id);
  return { files: l.map((f) => ({ ...f, ext: path.extname(f.file).toLowerCase() })) };
});
function saveFp(b) {
  const r = db.prepare('SELECT f.*, m.kind FROM bank_fp f JOIN bank_media m ON m.id=f.media_id WHERE f.media_id=?').get(Number(b?.id));
  if (!r || r.file !== b.file) return { ok: true }; // الملف اتغير أو اتمسح
  if (b.err) { db.prepare('UPDATE bank_fp SET err=? WHERE media_id=?').run(String(b.err).slice(0, 200), r.media_id); return { ok: true }; }
  const buf = Buffer.from(String(b.frames || ''), 'base64');
  if (buf.length !== PX * (r.kind === 'video' ? 3 : 1)) throw new Error('البصمة ناقصة');
  db.prepare('UPDATE bank_fp SET frames=?, dur=?, matched=0 WHERE media_id=?').run(buf, Number(b.dur) || null, r.media_id);
  return { ok: true };
}

// ───── المقارنة ─────
// r = الفرق بين اللقطتين ÷ التفاصيل اللي جواهم: 0 = نفس اللقطة. القسمة مهمة: صور المنتجات خلفيتها بيضا فالفرق العادي دايمًا صغير
const FLAT = 40 * PX; // لقطة من غير تفاصيل (سودا / بيضا)
const LIM = { image: [0.006, 0.06], video: [0.02, 0.08] }; // [نفس الملف، شبهه] — إعادة الضغط بتطلع أقل من 0.005، ولون غامق مكان غامق حوالي 0.02
function energy(p, o) {
  let e = 0;
  for (let c = 0; c < 3; c++) { let s = 0, q = 0; for (let i = o + c; i < o + PX; i += 3) { s += p[i]; q += p[i] * p[i]; } e += q - s * s / (PX / 3); }
  return e;
}
function diff(a, b, k, max) {
  const o = k * PX, E = (a.e[k] + b.e[k]) / 2, stop = max * E; let s = 0;
  for (let i = 0; i < PX;) { for (const end = i + 48; i < end; i++) { const d = a.p[o + i] - b.p[o + i]; s += d * d; } if (s > stop) return Infinity; }
  return s / E;
}
function levelOf(a, b) {
  if (a.kind !== b.kind) return 0;
  if (a.sha && a.sha === b.sha) return 2;
  if (!a.p || !b.p) return 0;
  const [same, near] = LIM[a.kind];
  if (a.kind === 'image') { if (a.e[0] < FLAT || b.e[0] < FLAT) return 0; const r = diff(a, b, 0, near); return r <= same ? 2 : r <= near ? 1 : 0; }
  if (Math.abs((a.dur || 0) - (b.dur || 0)) > 0.8) return 0;
  let n = 0, ok = 0, okSame = 0;
  for (let k = 0; k < 3; k++) { if (a.e[k] < FLAT || b.e[k] < FLAT) continue; n++; const r = diff(a, b, k, near); if (r <= near) ok++; if (r <= same) okSame++; if (n - ok > 1) return 0; }
  return n < 2 ? 0 : okSame === n ? 2 : ok >= 2 ? 1 : 0;
}
let running = null;
const refresh = () => (running ||= scan().catch((e) => log('error', 'اقتراحات الدمج: ' + e.message)).finally(() => { running = null; }));
async function scan() {
  syncFp(); await hashTwins();
  if (!db.prepare('SELECT 1 FROM bank_fp WHERE matched=0 AND (frames IS NOT NULL OR sha IS NOT NULL)').get()) return;
  const all = db.prepare('SELECT f.media_id id, f.file, f.sha, f.dur, f.frames p, f.matched, m.kind FROM bank_fp f JOIN bank_media m ON m.id=f.media_id WHERE f.frames IS NOT NULL OR f.sha IS NOT NULL').all();
  for (const x of all) if (x.p) x.e = Array.from({ length: x.p.length / PX }, (_, k) => energy(x.p, k * PX));
  const fresh = all.filter((x) => !x.matched), out = new Map(); let t = Date.now();
  for (const x of fresh) for (const y of all) {
    if (x.id === y.id || (!y.matched && y.id < x.id)) continue; // كل زوج مرة واحدة
    const l = levelOf(x, y); if (l) out.set(`${Math.min(x.id, y.id)}:${Math.max(x.id, y.id)}`, l);
    if (Date.now() - t > 25) { await nap(5); t = Date.now(); } // السيرفر يفضل يرد على اللوحة
  }
  db.transaction(() => {
    const ins = db.prepare('INSERT INTO bank_same (a, b, level) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM bank_media WHERE id=?) AND EXISTS (SELECT 1 FROM bank_media WHERE id=?) ON CONFLICT(a, b) DO UPDATE SET level=MAX(level, excluded.level)');
    for (const [k, l] of out) { const [a, b] = k.split(':').map(Number); ins.run(a, b, l, a, b); }
    // sha IS / frames: لو البصمة كملت واحنا بنقارن، بتتقارن المرة الجاية
    const u = db.prepare('UPDATE bank_fp SET matched=1 WHERE media_id=? AND file=? AND sha IS ? AND (frames IS NOT NULL)=?');
    for (const x of fresh) u.run(x.id, x.file, x.sha, x.p ? 1 : 0);
  })();
  cache = null;
}

// ───── المجموعات ─────
class Sets {
  constructor() { this.up = new Map(); }
  find(x) { let r = x; while (this.up.has(r)) r = this.up.get(r); while (x !== r) { const n = this.up.get(x); this.up.set(x, r); x = n; } return r; }
  join(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.up.set(b, a); return a; }
}
const pkey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
// أزواج اتقال عليها «مش نفس المنتج» (أو اتشالت من مجموعة قبل الدمج)
function refused() {
  const out = new Set(), up = new Map(db.prepare('SELECT id, merged_into m FROM bank_products WHERE merged_into IS NOT NULL').all().map((x) => [x.id, x.m]));
  const top = (x) => { for (let i = 0; up.has(x) && i < 50; i++) x = up.get(x); return x; };
  for (const r of db.prepare('SELECT kind, ids, data FROM bank_merges WHERE undone_at IS NULL').all()) {
    const ids = json(r.ids), others = r.kind === 'no' ? ids : json(r.data, {}).not || [];
    for (const a of ids) for (const b of others) if (a !== b) out.add(pkey(top(a), top(b)));
  }
  return out;
}
let cache = null;
function groups() {
  if (cache && Date.now() - cache.at < 15000) return cache.list;
  const P = new Map(db.prepare('SELECT b.id, b.name, b.no_name, b.name_edited, b.variant, b.cost, b.status, b.last_seen, p.id pid FROM bank_products b LEFT JOIN products p ON p.id=b.product_id WHERE b.merged_into IS NULL').all().map((x) => [x.id, x]));
  const M = new Map(db.prepare(`SELECT id, bank_id FROM bank_media WHERE ${VISIBLE}`).all().map((x) => [x.id, x.bank_id]));
  const pairs = db.prepare('SELECT a, b, level FROM bank_same').all().filter((x) => M.has(x.a) && M.has(x.b) && P.has(M.get(x.a)) && P.has(M.get(x.b)));
  // نفس المحتوى: صورة نازلة مع منتجات كتير (لوجو / قايمة أسعار) مش دليل إنهم منتج واحد
  const C = new Sets(); for (const x of pairs) if (x.level === 2) C.join(x.a, x.b);
  const span = new Map(); for (const [id, bank] of M) { const c = C.find(id); if (!span.has(c)) span.set(c, new Set()); span.get(c).add(bank); }
  const size = new Map(); for (const s of span.values()) for (const b of s) size.set(b, (size.get(b) || 0) + 1);
  const E = new Map();
  for (const x of pairs) {
    const a = M.get(x.a), b = M.get(x.b), wide = x.level === 2 ? span.get(C.find(x.a)).size : 0;
    if (a === b || wide > 25 || (P.get(a).pid && P.get(b).pid)) continue;
    const k = pkey(a, b), e = E.get(k) || { a: Math.min(a, b), b: Math.max(a, b), same: new Set(), near: 0, wide: 0 };
    if (x.level === 2) { e.same.add(C.find(x.a)); if (wide > 8) e.wide++; } else e.near++;
    E.set(k, e);
  }
  const no = refused(), named = (p) => B.normal(B.composed(p)).replace(/\s+/g, ' ').trim();
  const edges = [...E.values()].filter((e) => !no.has(pkey(e.a, e.b))).map((e) => {
    const p = P.get(e.a), q = P.get(e.b), part = e.same.size / Math.min(size.get(e.a), size.get(e.b));
    const twoNames = !p.no_name && !q.no_name && named(p) !== named(q);
    const why = !e.same.size ? 'near' : e.wide >= e.same.size ? 'wide' : part < 0.5 ? 'part' : twoNames ? 'names' : '';
    return { ...e, part, why, sure: !why };
  }).sort((x, y) => y.sure - x.sure || y.part - x.part || y.same.size - x.same.size || y.near - x.near);
  const G = new Map(), of = new Map();
  for (const e of edges) {
    const A = of.get(e.a) || { ids: [e.a], edges: [], sure: true }, Z = of.get(e.b) || { ids: [e.b], edges: [], sure: true };
    if (A === Z) { A.edges.push(e); continue; }
    if (!e.sure && ((A.ids.length > 1 && A.sure) || (Z.ids.length > 1 && Z.sure))) continue; // المتأكدين الأول، والباقي بيظهر بعد ما يتدمجوا
    const ids = [...A.ids, ...Z.ids];
    if (ids.length > 12 || ids.filter((i) => P.get(i).pid).length > 1 || A.ids.some((i) => Z.ids.some((j) => no.has(pkey(i, j))))) continue;
    const g = { ids, edges: [...A.edges, ...Z.edges, e], sure: A.sure && Z.sure && e.sure };
    G.delete(A.key); G.delete(Z.key); g.key = Math.min(...ids); G.set(g.key, g);
    for (const i of ids) of.set(i, g);
  }
  const live = (g) => g.ids.some((i) => P.get(i).status !== 'no'), gap = (g) => g.ids.some((i) => P.get(i).no_name || P.get(i).cost == null);
  const seen = (g) => g.ids.map((i) => P.get(i).last_seen || '').sort().pop();
  const list = [...G.values()].sort((x, y) => live(y) - live(x) || y.sure - x.sure || gap(y) - gap(x) || (seen(y) > seen(x) ? 1 : -1));
  cache = { at: Date.now(), list };
  return list;
}

const moved = (r) => !!(r.product_id && db.prepare('SELECT 1 FROM products WHERE id=?').get(r.product_id));
const RANK = { yes: 5, later: 4, no: 3, new: 2, wrong: 1 };
const FIELDS = [['name', 'الاسم'], ['cost', 'التكلفة'], ['sell_price', 'سعر البيع المقترح'], ['final_price', 'السعر النهائي']];
const valueOf = (r, f) => (f === 'name' ? (r.no_name ? null : B.composed(r)) : r[f]);
const media = (id) => db.prepare('SELECT id, kind, file, thumb, added_by, review, job_id IS NOT NULL ai FROM bank_media WHERE bank_id=? AND gone=0 ORDER BY ord').all(id);
// الأساسي: اللي اتنقل للرئيسية، وبعده الأكمل بيانات
const weight = (r, n) => (moved(r) ? 1e6 : 0) + (r.no_name ? 0 : 4e3) + (r.cost != null ? 2e3 : 0) + (r.final_price ? 1e3 : 0) + (r.done_at ? 800 : 0) + (r.edited_at ? 400 : 0) + RANK[r.status] * 20 + Math.min(n, 15);
function view(g) {
  const rows = g.ids.map((i) => db.prepare('SELECT * FROM bank_products WHERE id=?').get(i)), inG = new Set(), hit = new Set();
  const items = rows.map((r) => ({ r, m: media(r.id) }));
  for (const x of items) for (const m of x.m) inG.add(m.id);
  const where = new Map(items.flatMap((x) => x.m.map((m) => [m.id, x.r.id])));
  for (const id of inG) for (const s of db.prepare('SELECT b FROM bank_same WHERE a=?').all(id)) if (inG.has(s.b) && where.get(id) !== where.get(s.b)) { hit.add(id); hit.add(s.b); }
  items.sort((x, y) => weight(y.r, y.m.length) - weight(x.r, x.m.length));
  const why = [...new Set(g.edges.map((e) => e.why).filter(Boolean))];
  const share = (k) => Math.max(...items.map((x) => x.m.filter((m) => m.kind === k && hit.has(m.id)).length)); // المشترك محسوب مرة واحدة
  return {
    sure: g.sure, why, hits: { image: share('image'), video: share('video') },
    items: items.map(({ r, m }) => ({ id: r.id, ref: r.ref, name: valueOf(r, 'name'), cost: r.cost, cost_min: r.cost_min, sell_price: r.sell_price, final_price: r.final_price, status: r.status, last_seen: r.last_seen, moved: moved(r), done: !!r.done_at,
      media: m.map((x) => ({ ...x, hit: hit.has(x.id) })).sort((x, y) => y.hit - x.hit) })),
  };
}
function progress() {
  const r = db.prepare(`SELECT COUNT(*) total, COUNT(CASE WHEN f.frames IS NOT NULL OR f.err IS NOT NULL OR f.tries>=3 OR f.size IS NULL THEN 1 END) done, COUNT(CASE WHEN f.err IS NOT NULL OR f.size IS NULL OR (f.tries>=3 AND f.frames IS NULL) THEN 1 END) bad FROM bank_fp f JOIN bank_media m ON m.id=f.media_id WHERE m.gone=0 AND m.review=0`).get();
  const seen = db.prepare("SELECT value FROM montage_kv WHERE key='seen'").get()?.value;
  return { ...r, online: !!seen && Date.now() - new Date(seen).getTime() < 35 * 60000 };
}
const PAGE = 12;
function list(q) {
  refresh();
  const all = groups(), n = { sure: all.filter((g) => g.sure).length }; n.maybe = all.length - n.sure;
  n.done = db.prepare('SELECT COUNT(*) n FROM bank_merges WHERE undone_at IS NULL').get().n;
  const v = ['maybe', 'done'].includes(q.v) ? q.v : 'sure', offset = Math.max(0, Math.floor(Number(q.offset)) || 0);
  const out = { v, n, offset, page: PAGE, total: n[v], progress: progress() };
  if (v === 'done') return { ...out, log: db.prepare('SELECT id, kind, keep_id, ids, data, created_at FROM bank_merges WHERE undone_at IS NULL ORDER BY id DESC LIMIT ? OFFSET ?').all(PAGE * 2, offset).map((r) => {
    const name = (i) => { const b = db.prepare('SELECT * FROM bank_products WHERE id=?').get(i); return b ? { ref: b.ref, name: valueOf(b, 'name') } : null; };
    return { id: r.id, kind: r.kind, at: r.created_at, keep: r.keep_id ? name(r.keep_id) : null, items: json(r.ids).filter((i) => i !== r.keep_id).map(name).filter(Boolean) };
  }), page: PAGE * 2 };
  return { ...out, groups: all.filter((g) => g.sure === (v === 'sure')).slice(offset, offset + PAGE).map(view) };
}

// ───── الدمج والرجوع ─────
const KEEP = ['name', 'name_edited', 'no_name', 'cost', 'cost_min', 'prices', 'price_date', 'cost_from', 'sell_price', 'final_price', 'category', 'sizes', 'colors', 'description', 'creative_notes', 'note', 'edited_by', 'edited_at', 'done_by', 'done_at', 'status', 'last_seen', 'posts_n'];
const idList = (l) => { const ids = [...new Set((Array.isArray(l) ? l : []).map(Number))]; if (ids.length < 2 || ids.length > 12 || !ids.every(Number.isSafeInteger)) throw new Error('اختار منتجين على الأقل'); return ids; };
const sizeOf = (f) => { try { return fs.statSync(path.join(DIR, f)).size; } catch { return 0; } };

const merge = db.transaction((b) => {
  const ids = idList(b.ids), rows = ids.map((i) => B.get(i)), keep = rows.find((r) => r.id === Number(b.keep));
  if (!keep) throw new Error('اختار المنتج الأساسي');
  const rest = rows.filter((r) => r !== keep), pick = b.pick || {};
  for (const r of rest) {
    if (moved(r)) throw new Error(rows.filter(moved).length > 1 ? 'فيه منتجين منهم اتنقلوا للرئيسية — مينفعش يتدمجوا' : `«${valueOf(r, 'name') || r.ref}» اتنقل للرئيسية — لازم يبقى هو الأساسي`);
    if (db.prepare("SELECT 1 FROM montage_jobs WHERE bank_id=? AND status IN ('queued','working')").get(r.id)) throw new Error(`«${valueOf(r, 'name') || r.ref}» في دور المونتاج — استنى لما يخلص`);
  }
  const set = Object.fromEntries(KEEP.map((k) => [k, keep[k]]));
  for (const [f, t] of FIELDS) {
    const have = rows.filter((r) => valueOf(r, f) != null && valueOf(r, f) !== ''), diffs = new Set(have.map((r) => String(valueOf(r, f)).trim()));
    let from = have.find((r) => r.id === Number(pick[f]));
    if (diffs.size > 1 && !from) throw new Error(`فيه أكتر من اختيار في «${t}» — اختار واحد`);
    from = diffs.size > 1 ? from : have.includes(keep) ? keep : have[0];
    if (!from || from === keep) continue;
    if (f === 'name') Object.assign(set, { name: B.composed(from), name_edited: 1, no_name: 0 });
    else if (f === 'cost') Object.assign(set, { cost: from.cost, cost_min: from.cost_min, prices: from.prices, price_date: from.price_date, cost_from: from.cost_from || from.id });
    else set[f] = from[f];
  }
  const posted = (r) => json(r.posts).map((p) => B.cleanText(p.text, r.source)).sort((x, y) => y.length - x.length)[0] || '';
  if (set.description == null && !posted(keep)) set.description = rest.map((r) => r.description || posted(r)).find(Boolean) ?? null;
  for (const r of rest) {
    for (const k of ['category', 'sizes', 'colors', 'description', 'edited_by', 'edited_at']) set[k] ??= r[k];
    if (!set.done_at && r.done_at) Object.assign(set, { done_at: r.done_at, done_by: r.done_by });
    for (const k of ['note', 'creative_notes']) if (r[k] && !String(set[k] || '').includes(r[k])) set[k] = [set[k], r[k]].filter(Boolean).join('\n');
    if (RANK[r.status] > RANK[set.status] && !moved(keep)) set.status = r.status;
    if ((r.last_seen || '') > (set.last_seen || '')) set.last_seen = r.last_seen;
    set.posts_n += r.posts_n;
  }
  // الصور والفيديوهات: كلها على الأساسي، والنسخة المكررة تستخبى (بنسيب إضافة الفريق، وبعدها الأكبر حجمًا)
  const list = `(${ids.join(',')})`, all = db.prepare(`SELECT * FROM bank_media WHERE bank_id IN ${list} ORDER BY bank_id=? DESC, bank_id, ord`).all(keep.id), show = new Map(all.filter((m) => !m.gone && !m.review && m.file).map((m) => [m.id, m]));
  const S = new Sets();
  for (const s of db.prepare(`SELECT s.a, s.b FROM bank_same s JOIN bank_media x ON x.id=s.a JOIN bank_media y ON y.id=s.b WHERE s.level=2 AND x.bank_id IN ${list} AND y.bank_id IN ${list} AND x.bank_id<>y.bank_id`).all()) if (show.has(s.a) && show.has(s.b)) S.join(s.a, s.b);
  const best = new Map(), score = (m) => (m.added_by ? 1e12 : 0) + sizeOf(m.file);
  for (const m of show.values()) { const c = S.find(m.id), o = best.get(c); if (!o || score(m) > score(o)) best.set(c, m); }
  const was = []; let ord = all.filter((m) => m.bank_id === keep.id).reduce((n, m) => Math.max(n, m.ord), 0), hidden = 0;
  for (const m of all) {
    const top = show.has(m.id) ? best.get(S.find(m.id)) : m, dup = top.id !== m.id;
    if (m.bank_id === keep.id && !dup) continue;
    was.push({ id: m.id, bank: m.bank_id, gone: m.gone, ord: m.ord, dup: m.dup_of });
    db.prepare('UPDATE bank_media SET bank_id=?, gone=?, dup_of=?, ord=? WHERE id=?').run(keep.id, dup ? 1 : m.gone, dup ? top.id : m.dup_of, m.bank_id === keep.id ? m.ord : ++ord, m.id);
    hidden += dup;
  }
  const take = (t) => rest.flatMap((r) => { const l = db.prepare(`SELECT id FROM ${t} WHERE bank_id=?`).all(r.id).map((x) => [x.id, r.id]); db.prepare(`UPDATE ${t} SET bank_id=? WHERE bank_id=?`).run(keep.id, r.id); return l; });
  const cmts = take('bank_comments'), jobs = take('montage_jobs');
  for (const r of rest) db.prepare('UPDATE bank_products SET merged_into=? WHERE id=?').run(keep.id, r.id);
  db.prepare(`UPDATE bank_products SET ${KEEP.map((k) => k + '=?').join(',')}, search=? WHERE id=?`).run(...KEEP.map((k) => set[k]), B.searchOf({ ...keep, ...set }), keep.id);
  const not = (Array.isArray(b.not) ? b.not : []).map(Number).filter((x) => Number.isSafeInteger(x) && !ids.includes(x)).slice(0, 12);
  const before = Object.fromEntries(KEEP.filter((k) => set[k] !== keep[k]).map((k) => [k, [keep[k], set[k]]]));
  db.prepare("INSERT INTO bank_merges (kind, keep_id, ids, data) VALUES ('merge',?,?,?)").run(keep.id, JSON.stringify(ids), JSON.stringify({ before, media: was, cmts, jobs, not }));
  cache = null;
  log('info', `بنك المنتجات: اتدمج ${ids.length} منتجات في #${keep.id} (${hidden} ملف مكرر استخبى)`);
  return { ok: true, message: `✅ اتدمجوا في منتج واحد${hidden ? ` · ${hidden} ملف مكرر استخبى` : ''}` };
});
function refuse(b) {
  db.prepare("INSERT INTO bank_merges (kind, ids) VALUES ('no',?)").run(JSON.stringify(idList(b.ids)));
  cache = null;
  return { ok: true, message: 'تمام — مش هيتقترحوا مع بعض تاني' };
}
const undo = db.transaction((id) => {
  const r = db.prepare('SELECT * FROM bank_merges WHERE id=? AND undone_at IS NULL').get(Number(id));
  if (!r) throw new Error('القرار ده رجع قبل كده');
  if (r.kind === 'merge') {
    const d = json(r.data, {}), ids = json(r.ids);
    if (db.prepare("SELECT ids FROM bank_merges WHERE id>? AND kind='merge' AND undone_at IS NULL").all(r.id).some((x) => json(x.ids).includes(r.keep_id))) throw new Error('المنتج ده اتدمج مرة تانية بعدها — رجّع الدمج الأحدث الأول');
    const keep = B.get(r.keep_id);
    for (const i of ids) db.prepare('UPDATE bank_products SET merged_into=NULL WHERE id=? AND merged_into=?').run(i, keep.id);
    const alive = new Set(db.prepare(`SELECT id FROM bank_products WHERE id IN (${ids.join(',')})`).all().map((x) => x.id));
    for (const m of d.media) if (alive.has(m.bank)) db.prepare('UPDATE bank_media SET bank_id=?, gone=?, ord=?, dup_of=? WHERE id=? AND bank_id=?').run(m.bank, m.gone, m.ord, m.dup, m.id, keep.id);
    for (const [t, l] of [['bank_comments', d.cmts], ['montage_jobs', d.jobs]]) for (const [x, from] of l) if (alive.has(from)) db.prepare(`UPDATE ${t} SET bank_id=? WHERE id=?`).run(from, x);
    // اللي اتعدل بعد الدمج بيفضل زي ما اتعدل
    const back = Object.fromEntries(Object.entries(d.before).filter(([k, [, after]]) => keep[k] === after).map(([k, [old]]) => [k, old])), keys = Object.keys(back);
    db.prepare(`UPDATE bank_products SET ${keys.map((k) => k + '=?,').join('')} search=? WHERE id=?`).run(...keys.map((k) => back[k]), B.searchOf({ ...keep, ...back }), keep.id);
  }
  db.prepare("UPDATE bank_merges SET undone_at=datetime('now') WHERE id=?").run(r.id);
  cache = null;
  return { ok: true, message: r.kind === 'merge' ? '↩️ رجعوا منتجات منفصلة زي الأول' : '↩️ رجع للاقتراحات' };
});
// بعد رفع كتالوج جديد: الأساسي بياخد سعر المنتج المدموج اللي اتاخدت منه التكلفة، وآخر ظهور في العيلة كلها
function afterImport() {
  db.exec(`UPDATE bank_products SET (cost, cost_min, prices, price_date) = (SELECT s.cost, s.cost_min, s.prices, s.price_date FROM bank_products s WHERE s.id=bank_products.cost_from)
      WHERE cost_from IS NOT NULL AND EXISTS (SELECT 1 FROM bank_products s WHERE s.id=bank_products.cost_from AND s.cost IS NOT NULL);
    UPDATE bank_products SET last_seen=(SELECT MAX(s.last_seen) FROM bank_products s WHERE s.id=bank_products.id OR s.merged_into=bank_products.id) WHERE id IN (SELECT merged_into FROM bank_products WHERE merged_into IS NOT NULL)`);
}

function mount(app, { wrap }) {
  app.get('/api/bank/dups', wrap((q) => list(q.query)));
  app.post('/api/bank/dups/merge', wrap((q) => merge(q.body || {})));
  app.post('/api/bank/dups/no', wrap((q) => refuse(q.body || {})));
  app.post('/api/bank/dups/:id/undo', wrap((q) => undo(q.params.id)));
  setTimeout(refresh, 20000).unref(); setInterval(refresh, 2 * 60000).unref();
}
// سيرفر المونتاج (بعد مراجعة المفتاح في montage.js)
function mountWorker(app, w) {
  app.post('/worker/fp/next', w(() => nextFp()));
  app.post('/worker/fp', w((q) => saveFp(q.body)));
  app.get('/worker/fp/:id', (q, r) => {
    const m = db.prepare('SELECT f.file FROM bank_fp f JOIN bank_media m ON m.id=f.media_id AND m.file=f.file WHERE f.media_id=? AND f.frames IS NULL').get(Number(q.params.id));
    return m ? r.sendFile(path.join(DIR, m.file)) : r.status(404).json({ error: 'الملف مش موجود' });
  });
}
module.exports = { init: (x) => { B = x; }, mount, mountWorker, root, hasKids, afterImport, count: () => groups().length, refresh, _test: { levelOf, energy } };
