// عروض الكمية: "2 = 480" / "4 قطع ب 800" → [{qty, total}]
const norm = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, '');

function parse(text, unitPrice) {
  const out = [];
  for (const line of norm(text).split(/[\n,،;؛]+/)) {
    const m = line.match(/(\d+)\D+?(\d+(?:\.\d+)?)/);
    if (!m) continue;
    const qty = Number(m[1]), total = Number(m[2]);
    if (qty < 2 || qty > 50) throw new Error(`العرض «${line.trim()}»: عدد القطع لازم يكون من 2 لـ 50`);
    if (unitPrice && total >= qty * unitPrice) throw new Error(`العرض «${line.trim()}»: السعر لازم يبقى أقل من ${qty} × ${unitPrice} = ${qty * unitPrice}`);
    out.push({ qty, total });
  }
  const seen = new Set();
  return out.filter((o) => !seen.has(o.qty) && seen.add(o.qty)).sort((a, b) => a.qty - b.qty);
}

const list = (json) => { try { return JSON.parse(json || '[]'); } catch { return []; } };
const per = (o) => Math.round((o.total / o.qty) * 100) / 100;
const describe = (offers, unit) => [unit ? `قطعة بـ ${unit} ج` : null, ...offers.map((o) => `${o.qty === 2 ? 'قطعتين' : o.qty + ' قطع'} بـ ${o.total} ج`)].filter(Boolean).join(' · ');
const toText = (offers) => offers.map((o) => `${o.qty} = ${o.total}`).join('\n');

module.exports = { parse, list, per, describe, toText, norm };
