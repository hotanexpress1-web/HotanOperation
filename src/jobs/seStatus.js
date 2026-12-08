// رجوع فاتورة لـ «لم يتم التأكيد» في Stores Empire (للأوردرات اللي بعد الشحن بقت تدوير / مغلق / لم يرد / تهرب)
// + نفس الحالة في لوحتنا (الأوردر بيرجع «لم يتم التأكيد» ويتشال موقفه)
const { db, log } = require('../db');
const se = require('../clients/empire');

const RESET = ['postponed', 'closed', 'no_answer', 'evaded'];
const UNCONFIRMED = { id: 2, name: 'لم يتم التأكيد', color: '#FFC107' };

// الفاتورة برقمها: من الربط عندنا، وإلا بحث في الفروع
async function findBySerial(serial) {
  const l = db.prepare('SELECT invoice_id, branch FROM se_links WHERE UPPER(serial)=? AND invoice_id IS NOT NULL').get(String(serial).toUpperCase());
  if (l) return { id: l.invoice_id, branch: l.branch };
  for (const b of [3, 4, 2, 1]) {
    const d = await se.req('GET', `/api/invoices/invoices/search/?branch=${b}&page=1&q=${encodeURIComponent(serial)}`);
    const inv = se.list(d).find((i) => String(i.serial_number).toUpperCase() === String(serial).toUpperCase());
    if (inv) return { id: inv.id, branch: b, status: inv.invoice_status };
  }
  return null;
}

// بيرجّع true لو اتغيرت (أو كانت أصلًا لم يتم التأكيد)
const STATUS_NAMES = { 1: 'تم التأكيد', 2: 'لم يتم التأكيد', 3: 'لم يرد', 4: 'مغلق', 5: 'ملغي' };
async function resetInvoice(serial) {
  const f = await findBySerial(serial);
  if (!f) throw new Error(`الفاتورة ${serial} مش لاقيها`);
  // الحالة قبل التغيير (للتقرير)
  const before = await se.req('GET', `/api/invoices/invoices/${f.id}/`).catch(() => null);
  const prev = before ? (before.invoice_status_name || STATUS_NAMES[before.invoice_status] || '—') : '—';
  const inv = await se.req('PATCH', `/api/invoices/invoices/${f.id}/`, { invoice_status: UNCONFIRMED.id });
  if (Number(inv?.invoice_status) !== UNCONFIRMED.id) throw new Error(`الموقع مغيّرش حالة ${serial}`);
  db.prepare(`UPDATE se_links SET status_id=?, status_name=?, status_color=?, final=0, confirmed_at=NULL, confirmed_by=NULL, checked_at=datetime('now')
    WHERE UPPER(serial)=?`).run(UNCONFIRMED.id, UNCONFIRMED.name, UNCONFIRMED.color, String(serial).toUpperCase());
  return { ok: true, prev };
}

// أوردر عندنا ← يرجع لم يتم التأكيد هنا وهناك
async function resetOrder(orderId, why) {
  db.prepare('DELETE FROM order_outcomes WHERE order_id=?').run(orderId);
  const l = db.prepare('SELECT serial FROM se_links WHERE order_id=? AND serial IS NOT NULL').get(orderId);
  if (!l) return { ok: true, se: false };
  const r = await resetInvoice(l.serial);
  log('info', `رجعت ${l.serial} «لم يتم التأكيد» (${why || ''}) — كانت ${r.prev}`);
  return { ok: true, se: true, serial: l.serial, prev: r.prev };
}

module.exports = { RESET, resetInvoice, resetOrder };
