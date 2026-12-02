// صفحة «الطلبات»: بحث في طلبات Shopify المتسجلة بالتاريخ والوقت والمنتج والحالة والنص
const { db } = require('../db');

// f: { from, to (ISO), product (اسم منتج في الطلب), status: all|ok|cancelled, q: نص }
function search(f = {}) {
  const where = [], args = [];
  if (f.from) { where.push('o.created_at >= ?'); args.push(f.from); }
  if (f.to) { where.push('o.created_at <= ?'); args.push(f.to); }
  if (f.status === 'ok') where.push('o.cancelled = 0');
  if (f.status === 'cancelled') where.push('o.cancelled = 1');
  if (f.ads === '1') where.push('o.creative_id IS NOT NULL');
  const rows = db.prepare(`SELECT o.*, c.angle, c.headline, c.kind, p.name product_name FROM shopify_orders o
    LEFT JOIN creatives c ON c.id=o.creative_id LEFT JOIN products p ON p.id=c.product_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.created_at DESC LIMIT 5000`).all(...args);
  const q = String(f.q || '').trim().toLowerCase();
  return rows.filter((o) => {
    const d = JSON.parse(o.details || '{}');
    if (f.product && !(d.items || []).some((i) => i.title === f.product) && o.product_name !== f.product) return false;
    if (q) {
      const hay = [o.name, d.customer, d.phone, d.email, d.province, d.city, d.address, o.creative_id ? 'c' + o.creative_id : ''].join(' ').toLowerCase();
      if (!hay.includes(q.replace(/^#/, '')) && !hay.includes(q)) return false;
    }
    return true;
  });
}

// أسماء كل المنتجات اللي ظهرت في الطلبات (للفلتر)
function productNames() {
  const set = new Set();
  for (const r of db.prepare('SELECT details FROM shopify_orders').all()) {
    for (const i of JSON.parse(r.details || '{}').items || []) if (i.title) set.add(i.title);
  }
  for (const p of db.prepare('SELECT name FROM products').all()) set.add(p.name);
  return [...set].sort((a, b) => a.localeCompare(b, 'ar'));
}

// للعرض في الجدول
function view(rows) {
  return rows.map((o) => {
    const d = JSON.parse(o.details || '{}');
    const items = d.items || [];
    return {
      id: o.order_id, name: o.name, created_at: o.created_at, cancelled: !!o.cancelled, amount: o.amount,
      customer: d.customer || '', phone: d.phone || '', province: d.province || o.province || '', city: d.city || '',
      address: d.address || '', note: d.note || '', financial: d.financial || '', fulfillment: d.fulfillment || '',
      items: items.map((i) => ({ title: i.title, variant: i.variant, qty: i.qty, weight: i.weight })),
      pieces: items.reduce((s, i) => s + (i.qty || 0), 0),
      creative_id: o.creative_id, product_name: o.product_name || '', source: o.utm_source || '',
    };
  });
}

module.exports = { search, productNames, view };
