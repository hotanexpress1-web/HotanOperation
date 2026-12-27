// ═══════════ طباعة الأوردرات + تسليم الشغل لمكتب الشحن ═══════════
// جدول أوردرات بعلامات صح: بيفضل فاكر اللي الموظف شاله لحد ما القايمة تتغير
function pickTable(box, rows, { count, warn } = {}) {
  const off = new Set(rows.filter((o) => warn?.(o)).map((o) => o.id));
  const sel = () => rows.filter((o) => !off.has(o.id));
  const paint = () => { count.textContent = `${num(sel().length)} من ${num(rows.length)} أوردر`; const a = $('[data-all]', box); if (a) { a.checked = !off.size; a.indeterminate = off.size > 0 && off.size < rows.length; } };
  box.innerHTML = rows.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th><input type="checkbox" data-all aria-label="الكل"></th><th>الفاتورة</th><th>العميل</th><th>المحافظة</th><th>المنتجات</th><th>الإجمالي</th><th>التأكيد</th><th>الحالة</th></tr></thead><tbody>${rows.map((o) => { const [t, c] = stOf(o); return `<tr>
    <td><input type="checkbox" data-id="${o.id}" ${off.has(o.id) ? '' : 'checked'} aria-label="${o.code}"></td><td dir="ltr"><button class="link-btn" data-open="${o.id}">${o.code}</button></td><td translate="no">${esc(o.name)}<br><small class="muted" dir="ltr">${esc(o.phone || '')}</small></td><td>${esc(o.gov || '—')}</td><td class="c-addr" translate="no">${o.items.map((l) => `${esc(itemTxt(l))} × ${num(l.qty)}`).join('<br>')}</td><td>${money(o.total)}</td>
    <td>${o.confirmed_at ? `<span translate="no">${esc(o.confirmer)}</span><br><small class="muted">${whenTxt(o.confirmed_at)}</small>` : '—'}</td><td><span class="st ${c}">${t}</span>${o.shopify_cancelled ? '<br><span class="flag warn">⚠️ اتلغى على Shopify</span>' : ''}${o.wa_flag ? `<br><span class="flag warn" title="${esc(o.wa_flag)}">⚠️ راجع رد الواتساب</span>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">مفيش أوردرات هنا</div>';
  box.onchange = (e) => {
    if (e.target.matches('[data-all]')) { off.clear(); if (!e.target.checked) rows.forEach((o) => off.add(o.id)); $$('[data-id]', box).forEach((x) => { x.checked = e.target.checked; }); }
    else if (e.target.dataset.id) off[e.target.checked ? 'delete' : 'add'](Number(e.target.dataset.id));
    paint();
  };
  box.onclick = (e) => { const b = e.target.closest('[data-open]'); if (b) invoiceView(Number(b.dataset.open)).catch((er) => toast(er.message, true)); };
  paint();
  return sel;
}
// فلتر أكتر من محافظة
function govChips(box, govs, set, reload) {
  // محافظة متعلّم عليها وخلصت أوردراتها بتفضل ظاهرة بصفر
  govs = [...govs, ...[...set].filter((g) => !govs.some((x) => (x.gov || '-') === g)).map((g) => ({ gov: g === '-' ? '' : g, n: 0 }))];
  box.innerHTML = `<button data-g="" class="${set.size ? '' : 'on'}">كل المحافظات</button>` + govs.map((g) => `<button data-g="${esc(g.gov || '-')}" class="${set.has(g.gov || '-') ? 'on' : ''}">${esc(g.gov || 'المحافظة ناقصة')} <i>${num(g.n)}</i></button>`).join('');
  // كل المحافظات موجودة دايمًا في القايمة، حتى اللي مالهاش أوردرات دلوقتي
  const rest = META.govs.filter((g) => !govs.some((x) => x.gov === g));
  if (rest.length) box.insertAdjacentHTML('beforeend', `<select class="gov-add" aria-label="اختار محافظة"><option value="">اختار محافظة…</option>${rest.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select>`);
  const go = () => reload().catch((er) => toast(er.message, true));
  box.onchange = (e) => { if (e.target.value) { set.add(e.target.value); go(); } };
  box.onclick = (e) => { const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g; if (!g) set.clear(); else if (!set.delete(g)) set.add(g); go(); };
}
const officeOpts = (l, first) => `<option value="">${first}</option>` + l.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
const keepSel = (el, html) => { const v = el.value; el.innerHTML = html; if ([...el.options].some((o) => o.value === v)) el.value = v; };

// ───── الطباعة ─────
let PST = 'confirmed', pSel = () => [], pSeq = 0; const PG = new Set();
subTabs($('#pStatus'), (v) => { PST = v; PG.clear(); reloadTab(); });
['#pFrom', '#pTo', '#pWho'].forEach((s) => $(s).addEventListener('change', () => reloadTab()));
async function loadPrint() {
  const seq = ++pSeq;
  $('#pBy').textContent = PST === 'new' ? '🕒 وقت التسجيل' : '🕒 وقت التأكيد'; // اللي لسه متأكدش مالوش وقت تأكيد
  $('#pWho').classList.toggle('hidden', PST === 'new');
  const r = await api('/print?' + new URLSearchParams({ status: PST, by: $('#pWho').value, govs: [...PG].join(','), from: $('#pFrom').value, to: $('#pTo').value }));
  if (seq !== pSeq) return;
  govChips($('#pGovs'), r.govs, PG, loadPrint);
  keepSel($('#pOffice'), officeOpts(r.offices, 'مكتب الشحن (بيتكتب في المطبوع)'));
  pSel = pickTable($('#pList'), r.rows, { count: $('#pCount'), warn: (o) => o.shopify_cancelled || o.wa_flag }); // اللي اتلغى على Shopify بعد التأكيد مش متعلّم عليه
}
async function markPrinted(ids) { await api('/print/mark', { body: { ids } }); reloadTab(); }
// الطباعة من نفس الصفحة (iframe): تاب جديد كان بيجمّد السيستم طول ما نافذة الطباعة مفتوحة
async function printPages(btn, size) {
  const ids = pSel().map((o) => o.id);
  if (!ids.length) return toast('علّم على أوردر واحد على الأقل', true);
  const fr = await act(btn, async () => {
    const res = await fetch(`api/print-html?size=${size}&office=${$('#pOffice').value}&ids=${ids.join(',')}`, { signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('السيرفر مردش — جرّب تاني'); });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'السيرفر مردش — جرّب تاني');
    const html = await res.text();
    if (!html.includes('<section')) throw new Error('بيانات الأوردر مجتش — جرّب تاني');
    $('#printFrame')?.remove();
    const f = document.createElement('iframe');
    f.id = 'printFrame'; f.title = 'طباعة'; f.setAttribute('aria-hidden', 'true');
    await new Promise((ok) => { f.addEventListener('load', ok, { once: true }); f.srcdoc = html; document.body.append(f); });
    await f.contentDocument.fonts?.ready;
    return f;
  });
  if (!fr) return;
  await new Promise((ok) => setTimeout(ok, 60)); // الزرار يرجع لشكله قبل نافذة الطباعة
  fr.contentWindow.focus(); fr.contentWindow.print();
  await act(null, () => markPrinted(ids));
}
$('#pLabel').addEventListener('click', (e) => printPages(e.currentTarget, '10x15'));
$('#pA5').addEventListener('click', (e) => printPages(e.currentTarget, 'a5'));
$('#pExcel').addEventListener('click', (e) => {
  const ids = pSel().map((o) => o.id);
  if (!ids.length) return toast('علّم على أوردر واحد على الأقل', true);
  const btn = e.currentTarget;
  act(btn, async () => {
    const res = await fetch(`api/print-excel?office=${$('#pOffice').value}&ids=${ids.join(',')}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'السيرفر مردش — جرّب تاني');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = decodeURIComponent((res.headers.get('content-disposition') || '').match(/filename\*=UTF-8''([^;]+)/)?.[1] || 'orders.xlsx');
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    await markPrinted(ids);
  });
});

// ───── التسليم ─────
let HT = 'new', hSel = () => []; const HG = new Set();
subTabs($('#hTabs'), (v) => { HT = v; reloadTab(); });
async function loadHandover() {
  for (const [k, s] of [['new', '#hNew'], ['sheets', '#hSheets'], ['offices', '#hOffices']]) $(s).classList.toggle('hidden', HT !== k);
  if (HT === 'offices') return loadOffices();
  if (HT === 'sheets') return loadSheets();
  const [r, of] = await Promise.all([api('/handover?govs=' + encodeURIComponent([...HG].join(','))), api('/offices')]);
  govChips($('#hGovs'), r.govs, HG, loadHandover);
  keepSel($('#hOffice'), officeOpts(of.offices.filter((o) => o.active), 'اختار مكتب الشحن'));
  hSel = pickTable($('#hList'), r.rows, { count: $('#hCount'), warn: (o) => o.shopify_cancelled || o.wa_flag });
}
$('#hSend').addEventListener('click', async (e) => {
  const btn = e.currentTarget, l = hSel(), of = $('#hOffice');
  if (!of.value) return toast('اختار مكتب الشحن', true);
  if (!l.length) return toast('علّم على أوردر واحد على الأقل', true);
  if (!(await confirmBox('تسليم لمكتب الشحن', `هتسلّم ${num(l.length)} أوردر لمكتب «${esc(of.selectedOptions[0].text)}» والشيت هيتبعت على جروب المكتب.`, 'سلّم', false))) return;
  const r = await act(btn, () => api('/handover', { body: { office_id: of.value, ids: l.map((o) => o.id) } }));
  if (r) { if (!r.sent.ok) toast(r.message, true); HT = 'sheets'; $$('#hTabs [data-v]').forEach((x) => x.classList.toggle('on', x.dataset.v === HT)); }
  reloadTab();
});
async function loadSheets() {
  const rows = await api('/sheets');
  $('#hSheets').innerHTML = `<div class="row-head"><h2>الشيتات</h2></div>` + (rows.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>الشيت</th><th>المكتب</th><th>التاريخ</th><th>المحافظات</th><th>أوردرات</th><th>الإجمالي</th><th>تليجرام</th><th></th></tr></thead><tbody>${rows.map((s) => `<tr>
    <td>${num(s.id)}</td><td translate="no">${esc(s.office)}</td><td>${whenTxt(s.created_at)}<br><small class="muted" translate="no">${esc(s.who)}</small></td><td class="c-addr">${esc(s.govs)}</td><td>${num(s.n)}</td><td>${money(s.total)}</td>
    <td>${s.sent_at ? '<span class="st green">اتبعت</span>' : `<span class="st orange" title="${esc(s.send_error || '')}">متبعتش</span>`}</td><td><a class="link-btn" href="api/sheets/${s.id}/excel">📊 نزّل</a> <button class="link-btn" data-send="${s.id}">✈️ ابعت تاني</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">مفيش شيتات لسه</div>');
}
$('#hSheets').addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) act(b, () => api(`/sheets/${b.dataset.send}/send`, { body: {} })).then(() => reloadTab()); });

// ───── المكاتب ─────
let OFF = null;
async function loadOffices() {
  OFF = await api('/offices');
  $('#ofAdd').classList.toggle('hidden', !OFF.can_edit);
  $('#ofList').innerHTML = OFF.offices.map((o) => { const n = Object.keys(o.prices).length; return `<div class="prod-box ${o.active ? '' : 'off'}"><div class="prod-head"><div><b translate="no">${esc(o.name)}</b> ${o.chat_id ? '<span class="flag">✈️ جروب مربوط</span>' : '<span class="flag warn">مفيش جروب</span>'}
    <div class="muted small-note">الرفض ${num(o.refuse_pct, 1)}% من سعر المحافظة · ${n ? `أسعار ${num(n)} محافظة` : '⚠️ مفيش أسعار'}</div></div><div class="acts">${OFF.can_edit ? `<button class="btn small ghost" data-of="${o.id}">تعديل</button>` : ''}</div></div></div>`; }).join('') || '<div class="empty">مفيش مكاتب شحن لسه</div>';
}
$('#ofList').addEventListener('click', (e) => { const b = e.target.closest('[data-of]'); if (b) officeForm(OFF.offices.find((o) => o.id === Number(b.dataset.of))); });
$('#ofAdd').addEventListener('click', () => officeForm());
function officeForm(o = null) {
  return formLoop({
    title: o ? `تعديل «${o.name}»` : 'مكتب جديد',
    html: `<div class="two"><label>اسم المكتب<input name="name" value="${esc(o?.name || '')}" required autofocus></label><label>نسبة الرفض من سعر المحافظة %<input name="refuse_pct" type="number" min="0" max="100" step="any" value="${o?.refuse_pct ?? 50}" required></label></div>
      <div class="two"><label>سعر واحد لكل الفاضي<input id="ofAll" type="number" min="0" step="any"></label><label>&nbsp;<button type="button" class="btn ghost" id="ofFill">املا الفاضي</button></label></div>
      <div class="of-grid">${OFF.govs.map((g) => `<label>${esc(g)}<input data-gov="${esc(g)}" type="number" min="0" step="any" value="${o?.prices[g] ?? ''}"></label>`).join('')}</div>
      ${o ? `<label class="chk"><input type="checkbox" name="active" ${o.active ? 'checked' : ''}> المكتب شغال</label>` : ''}`,
    onOpen: (f) => $('#ofFill').addEventListener('click', () => $$('[data-gov]', f).forEach((i) => { if (i.value === '') i.value = $('#ofAll').value; })),
    collect: (f) => ({ prices: Object.fromEntries($$('[data-gov]', f).map((i) => [i.dataset.gov, i.value])) }),
  }, (v) => (o ? api('/offices/' + o.id, { method: 'PUT', body: v }) : api('/offices', { body: v }))).then((r) => r && reloadTab());
}
