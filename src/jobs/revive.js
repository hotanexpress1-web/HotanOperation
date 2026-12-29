// رجوع الأوردرات الملغية والمغلقة لـ «لم يتم التأكيد» في Stores Empire، كل أوردر في محافظته — علشان خدمة العملاء تكلمهم تاني
// - «ملغي» عندنا = منطقة Cancelled: بنرجّع المحافظة من عنوان Shopify (زي تسجيل الأوردر الجديد، والقاهرة الكبرى بالدور على الـ3 مناطق)
// - اللي حالة فاتورته «ملغي» فعلًا مقفول في Stores Empire: مبنلمسهوش وبيطلع في اللستة
// - السعر والشحن والخصم مبيتغيروش: بنتأكد بعد كل فاتورة، ولو اتغيروا بنرجّعها زي ما كانت والشغل بيقف
const { db, log } = require('../db');
const se = require('../clients/empire');
const { withLock } = require('./util');
const tracking = require('./tracking');
const empire = require('./empire');
require('./outcomes'); // جدول order_outcomes

db.exec(`CREATE TABLE IF NOT EXISTS se_revive (
  order_id TEXT PRIMARY KEY,
  name TEXT,
  serial TEXT,
  status TEXT,              -- pending | done | skip | fail
  was_status TEXT,
  was_district TEXT,
  was_outcome TEXT,
  district TEXT,
  note TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
)`);

const UNCONFIRMED = 2, CANCELLED = 5;
const MAX_ERRORS = 5; // أخطاء ورا بعض ← نقف
const isCancelZone = (s) => /cancel/i.test(s || '');
const money = (inv) => ['total_amount', 'delivery_cost', 'discount', 'extra_cost', 'personal_discount'].map((k) => Number(inv?.[k]) || 0);
const sameMoney = (a, b) => money(a).every((v, i) => Math.abs(v - money(b)[i]) < 0.01);
const sameItems = (a, b) => !Array.isArray(a?.items) || (Array.isArray(b?.items) && a.items.length === b.items.length);

const candidates = () => db.prepare(`SELECT o.order_id, o.name, l.serial, l.district, l.status_name FROM shopify_orders o JOIN se_links l ON l.order_id=o.order_id
  WHERE o.cancelled=0 AND l.invoice_id IS NOT NULL AND (l.district LIKE '%cancel%' OR l.status_name IN ('مغلق','ملغي')) ORDER BY o.created_at DESC`).all();

let current = null; // { stop, error }
class Fatal extends Error {}

function state() {
  const rows = candidates();
  const locked = rows.filter((r) => r.status_name === 'ملغي').length;
  const closed = rows.filter((r) => r.status_name === 'مغلق' && !isCancelZone(r.district)).length;
  const c = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM se_revive GROUP BY status').all().map((r) => [r.status, r.n]));
  return {
    running: !!current && !current.finished, stopping: !!current?.stop && !current.finished, error: current?.error || null,
    ready: rows.length - locked, cancelled: rows.length - locked - closed, closed, locked,
    done: c.done || 0, skip: c.skip || 0, fail: c.fail || 0, pending: c.pending || 0,
    problems: db.prepare("SELECT name, serial, note FROM se_revive WHERE status IN ('skip','fail') ORDER BY updated_at DESC LIMIT 300").all(),
  };
}

const mark = (id, status, extra = {}) => db.prepare(`UPDATE se_revive SET status=?, was_status=COALESCE(?,was_status), was_district=COALESCE(?,was_district),
  was_outcome=COALESCE(?,was_outcome), district=COALESCE(?,district), note=?, updated_at=datetime('now') WHERE order_id=?`)
  .run(status, extra.was_status ?? null, extra.was_district ?? null, extra.was_outcome ?? null, extra.district ?? null, extra.note ?? null, id);

async function reviveOne(orderId, districts) {
  const row = db.prepare('SELECT * FROM shopify_orders WHERE order_id=?').get(orderId);
  const link = db.prepare('SELECT * FROM se_links WHERE order_id=?').get(orderId);
  const path = `/api/invoices/invoices/${link.invoice_id}/`;
  const before = await se.req('GET', path); // الحالة الحقيقية دلوقتي، مش اللي متسجلة عندنا
  const was = { was_status: before.invoice_status_name || null, was_district: before.district_name || null };
  const skip = (note) => { tracking.save(orderId, before, link.branch); mark(orderId, 'skip', { ...was, note }); return 'skip'; };

  if (String(before.serial_number) !== String(link.serial)) return skip('رقم الفاتورة مش مطابق');
  const tag = String(before.personal_note || '').match(/Shopify\s*#(\d+)/);
  if (tag && '#' + tag[1] !== row.name) return skip(`الفاتورة بتاعة أوردر #${tag[1]}`);
  if (Number(before.invoice_status) === CANCELLED) return skip('حالتها «ملغي» ومقفولة في Stores Empire');
  const zone = isCancelZone(before.district_name);
  if (!zone && before.invoice_status_name !== 'مغلق') return skip('حد غيّرها قبلنا');
  const out = db.prepare('SELECT outcome FROM order_outcomes WHERE order_id=?').get(orderId)?.outcome;
  if (out && out !== 'cancelled') return skip('ليها موقف تسليم متسجل');

  const body = { invoice_status: UNCONFIRMED };
  let target = before.district_name;
  if (zone) {
    const d = await empire.districtFor(row, districts);
    if (!d || isCancelZone(d.name)) return skip('المحافظة مش واضحة من العنوان');
    body.district = d.id; target = d.name;
  }
  await se.req('PATCH', path, body);
  let after = await se.req('GET', path);
  const ok = (a) => Number(a.invoice_status) === UNCONFIRMED && !isCancelZone(a.district_name) && (!body.district || Number(a.district) === Number(body.district)) && sameMoney(before, a) && sameItems(before, a);
  const prices = Object.fromEntries(['delivery_cost', 'discount', 'extra_cost', 'personal_discount'].filter((k) => before[k] != null).map((k) => [k, before[k]]));
  if (!ok(after) && !sameMoney(before, after)) {
    // المحافظة ممكن تغيّر الشحن: نرجّع نفس الأرقام
    await se.req('PATCH', path, prices);
    after = await se.req('GET', path);
  }
  if (!ok(after)) {
    await se.req('PATCH', path, { invoice_status: before.invoice_status, district: before.district, ...prices }).catch(() => {});
    throw new Fatal(`${row.name} (${link.serial}): الفاتورة متغيرتش صح — وقفت علشان تتراجع`);
  }
  tracking.save(orderId, after, link.branch);
  if (out) db.prepare('DELETE FROM order_outcomes WHERE order_id=?').run(orderId);
  mark(orderId, 'done', { ...was, was_outcome: out, district: target });
  return 'done';
}

// limit = تجربة على عدد صغير الأول
function start({ limit = 0 } = {}) {
  if (current && !current.finished) throw new Error('الرجوع شغال دلوقتي بالفعل');
  const rows = candidates();
  const list = limit > 0 ? rows.filter((r) => r.status_name !== 'ملغي').slice(0, limit) : rows;
  if (!list.length) throw new Error('مفيش أوردرات ملغية أو مغلقة ترجع');
  const ins = db.prepare(`INSERT INTO se_revive (order_id, name, serial, status) VALUES (?,?,?,'pending')
    ON CONFLICT(order_id) DO UPDATE SET status='pending', note=NULL, serial=excluded.serial, updated_at=datetime('now')`);
  db.transaction(() => { db.prepare("DELETE FROM se_revive WHERE status<>'done'").run(); for (const r of list) ins.run(r.order_id, r.name, r.serial); })();

  const job = current = { stop: false, error: null, finished: false };
  job.promise = withLock('revive', async () => {
    const districts = await se.all('/api/settings/districts/');
    const n = { done: 0, skip: 0, fail: 0 };
    let errors = 0;
    for (const r of list) {
      if (job.stop) break;
      try { n[await reviveOne(r.order_id, districts)]++; errors = 0; }
      catch (e) {
        n.fail++; mark(r.order_id, 'fail', { note: e.message.slice(0, 200) });
        log('warn', `رجوع ${r.name}: ${e.message}`);
        if (e instanceof Fatal) { job.error = e.message; break; }
        if (++errors >= MAX_ERRORS) { job.error = 'أخطاء كتير ورا بعض — وقفت'; break; }
      }
      await new Promise((s) => setTimeout(s, module.exports.GAP));
    }
    log('info', `رجوع الملغي والمغلق: رجع ${n.done} · متساب ${n.skip} · فشل ${n.fail}`);
    return n;
  }).catch((e) => { job.error = e.message; log('warn', 'رجوع الملغي والمغلق: ' + e.message); }).finally(() => { job.finished = true; });
  return state();
}

function stop() { if (current && !current.finished) current.stop = true; return state(); }

module.exports = { start, stop, state, GAP: 400, wait: () => current?.promise };
