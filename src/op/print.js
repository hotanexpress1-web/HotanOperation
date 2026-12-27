// قسم الطباعة: فورم الإكسيل بتاع صاحب المشروع + بوليصة 10×15 + ورق A5
const settings = require('../settings');
const { db, cairoDT, toDate, WA_USER, WA_NAME } = require('./db');
const { buildCustom, xmlEsc, colName } = require('../xlsx');
const orders = require('./orders');

const branch = () => settings.get('op_branch_name') || settings.get('brand_name') || 'Hotan Express';
const empNo = (o) => (o.confirmed_by ? db.prepare('SELECT emp_no FROM op_users WHERE id=?').get(o.confirmed_by)?.emp_no || '' : '');
const itemTxt = (l) => [l.title, l.color, l.size].filter(Boolean).join(' ');
const when = (utc) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }).format(utc ? toDate(utc) : new Date());
const pieces = (o) => o.items.reduce((a, l) => a + l.qty, 0);
const cod = (o) => (o.prepaid ? 0 : o.total);

// العميل نفسه أكد على واتساب (آخر رد ليه «تأكيد»)، حتى لو موظف كمّل التأكيد بعده
const WA_OK = "COALESCE((SELECT m.answer FROM op_wa_msgs m WHERE m.order_id=o.id AND m.kind='confirm' AND m.answer IS NOT NULL ORDER BY m.answer_at DESC, m.id DESC LIMIT 1),'')='yes'";
function printList({ govs, status = 'confirmed', from, to, by = '' } = {}) {
  const a = {}, st = status === 'new' ? 'new' : 'confirmed', col = st === 'new' ? 'o.created_at' : 'o.confirmed_at';
  const who = st === 'confirmed' && by === 'wa' ? ` AND ${WA_OK}` : st === 'confirmed' && by === 'staff' ? ` AND NOT (${WA_OK})` : '';
  let w = require('./ship').govWhere(govs, a) + who;
  const f = cairoDT(from), t = cairoDT(to, true);
  if (f) { w += ` AND ${col}>=@f`; a.f = f; }
  if (t) { w += ` AND ${col}<=@t`; a.t = t; }
  const rows = db.prepare(`SELECT o.* FROM op_orders o WHERE o.status='${st}'${w} ORDER BY ${col}, o.id LIMIT 1000`).all(a).map(orders.viewOf);
  return { rows, govs: db.prepare(`SELECT COALESCE(gov,'') gov, COUNT(*) n FROM op_orders o WHERE status='${st}'${who} GROUP BY 1 ORDER BY n DESC`).all() };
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
const pad = (n) => String(n).padStart(2, '0');
// 26/12/2026 - 10:44 AM بتوقيت القاهرة
function stamp(utc) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(utc ? toDate(utc) : new Date()).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} - ${pad(p.hour)}:${p.minute} ${p.dayPeriod}`;
}
const who = (id) => (id == null ? 'السيستم (Shopify)' : id === 0 ? 'الأدمن' : id === WA_USER ? WA_NAME : db.prepare('SELECT name FROM op_users WHERE id=?').get(id)?.name || '؟');
const egp = (n) => `<bdi dir="ltr">${(Number(n) || 0).toFixed(2)}</bdi> جنيه`;

// ───── اللوجو (من الإعدادات — الافتراضي لوجو Hotan Express أسود للطباعة) ─────
const fs = require('fs'), path = require('path');
const { DATA_DIR } = require('../db');
const LOGO = path.join(DATA_DIR, 'op-logo');
const kindOf = (b) => (b.length > 12 && b.readUInt32BE(0) === 0x89504e47 ? 'image/png' : b.length > 12 && b.readUInt16BE(0) === 0xffd8 ? 'image/jpeg' : null);
function saveLogo(buf) {
  if (!Buffer.isBuffer(buf) || !kindOf(buf)) throw new Error('اللوجو لازم صورة PNG أو JPG');
  if (buf.length > 1024 * 1024) throw new Error('اللوجو أكبر من 1 ميجا');
  fs.writeFileSync(LOGO, buf);
}
const removeLogo = () => fs.rmSync(LOGO, { force: true });
const hasLogo = () => fs.existsSync(LOGO);
function logoUri() {
  try { const b = fs.readFileSync(LOGO), k = kindOf(b); if (k) return `data:${k};base64,${b.toString('base64')}`; } catch {}
  return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'ops', 'logo-print.png')).toString('base64');
}

// نفس فورم فاتورة Stores Empire (طلب صاحب المشروع) باسمنا ولوجونا — بوليصة 10×15 و A5 نفس الشكل
function html(list, size, { office = '' } = {}) {
  const a5 = size === 'a5';
  const addr = settings.get('op_inv_address'), tel = settings.get('op_inv_phone');
  const wa = (p) => (/^0\d{10}$/.test(p) ? '2' + p : p);
  // اللوجو الافتراضي مكتوب فيه الاسم، فمبنكررهوش تحته
  const name = hasLogo() || settings.get('op_branch_name') ? branch() : '';
  const page = (o) => {
    const no = empNo(o), notes = [o.shopify_name ? `Shopify ${o.shopify_name}` : '', o.note || ''].filter(Boolean);
    const sums = [['المجموع الفرعي', o.subtotal], ...(o.discount ? [['الخصم', -o.discount]] : []), ['تكلفة التوصيل', o.shipping], ...(o.extra ? [['مصاريف إضافية', o.extra]] : [])];
    return `<section>
<header><div class="co"><img class="lg" alt="">${name ? `<b>${h(name)}</b>` : ''}${addr ? `<span>${h(addr)}</span>` : ''}${tel ? `<span dir="ltr">Phone: ${h(tel)}</span>` : ''}</div>
<div class="iv"><h1>فاتورة</h1><dl><dt>رقم الفاتورة:</dt><dd><bdi>${o.code}</bdi></dd><dt>التاريخ:</dt><dd><bdi dir="ltr">${stamp(o.created_at)}</bdi></dd><dt>المنطقة:</dt><dd>${h(o.gov)}</dd><dt>أنشئت بواسطة:</dt><dd>${h(who(o.created_by))}</dd></dl></div></header>
<div class="ok">${o.confirmed_at ? `<b>✓ تم التأكيد:</b> بواسطة ${h(who(o.confirmed_by))}${no ? ` (${h(no)})` : ''} في <bdi dir="ltr">${stamp(o.confirmed_at)}</bdi>` : '<b>لم يتم التأكيد</b>'}</div>
<div class="two"><div><h2>الفاتورة إلى</h2><b class="nm">${h(o.name)}</b>${o.phone ? `<p>واتساب: <bdi dir="ltr">${h(wa(o.phone))}</bdi></p><p>هاتف 1: <bdi dir="ltr">${h(o.phone)}</bdi></p>` : ''}${o.phone2 ? `<p>هاتف 2: <bdi dir="ltr">${h(o.phone2)}</bdi></p>` : ''}</div>
<div><h2>معلومات التوصيل</h2><p>المنطقة: ${h(o.gov)}</p><p>تكلفة التوصيل: ${egp(o.shipping)}</p>${office ? `<p>شركة الشحن: ${h(office)}</p>` : ''}<p>عدد القطع: ${pieces(o)}</p></div></div>
<p class="ad">${h(o.address)}</p>
<table class="it"><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr></thead><tbody>${o.items.map((l) => `<tr><td><b>${h(l.title)}</b>${l.color || l.size ? `<small>${h([l.size, l.color].filter(Boolean).join('، '))}</small>` : ''}</td><td>${l.qty}</td><td><b>${egp(l.price)}</b></td><td><b>${egp(l.qty * l.price)}</b></td></tr>`).join('')}</tbody></table>
<table class="su"><tbody>${sums.map(([k, v]) => `<tr><td>${k}:</td><td>${egp(v)}</td></tr>`).join('')}<tr class="tot"><td>الإجمالي:</td><td>${egp(o.total)}</td></tr>${o.prepaid ? `<tr><td>مدفوع أونلاين — المطلوب:</td><td>${egp(0)}</td></tr>` : ''}</tbody></table>
${notes.length ? `<div class="no"><b>ملاحظات:</b>${notes.map((x) => `<p>${h(x)}</p>`).join('')}</div>` : ''}
<footer>شكرًا لتعاملكم معنا!<br>تم الإنشاء في <bdi dir="ltr">${stamp()}</bdi></footer></section>`;
  };
  // من غير size: لو حددناه والورقة أكبر، Chrome بيطبع اللينك والتاريخ في الفاضي. margin:0 بيمنعهم على أي ورق
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة ${list.length} أوردر</title><style>
@page{margin:0}*{box-sizing:border-box;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Tahoma,"Segoe UI",sans-serif;color:#000;background:#fff}
section{width:${a5 ? '148mm' : '100mm'};height:${a5 ? '207mm' : '147mm'};padding:${a5 ? '5mm 5mm' : '2.5mm 3mm'};overflow:hidden;break-after:page;font-size:${a5 ? '12.5pt' : '8.6pt'};line-height:1.35}section:last-child{break-after:auto}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:.6em;padding-bottom:.6em;border-bottom:.25mm dashed #000}.co{flex:0 0 37%;text-align:center;align-self:center}.co .lg{display:block;max-height:5em;max-width:100%;object-fit:contain;margin:0 auto .25em}.co b{display:block;font-size:1.5em;line-height:1.15;overflow-wrap:anywhere}.co span{display:block;font-size:.9em}
.iv{flex:1;min-width:0}h1{font-size:1.6em;text-align:center;margin-bottom:.15em}dl{border:.35mm solid #000;padding:.35em .6em;display:grid;grid-template-columns:auto 1fr;gap:.1em .5em}dt{font-weight:700;white-space:nowrap}dd{text-align:left;overflow-wrap:anywhere}dd bdi{white-space:nowrap}
.ok{border:.35mm solid #000;background:#eee;padding:.4em .7em;margin:.55em 0}
.two{display:grid;grid-template-columns:1fr 1fr}h2{font-size:1.05em;border-bottom:.2mm solid #000;padding-bottom:.15em;margin-bottom:.3em}.nm{display:block;font-size:1.15em;overflow-wrap:anywhere}.ad{overflow-wrap:anywhere;margin:.1em 0 .55em}
table{width:100%;border-collapse:collapse}.it th{border:.35mm solid #000;padding:.3em .5em;text-align:right}.it td{border-bottom:.35mm solid #000;padding:.3em .5em;vertical-align:top;overflow-wrap:anywhere}.it th:not(:first-child),.it td:not(:first-child){width:1%;white-space:nowrap}.it th:nth-child(n+3),.it td:nth-child(n+3){min-width:7.2em}.it small{display:block;font-size:.95em}
.su{margin-top:.6em}.su td{border:.35mm solid #000;padding:.3em .6em;font-weight:700}.su td:last-child{width:40%;white-space:nowrap}.su .tot td{font-size:1.25em}
.no{border:.35mm solid #000;padding:.45em .6em;margin-top:.6em}.no p{margin-top:.25em;overflow-wrap:anywhere}footer{border-top:.2mm dashed #777;margin-top:.6em;padding-top:.4em;text-align:center;font-size:.9em}
@media print{section{height:auto;max-height:${a5 ? '207mm' : '147mm'};margin:0 auto;break-inside:avoid}}
@media screen{body{background:#888}section{background:#fff;margin:4mm auto}}</style></head><body>${list.map(page).join('')}
<script>var L='${logoUri()}';document.querySelectorAll('.lg').forEach(function(i){i.src=L});
/* أوردر كبير: الخط يصغر لحد ما كله يدخل في الورقة */document.querySelectorAll('section').forEach(function(s){var f=parseFloat(getComputedStyle(s).fontSize),m=f*.45;while(s.scrollHeight>s.clientHeight+1&&f>m){f-=.3;s.style.fontSize=f+'px'}})</script></body></html>`;
}

module.exports = { saveLogo, removeLogo, hasLogo, logoUri, printList, mark, formExcel, html, branch };
