// قسم الطباعة: فورم الإكسيل بتاع صاحب المشروع + بوليصة 10×15 + ورق A5
const settings = require('../settings');
const { db, cairoDT, toDate } = require('./db');
const { buildCustom, xmlEsc, colName } = require('../xlsx');
const orders = require('./orders');

const branch = () => settings.get('op_branch_name') || settings.get('brand_name') || 'Hotan Express';
const empNo = (o) => (o.confirmed_by ? db.prepare('SELECT emp_no FROM op_users WHERE id=?').get(o.confirmed_by)?.emp_no || '' : '');
const itemTxt = (l) => [l.title, l.color, l.size].filter(Boolean).join(' ');
const when = (utc) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }).format(utc ? toDate(utc) : new Date());
const pieces = (o) => o.items.reduce((a, l) => a + l.qty, 0);
const cod = (o) => (o.prepaid ? 0 : o.total);

function printList({ govs, status = 'confirmed', from, to } = {}) {
  const a = {}, st = status === 'new' ? 'new' : 'confirmed', col = st === 'new' ? 'o.created_at' : 'o.confirmed_at';
  let w = require('./ship').govWhere(govs, a);
  const f = cairoDT(from), t = cairoDT(to, true);
  if (f) { w += ` AND ${col}>=@f`; a.f = f; }
  if (t) { w += ` AND ${col}<=@t`; a.t = t; }
  const rows = db.prepare(`SELECT o.* FROM op_orders o WHERE o.status='${st}'${w} ORDER BY ${col}, o.id LIMIT 1000`).all(a).map(orders.viewOf);
  return { rows, govs: db.prepare(`SELECT COALESCE(gov,'') gov, COUNT(*) n FROM op_orders WHERE status='${st}' GROUP BY 1 ORDER BY n DESC`).all() };
}
function mark(user, ids) {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.transaction(() => { for (const o of require('./ship').byIds(ids)) { db.prepare('UPDATE op_orders SET printed_at=? WHERE id=?').run(now, o.id); if (!o.printed_at) orders.event(o.id, user.id, 'اتطبع'); } })();
}

// ───── الإكسيل ─────
const HEAD = ['رقم الفاتورة', 'اسم العميل', 'العنوان', 'رقم الهاتف', 'اجمالي السعر', 'المحافظة', 'المنتجات', 'اجمالي', 'اجمالي المنتجات', 'الملاحظة', 'شركة'];
const WIDTHS = [30.7, 100.1, 148.3, 65.9, 29.9, 48.6, 112.9, 26.1, 33.6, 52.7, 21.6];
function formExcel(list, { office = '', at = null } = {}) {
  const cell = (r, i, v, s) => { const ref = `${colName(i)}${r}`; return v === '' || v == null ? `<c r="${ref}" s="${s}"/>` : typeof v === 'number' ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`; };
  const row = (r, h, vals, s) => `<row r="${r}" ht="${h}" customHeight="1">${vals.map((v, i) => cell(r, i, v, s)).join('')}</row>`;
  const top = HEAD.map(() => ''); top[1] = office; top[2] = when(at); top[6] = branch();
  const wa = (p) => (/^0\d{10}$/.test(p) ? '2' + p : p);
  const body = list.map((o, k) => row(k + 4, 228.75, [o.code, o.name, o.address || '', o.phone ? 'واتساب: ' + [o.phone, o.phone2].filter(Boolean).map(wa).join(' / ') : '', cod(o), o.gov || '',
    o.items.map((l) => `${itemTxt(l)} عدد ${l.qty} /`).join(' '), pieces(o), String(pieces(o)), '', empNo(o)], 4)).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" rightToLeft="1" zoomScale="40"/></sheetViews>
<cols>${WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${row(1, 93, top, 1)}${row(2, 138.75, HEAD, 2)}${row(3, 27.75, HEAD.map(() => ''), 3)}${body}</sheetData>
<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  const al = '<alignment horizontal="center" vertical="center" wrapText="1"/>';
  const side = (s) => `<${s} style="medium"><color auto="1"/></${s}>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="72"/><name val="Calibri"/></font><font><b/><sz val="48"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['D3D3D3', 'FFFF00'].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${[[1, 0, 0], [2, 2, 1], [2, 3, 1], [2, 0, 1]].map(([f, l, b]) => `<xf numFmtId="0" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`).join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return buildCustom({ name: 'الأوردرات', sheet, styles, definedNames: `<definedName name="_xlnm.Print_Titles" localSheetId="0">'الأوردرات'!$1:$2</definedName>` });
}

// ───── البوليصة والورق ─────
const h = (s) => xmlEsc(s ?? '').replace(/'/g, '&#39;');
function html(list, size) {
  const a5 = size === 'a5';
  const page = (o) => `<section class="${o.items.length > 5 ? 'many' : ''}">
<header><b>${h(branch())}</b><strong dir="ltr">${o.code}</strong></header>
<div class="meta"><span>${h(when(o.confirmed_at || o.created_at))}</span>${o.shopify_name ? `<span dir="ltr">${h(o.shopify_name)}</span>` : ''}${empNo(o) ? `<span>موظف ${h(empNo(o))}</span>` : ''}</div>
<div class="to"><div class="gov">${h(o.gov)}</div><div class="nm">${h(o.name)}</div><div class="ph" dir="ltr">${h([o.phone, o.phone2].filter(Boolean).join('  /  '))}</div><div class="ad">${h(o.address)}</div></div>
<table><thead><tr><th>الصنف</th><th>العدد</th>${a5 ? '<th>السعر</th><th>الإجمالي</th>' : ''}</tr></thead><tbody>${o.items.map((l) => `<tr><td>${h(itemTxt(l))}</td><td>${l.qty}</td>${a5 ? `<td>${l.price}</td><td>${Math.round(l.qty * l.price * 100) / 100}</td>` : ''}</tr>`).join('')}</tbody></table>
${a5 ? `<div class="sum">${[['الأصناف', o.subtotal], ['الشحن', o.shipping], ['إضافي', o.extra], ['خصم', -o.discount]].filter(([, v]) => v).map(([k, v]) => `<span>${k}: ${v}</span>`).join('')}</div>` : ''}
${o.note ? `<div class="note">${h(o.note)}</div>` : ''}
<footer><span>عدد القطع ${pieces(o)}</span><b>${o.prepaid ? 'مدفوع — المطلوب 0' : `المطلوب ${o.total} ج`}</b></footer></section>`;
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة ${list.length} أوردر</title><style>
@page{size:${a5 ? 'A5 portrait' : '100mm 150mm'};margin:0}*{box-sizing:border-box}body{margin:0;font-family:"IBM Plex Sans Arabic",Tahoma,Arial,sans-serif;color:#000;background:#fff}
section{width:${a5 ? '148mm' : '100mm'};height:${a5 ? '209.5mm' : '149.5mm'};padding:${a5 ? '9mm' : '4mm'};display:flex;flex-direction:column;gap:${a5 ? '4mm' : '2mm'};overflow:hidden;break-after:page;font-size:${a5 ? '13pt' : '10.5pt'}}section:last-child{break-after:auto}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:.6mm solid #000;padding-bottom:1.5mm}header b{font-size:1.15em}header strong{font-size:1.9em}
.meta{display:flex;justify-content:space-between;font-size:.8em}.to{border:.5mm solid #000;border-radius:2mm;padding:2mm 3mm;line-height:1.45}.gov{float:left;font-weight:700;font-size:1.35em}.nm{font-weight:700;font-size:1.2em}.ph{font-weight:700;font-size:1.3em;text-align:right}.ad{overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse}th,td{border:.3mm solid #000;padding:1mm 2mm;text-align:center}td:first-child{text-align:right}.sum{display:flex;gap:6mm;flex-wrap:wrap}.note{border-right:1mm solid #000;padding-right:2mm;font-size:.9em}
footer{margin-top:auto;border-top:.6mm solid #000;padding-top:2mm;display:flex;justify-content:space-between;align-items:center}footer b{font-size:1.5em}.many{font-size:${a5 ? '11pt' : '8.5pt'}}
@media screen{body{background:#888}section{background:#fff;margin:4mm auto}}</style></head><body>${list.map(page).join('')}<script>addEventListener('load',function(){setTimeout(print,300)})</script></body></html>`;
}

module.exports = { printList, mark, formExcel, html, branch };
