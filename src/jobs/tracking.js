// تتبع الأوردرات: كل أوردر Shopify ← فاتورته في Stores Empire ← حالتها (تم التأكيد / لم يتم التأكيد / لم يرد / مغلق / ملغي)
// بيتحدّث لوحده كل 15 دقيقة. الربط بالعميل (رقم التليفون) + تاريخ الفاتورة، والأولوية للفاتورة اللي فيها «Shopify #رقم».
const { db, log } = require('../db');
const settings = require('../settings');
const se = require('../clients/empire');
require('../op/db'); // جدول op_orders

db.exec(`CREATE TABLE IF NOT EXISTS se_links (
  order_id TEXT PRIMARY KEY,
  invoice_id INTEGER,
  serial TEXT,
  branch INTEGER,
  district TEXT,
  status_id INTEGER,
  status_name TEXT,
  status_color TEXT,
  confirmed_at TEXT,
  confirmed_by TEXT,
  total REAL,
  final INTEGER DEFAULT 0,
  tries INTEGER DEFAULT 0,          -- محاولات الربط اللي ملقتش فاتورة
  checked_at TEXT
)`);

const FINAL = ['مغلق', 'ملغي'];
const DAY = 86400000;

function save(orderId, inv, branch) {
  db.prepare(`INSERT INTO se_links (order_id, invoice_id, serial, branch, district, status_id, status_name, status_color, confirmed_at, confirmed_by, total, final, tries, checked_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,datetime('now'))
    ON CONFLICT(order_id) DO UPDATE SET invoice_id=excluded.invoice_id, serial=excluded.serial, branch=excluded.branch, district=excluded.district,
      status_id=excluded.status_id, status_name=excluded.status_name, status_color=excluded.status_color, confirmed_at=excluded.confirmed_at,
      confirmed_by=excluded.confirmed_by, total=excluded.total, final=excluded.final, tries=0, checked_at=excluded.checked_at`)
    .run(orderId, inv.id, inv.serial_number, branch, inv.district_name || null, inv.invoice_status || null, inv.invoice_status_name || null,
      inv.invoice_status_color || null, inv.confirmed_at || null, inv.confirmed_by_name || null, Number(inv.total_amount) || null,
      FINAL.includes(inv.invoice_status_name) ? 1 : 0);
}

// فاتورة الأوردر: عملاء بنفس الرقم ← فواتيرهم ← اللي فيها «Shopify #رقم» وإلا أقرب فاتورة بعد الأوردر
async function findInvoice(row) {
  const empire = require('./empire');
  const d = JSON.parse(row.details || '{}');
  const p10 = empire.local10(d.phone);
  if (!p10) return null;
  let branches;
  try { branches = [empire.branchOf(d)]; } catch { branches = []; }
  for (const b of [3, 2, 4, 1]) if (!branches.includes(b)) branches.push(b);
  const t0 = new Date(row.created_at).getTime() - DAY;
  for (const b of branches) {
    const clients = se.list(await se.req('GET', `/api/clients/clients/search/?q=${p10}&branch=${b}`))
      .filter((c) => [c.whatsapp_number, c.phone, c.phone_2, c.phone_3].some((x) => empire.local10(x) === p10));
    const invs = [];
    for (const c of clients) {
      const r = await se.req('GET', `/api/invoices/invoices/search/?branch=${b}&page=1&client=${c.id}`);
      invs.push(...se.list(r).filter((i) => Number(i.client) === Number(c.id)));
    }
    const tagged = invs.find((i) => new RegExp(`Shopify\\s*${row.name}(?!\\d)`).test(i.personal_note || ''));
    if (tagged) return { inv: tagged, branch: b };
    const after = invs.filter((i) => new Date(i.created_at || i.date).getTime() >= t0)
      .sort((a, c) => new Date(a.created_at || a.date) - new Date(c.created_at || c.date));
    if (after.length) return { inv: after[0], branch: b };
  }
  return null;
}

let running = null;
async function sync({ linkLimit = 60, refreshLimit = 150 } = {}) {
  if (!settings.get('se_username') || !settings.get('se_password')) return { skipped: true };
  if (running) return running;
  running = (async () => {
    let linked = 0, refreshed = 0, missing = 0;
    // ١) أوردرات آخر 45 يوم لسه ملهاش فاتورة مربوطة
    const unlinked = db.prepare(`SELECT o.* FROM shopify_orders o LEFT JOIN se_links l ON l.order_id=o.order_id
      WHERE o.cancelled=0 AND o.created_at >= datetime('now','-45 days') AND (l.order_id IS NULL OR (l.invoice_id IS NULL AND l.tries < 12 AND l.checked_at <= datetime('now','-50 minutes')))
        AND NOT EXISTS (SELECT 1 FROM op_orders h WHERE h.shopify_id=o.order_id AND NOT EXISTS (SELECT 1 FROM empire_orders e WHERE e.order_id=o.order_id))
      ORDER BY o.created_at DESC LIMIT ?`).all(linkLimit);
    for (const row of unlinked) {
      try {
        const f = await findInvoice(row);
        if (f) { save(row.order_id, f.inv, f.branch); linked++; }
        else {
          missing++;
          db.prepare(`INSERT INTO se_links (order_id, tries, checked_at) VALUES (?,1,datetime('now'))
            ON CONFLICT(order_id) DO UPDATE SET tries=tries+1, checked_at=datetime('now')`).run(row.order_id);
        }
      } catch (e) { log('warn', `التتبع ${row.name}: ${e.message}`); }
    }
    // ٢) تحديث حالة الفواتير اللي لسه مخلصتش
    const open = db.prepare(`SELECT * FROM se_links WHERE invoice_id IS NOT NULL AND final=0 AND (checked_at IS NULL OR checked_at <= datetime('now','-14 minutes'))
      ORDER BY checked_at LIMIT ?`).all(refreshLimit);
    for (const l of open) {
      try { save(l.order_id, await se.req('GET', `/api/invoices/invoices/${l.invoice_id}/`), l.branch); refreshed++; }
      catch (e) {
        if (e.status === 404) db.prepare('UPDATE se_links SET invoice_id=NULL, serial=NULL, status_name=NULL, tries=0, checked_at=datetime(\'now\') WHERE order_id=?').run(l.order_id);
        else log('warn', `التتبع فاتورة ${l.serial}: ${e.message}`);
      }
    }
    if (linked || refreshed) log('info', `التتبع: ربط ${linked} · تحديث ${refreshed} · مش لاقي فاتورة ${missing}`);
    return { linked, refreshed, missing };
  })().finally(() => { running = null; });
  return running;
}

// للصفحة: الأوردرات + حالة فاتورتها
function list(f = {}) {
  const ord = require('./orders');
  // البحث هنا (مش في الطلبات) علشان يشمل رقم فاتورة Stores Empire
  const q = String(f.q || '').trim().toLowerCase().replace(/^#/, '');
  const rows = ord.search({ ...f, q: '', status: 'ok' });
  const links = new Map(db.prepare('SELECT * FROM se_links').all().map((l) => [l.order_id, l]));
  const outcomes = require('./outcomes');
  const outs = new Map(db.prepare('SELECT * FROM order_outcomes').all().map((o) => [o.order_id, o]));
  const rawById = new Map(rows.map((r) => [r.order_id, r]));
  const robot = new Map(db.prepare('SELECT order_id, status, error FROM empire_orders').all().map((r) => [r.order_id, r]));
  const view = ord.view(rows).map((o) => {
    const l = links.get(o.id) || {};
    const cancelledZone = /cancel/i.test(l.district || '');
    return { ...o, serial: l.serial || null, se_status: l.invoice_id ? (cancelledZone ? 'ملغي' : l.status_name) : null, se_color: cancelledZone ? '#DC3545' : l.status_color || null,
      district: l.district || null, branch: l.branch || null, confirmed_at: l.confirmed_at || null, confirmed_by: l.confirmed_by || null,
      se_total: l.total || null, checked_at: l.checked_at || null,
      robot_error: !l.invoice_id && robot.get(o.id)?.status === 'failed' ? robot.get(o.id).error : null,
      outcome: outs.get(o.id) || null, calc: outs.get(o.id) ? outcomes.calc(rawById.get(o.id), outs.get(o.id)) : null };
  });
  const shown = q ? view.filter((o) => [o.name, o.customer, o.phone, o.province, o.city, o.address, o.serial, o.district].join(' ').toLowerCase().replace(/#/g, '').includes(q)) : view;
  const counts = {};
  for (const o of shown) { const k = o.se_status || 'مش لاقي فاتورة'; counts[k] = (counts[k] || 0) + 1; }
  const all = f.se_status === '*';              // «كل الأوردرات»
  const want = all ? '' : f.se_status;
  let out = want ? shown.filter((o) => (o.se_status || 'مش لاقي فاتورة') === want) : shown;
  if (f.outcome) out = out.filter((o) => (f.outcome === 'none' ? !o.outcome : o.outcome?.outcome === f.outcome));
  // الموقف المالي لنفس الفلتر (من غير فلتر الحالة)
  const cairoDay = (iso) => (iso ? new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(0, 10) : null);
  const shownIds = new Set(shown.map((o) => o.id));
  const fin = outcomes.finance(rows.filter((r) => shownIds.has(r.order_id)), links, { from: cairoDay(f.from), to: cairoDay(f.to) });
  const colors = Object.fromEntries(db.prepare('SELECT DISTINCT status_name, status_color FROM se_links WHERE status_name IS NOT NULL').all().map((r) => [r.status_name, r.status_color]));
  // القايمة بتظهر بس مع فلتر (حالة / موقف / بحث) — الملخص والموقف المالي دايمًا
  const filtered = !!(q || want || all || f.outcome);
  // صفحات: كل صفحة 25 / 50 / 100 أوردر
  const per = [25, 50, 100].includes(Number(f.per)) ? Number(f.per) : 25;
  const pages = Math.max(1, Math.ceil(out.length / per));
  const page = Math.min(pages, Math.max(1, parseInt(f.page, 10) || 1));
  return { finance: fin, outcomes: outcomes.OUTCOMES, total: shown.length, counts, colors, filtered, matched: filtered ? out.length : 0,
    page, pages, per, orders: filtered ? out.slice((page - 1) * per, page * per) : [], last_check: (db.prepare('SELECT MAX(checked_at) t FROM se_links').get() || {}).t };
}

module.exports = { sync, list, findInvoice, save };
