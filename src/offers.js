// عروض الكمية: "2 = 480" / "4 قطع ب 800" → [{qty, total}]
const norm = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, '');

function parse(text, unitPrice) {
  const out = [];
  for (const line of norm(text).split(/[\n,،;؛]+/)) {
    const m = line.match(/(\d+)\D+?(\d+(?:\.\d+)?)/);
    if (!m) continue;
    const qty = Number(m[1]), total = Number(m[2]);
    // الأسعار في إيد صاحب المتجر — بنحفظ اللي اتكتب زي ما هو، والتنبيهات بتطلع من warnings()
    if (qty < 1 || qty > 100) continue;
    out.push({ qty, total });
  }
  const seen = new Set();
  return out.filter((o) => !seen.has(o.qty) && seen.add(o.qty)).sort((a, b) => a.qty - b.qty);
}

const list = (json) => { try { return JSON.parse(json || '[]'); } catch { return []; } };
const per = (o) => Math.round((o.total / o.qty) * 100) / 100;
const describe = (offers, unit) => [unit ? `قطعة بـ ${unit} ج` : null, ...offers.map((o) => `${o.qty === 2 ? 'قطعتين' : o.qty + ' قطع'} بـ ${o.total} ج`)].filter(Boolean).join(' · ');
const toText = (offers) => offers.map((o) => `${o.qty} = ${o.total}`).join('\n');

// تنبيهات (مش منع): العروض اللي مش أرخص من سعر القطعة مش هتتعمل خصم في السلة
function warnings(offers, unitPrice) {
  const w = [];
  for (const o of offers) {
    if (o.qty === 1) w.push(`«1 = ${o.total}» بيظهر في بلوك العروض بس — سعر القطعة الفعلي هو خانة «السعر» (${unitPrice || '-'})`);
    else if (unitPrice && o.total >= o.qty * unitPrice) w.push(`«${o.qty} = ${o.total}» مش أرخص من ${o.qty} × ${unitPrice} = ${o.qty * unitPrice}، فهيظهر في بلوك العروض بس ومش هيتعمل خصم في السلة`);
  }
  return w;
}

module.exports = { warnings, parse, list, per, describe, toText, norm };
