// ═══════════ تسجيل الأوردر: الفواتير + العملاء ═══════════
let ITAB = 'inv', IMETA = null, IROWS = [];
const IST = { new: ['لم يتم التأكيد', 'orange'], no_answer: ['لا يرد', 'purple'], closed: ['مغلق', 'red'], cancelled: ['لاغي', 'grey'], confirmed: ['تم التأكيد', 'green'], handed: ['اتسلم لمكتب', 'blue'] };
// حالة الأوردر للعرض: موقف الشحن لو عند المكتب، و«اتطبع» لو قيد التحضير
const stOf = (o) => (o.status === 'handed' && o.ship ? [META.ship[o.ship].t, META.ship[o.ship].c] : o.status === 'confirmed' && o.printed_at ? ['🖨 اتطبع — قيد التحضير', 'blue'] : IST[o.status] || [o.status, 'grey']);
// فرع الأوردر (من منتجاته في لوحة الإعلانات)
const HB = { products: '📦 المنتجات', furniture: '🛋 الأثاث', clothes: '👕 الملابس' };
const brFlags = (o) => (o.branches || []).map((b) => `<span class="flag">${HB[b] || esc(b)}</span>`).join('');
const reloadTab = () => Promise.resolve(TABS[curTab].load()).catch((e) => toast(e.message, true));
const waLink = (p) => 'https://wa.me/2' + p;
const whenTxt = (s) => `${new Date(toDate(s)).toLocaleDateString(HX_LOCALE, { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short' })} ${hm(s)}`;
const itemTxt = (l) => [l.title, l.color, l.size].filter(Boolean).join(' · ');

subTabs($('#iTabs'), (v) => { ITAB = v; loadInvoices(); });
let iTimer = null, iSeq = 0;
const later = (fn) => () => { clearTimeout(iTimer); iTimer = setTimeout(() => fn().catch((e) => toast(e.message, true)), 250); };
$('#iSearch').addEventListener('input', later(() => loadInvList()));
$('#cSearch').addEventListener('input', later(() => loadCustomers()));
['#iFrom', '#iTo', '#iBranch', '#iSource', '#iStatus'].forEach((s) => $(s).addEventListener('change', later(() => loadInvList())));
$('#iMore').addEventListener('click', (e) => act(e.currentTarget, () => loadInvList(true)));
$('#iAdd').addEventListener('click', (e) => act(e.currentTarget, async () => { IMETA = await api('/invoice-meta'); invoiceForm(); }));
$('#cAdd').addEventListener('click', () => customerForm());

async function loadInvoices() {
  $('#iInv').classList.toggle('hidden', ITAB !== 'inv');
  $('#iCust').classList.toggle('hidden', ITAB !== 'cust');
  IMETA = await api('/invoice-meta');
  await (ITAB === 'inv' ? loadInvList() : loadCustomers());
}
async function loadInvList(more = false) {
  const seq = ++iSeq;
  const p = new URLSearchParams({ q: $('#iSearch').value.trim(), from: $('#iFrom').value, to: $('#iTo').value, branch: $('#iBranch').value, source: $('#iSource').value, status: $('#iStatus').value, offset: more ? IROWS.length : 0 });
  const r = await api('/invoices?' + p);
  if (seq !== iSeq) return; // بحث أحدث سبقه
  IROWS = more ? [...IROWS, ...r.rows] : r.rows;
  const T = r.totals;
  $('#iTotals').innerHTML = `
    <div class="stat"><div class="k">الفواتير</div><div class="v">${num(T.ok)}</div><div class="s">لاغي ${num(T.cancelled)}</div></div>
    <div class="stat"><div class="k">إجمالي القيمة</div><div class="v">${money(T.total)}</div></div>
    <div class="stat"><div class="k">السيستم (Shopify)</div><div class="v">${num(T.shopify)}</div></div>`;
  $('#iList').innerHTML = IROWS.map((o) => {
    const [t, c] = stOf(o);
    return `<div class="oc ${o.status === 'new' ? 'res' : 'c-' + c}" data-inv="${o.id}" role="button" tabindex="0">
      <div class="oc-top"><b class="num" dir="ltr">${o.code}</b><span class="st ${c}">${t}</span>${o.source === 'shopify' ? `<span class="flag" dir="ltr">🛒 ${esc(o.shopify_name)}</span>` : ''}${brFlags(o)}<span class="ago">${whenTxt(o.created_at)}</span></div>
      <div class="oc-cust"><span class="nm" translate="no">${esc(o.name)}</span><span class="amt">${money(o.total)}</span></div>
      <div class="oc-sub"><span dir="ltr">${esc(o.phone || '—')}</span> · ${esc(o.gov || '⚠️ المحافظة ناقصة')} · <span translate="no">${esc(o.address || '')}</span></div>
      <div class="oc-items" translate="no">${o.items.map((l) => `<span>${esc(itemTxt(l))} × ${num(l.qty)}</span>`).join('')}</div>
      ${o.items.some((l) => !l.product_id) ? '<div class="oc-report bad">⚠️ فيه صنف مش مربوط بالمخزون</div>' : ''}
      <div class="oc-sub">سجّلها: ${o.source === 'shopify' ? 'السيستم (Shopify)' : esc(o.who)}</div></div>`;
  }).join('') || '<div class="empty">مفيش فواتير</div>';
  $('#iMore').classList.toggle('hidden', IROWS.length >= T.n);
}
const openInv = (e) => { const c = e.target.closest('[data-inv]'); if (c) invoiceView(Number(c.dataset.inv)).catch((er) => toast(er.message, true)); };
$('#iList').addEventListener('click', openInv);
$('#iList').addEventListener('keydown', (e) => { if (e.key === 'Enter') openInv(e); });

async function invoiceView(id) {
  const o = await api('/invoices/' + id);
  const [t, c] = stOf(o);
  const row = (k, v) => (v ? `<div class="od-item"><span>${k}</span><b>${v}</b></div>` : '');
  view(`فاتورة ${o.code}`, `
    <div class="od-sec"><h4><span>العميل</span><span class="st ${c}">${t}</span></h4>
      <dl class="od-kv"><dt>الاسم</dt><dd translate="no">${esc(o.name)}</dd><dt>الرقم</dt><dd dir="ltr" class="lt">${esc([o.phone, o.phone2].filter(Boolean).join(' / ') || '—')}</dd><dt>المحافظة</dt><dd>${esc(o.gov || '—')}</dd><dt>العنوان</dt><dd translate="no">${esc(o.address || '—')}</dd>${o.note ? `<dt>ملاحظة</dt><dd translate="no">${esc(o.note)}</dd>` : ''}</dl>
      ${o.phone ? `<div class="od-call"><a class="btn ghost" href="tel:${esc(o.phone)}">📞 اتصال</a><a class="btn ghost wa" href="${waLink(esc(o.phone))}" target="_blank" rel="noopener">💬 واتساب</a></div>` : ''}</div>
    <div class="od-sec"><h4>الأصناف</h4>${o.items.map((l) => `<div class="od-item"><span translate="no">${esc(l.title)}<small>${esc([l.color, l.size].filter(Boolean).join(' · '))}</small></span><span>${num(l.qty)} × ${num(l.price, 2)} = <b>${money(l.qty * l.price)}</b></span></div>${l.product_id ? '' : '<div class="oc-report bad">⚠️ الصنف مش مربوط بالمخزون — دوس «تعديل» واختار المنتج</div>'}`).join('')}</div>
    <div class="od-sec"><h4>الحساب</h4>${row('الأصناف', money(o.subtotal))}${row('مصاريف الشحن', o.shipping && money(o.shipping))}${row('مصاريف إضافية', o.extra && money(o.extra))}${row('خصم', o.discount && '−' + money(o.discount))}${row('الإجمالي', money(o.total))}${o.prepaid ? '<div class="oc-report">💳 مدفوع أونلاين على Shopify</div>' : ''}</div>
    <div class="od-sec"><h4>السجل</h4><ul class="tl">${o.events.map((e) => `<li><span class="who">${esc(e.who)}</span> <span class="when">${whenTxt(e.created_at)}</span><div class="txt">${esc(e.text)}</div></li>`).join('')}</ul></div>
    <div class="actions">${o.can_edit ? '<button class="btn primary" id="ivEdit">تعديل</button>' : ''}${o.can_cancel ? '<button class="btn ghost danger-txt" id="ivCancel">إلغاء الفاتورة</button>' : ''}${o.status === 'handed' && !o.ship && !o.settlement_id && can('handover') ? '<button class="btn ghost" id="ivBack">↩️ رجّعه من مكتب الشحن</button>' : ''}</div>`);
  $('#ivBack')?.addEventListener('click', (e) => act(e.currentTarget, () => api(`/handover/${o.id}/undo`, { body: {} })).then((r) => { if (r) { $('#view').close(); reloadTab(); } }));
  $('#ivEdit')?.addEventListener('click', () => { $('#view').close(); editInvoice(o.id); });
  $('#ivCancel')?.addEventListener('click', () => { $('#view').close(); formLoop({
    title: `إلغاء الفاتورة ${o.code}`, ok: 'الغي الفاتورة', danger: true, html: '<label>سبب الإلغاء<input name="reason" required autofocus></label>',
  }, (v) => api(`/invoices/${o.id}/cancel`, { body: v })).then((r) => r && reloadTab()); });
}
// بيانات الفاتورة والمنتجات طازة من السيرفر قبل التعديل
const editInvoice = (id, btn) => act(btn, async () => { const [m, o] = await Promise.all([api('/invoice-meta'), api('/invoices/' + id)]); IMETA = m; invoiceForm(o); });

// ───── فورم الفاتورة ─────
const custFields = (c = {}) => `<div class="two"><label>اسم العميل<input name="name" value="${esc(c.name || '')}" required></label>
    <label>المحافظة<select name="gov" required><option value="">اختار المحافظة</option>${IMETA.govs.map((g) => `<option value="${esc(g)}" ${g === c.gov ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label></div>
  <div class="two"><label>رقم الموبايل<input name="phone" type="tel" dir="ltr" value="${esc(c.phone || '')}" required></label><label>رقم تاني<input name="phone2" type="tel" dir="ltr" value="${esc(c.phone2 || '')}"></label></div>
  <label>العنوان<textarea name="address" rows="2" required>${esc(c.address || '')}</textarea></label>`;

function invLine(l = {}) {
  const loose = l.title && !l.product_id; // صنف Shopify مش مربوط
  return `<div class="iv-line" ${loose ? `data-keep="${l.id}"` : ''}>
    <select class="il-p" aria-label="المنتج"><option value="">${loose ? '⚠️ ' + esc(l.title) : 'اختار المنتج'}</option>${IMETA.products.filter((p) => p.active || p.id === l.product_id).map((p) => `<option value="${p.id}" ${p.id === l.product_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <select class="il-c" aria-label="اللون" data-v="${esc(l.color || '')}"></select><select class="il-s" aria-label="المقاس" data-v="${esc(l.size || '')}"></select>
    <input class="il-q" type="number" min="1" step="1" aria-label="الكمية" placeholder="الكمية" value="${l.qty || 1}"><input class="il-pr" type="number" min="0" step="any" aria-label="السعر" placeholder="السعر" value="${l.price ?? ''}">
    <button type="button" class="icon-btn il-x" title="شيل السطر"><svg class="ic"><use href="#i-x"/></svg></button><small class="il-av muted"></small></div>`;
}
function wireInvLine(el, changed) {
  const prod = () => IMETA.products.find((p) => p.id === Number($('.il-p', el).value));
  const c = $('.il-c', el), s = $('.il-s', el), av = $('.il-av', el);
  const avail = () => {
    const p = prod();
    if (!p) { av.textContent = ''; return; }
    const n = p.stock[`${c.value}|${s.value}`] || 0;
    av.textContent = `المتاح ${num(n)}`;
    av.classList.toggle('t-red', n < (Number($('.il-q', el).value) || 1));
  };
  const fill = () => {
    const p = prod();
    c.innerHTML = optList(p?.colors || []); s.innerHTML = optList(p?.sizes || []);
    if (c.dataset.v) { c.value = c.dataset.v; c.dataset.v = ''; }
    if (s.dataset.v) { s.value = s.dataset.v; s.dataset.v = ''; }
  };
  fill(); avail();
  $('.il-p', el).addEventListener('change', () => { fill(); const p = prod(); if (p) $('.il-pr', el).value = p.sale_price || ''; avail(); changed(); });
  c.addEventListener('change', avail); s.addEventListener('change', avail); $('.il-q', el).addEventListener('input', avail);
  $('.il-x', el).addEventListener('click', () => { if ($$('.iv-line').length > 1) { el.remove(); changed(); } });
}
function invoiceForm(o = null) {
  // أزرار الحالة جوه التعديل: بتحفظ التعديل (لو فيه) وبعدين تغيّر الحالة
  const acts = !!o && can('confirm') && ['new', 'no_answer', 'closed'].includes(o.status);
  let pend = null, start = '';
  const collect = (f) => ({
    customer: { id: cust?.id, ...Object.fromEntries(['name', 'phone', 'phone2', 'gov', 'address'].map((k) => [k, f.elements[k].value])) },
    items: $$('.iv-line', f).map((l) => ({ product_id: $('.il-p', l).value, keep: l.dataset.keep, color: $('.il-c', l).value, size: $('.il-s', l).value, qty: $('.il-q', l).value, price: $('.il-pr', l).value })),
  });
  const snap = (f) => JSON.stringify([collect(f), ...['shipping', 'discount', 'extra', 'note'].map((k) => f.elements[k].value)]);
  const setTo = (to, note) => api(`/confirm/${o.id}/status`, { body: { to, note, was: o.status, was_at: o.status_at } });
  let cust = o ? { id: o.customer_id } : null;
  return formLoop({
    title: o ? `تعديل فاتورة ${o.code}` : 'فاتورة جديدة', ok: o ? 'حفظ' : 'سجّل الفاتورة',
    html: `${o ? '' : `<div class="iv-find"><div class="search"><svg class="ic"><use href="#i-search"/></svg><input id="ivQ" type="search" autocomplete="off" autofocus placeholder="دوّر على العميل بالاسم أو الرقم…"></div><button type="button" class="btn ghost" id="ivNew">➕ إضافة عميل</button></div><div id="ivRes" class="iv-res"></div>`}
      <div id="ivCust" class="${o ? '' : 'hidden'}"><div id="ivWarn"></div>${custFields(o || {})}</div>
      <h4 class="iv-h">الأصناف</h4><div id="ivLines">${(o?.items || [{}]).map(invLine).join('')}</div>
      <button type="button" class="btn small ghost" id="ivMore">+ صنف كمان</button>
      <div class="iv-money"><label>مصاريف الشحن<input name="shipping" type="number" min="0" step="any" value="${o?.shipping || ''}" placeholder="0"></label><label>خصم<input name="discount" type="number" min="0" step="any" value="${o?.discount || ''}" placeholder="0"></label><label>مصاريف إضافية<input name="extra" type="number" min="0" step="any" value="${o?.extra || ''}" placeholder="0"></label></div>
      <div class="b-total" id="ivTotal"></div><label>ملاحظة<input name="note" value="${esc(o?.note || '')}"></label>
      ${acts ? `<div class="od-sec iv-acts"><h4>حالة الأوردر <span class="st ${stOf(o)[1]}">${stOf(o)[0]}</span></h4><label>ملاحظة المتابعة / سبب الإلغاء<input name="staff" maxlength="300" placeholder="${esc(o.staff_note || '')}"></label>
        <div class="oc-acts">${[['confirmed', '✅ تم التأكيد', 'ok'], ['no_answer', '📵 لا يرد', 'warn'], ['closed', '🔒 مغلق', 'ghost'], ['cancelled', '🚫 لاغي', 'ghost danger-txt']].map(([k, t, c]) => `<button type="button" class="btn ${c}" data-ivact="${k}">${t}</button>`).join('')}</div></div>` : ''}`,
    onOpen: (f) => {
      const total = () => {
        const sub = $$('.iv-line', f).reduce((a, l) => a + (Number($('.il-q', l).value) || 0) * (Number($('.il-pr', l).value) || 0), 0);
        const n = (k) => Number(f.elements[k].value) || 0;
        $('#ivTotal').textContent = `الإجمالي: ${num(sub + n('shipping') + n('extra') - n('discount'), 2)} ج`;
      };
      $$('.iv-line', f).forEach((l) => wireInvLine(l, total));
      f.oninput = total; total();
      $('#ivMore').addEventListener('click', () => { $('#ivLines').insertAdjacentHTML('beforeend', invLine()); wireInvLine($$('.iv-line', f).pop(), total); });
      start = snap(f);
      if (acts) $('.iv-acts', f).addEventListener('click', async (e) => {
        const b = e.target.closest('[data-ivact]'); if (!b) return;
        const to = b.dataset.ivact, note = f.elements.staff.value.trim();
        $('#dlgErr').textContent = '';
        if (to === 'cancelled' && !note) { $('#dlgErr').textContent = 'اكتب سبب الإلغاء'; f.elements.staff.focus(); return; }
        if (snap(f) !== start) { pend = to; f.requestSubmit($('#dlgOk')); return; }
        $$('[data-ivact]', f).forEach((x) => { x.disabled = true; });
        try { const r = await setTo(to, note); $('#dlg').close(); toast(r.message); reloadTab(); }
        catch (er) { $('#dlgErr').textContent = er.message; $$('[data-ivact]', f).forEach((x) => { x.disabled = false; }); }
      });
      // «حفظ» العادي = من غير تغيير حالة
      $('#dlgOk').addEventListener('click', () => { pend = null; }, { signal: closing() });
      if (o) return;
      const pick = (c) => {
        cust = c.id ? { id: c.id } : {};
        for (const k of ['name', 'phone', 'phone2', 'gov', 'address']) f.elements[k].value = c[k] || '';
        $('#ivWarn').innerHTML = c.open ? `<div class="dup-warn">⚠️ العميل ده عنده أوردر مفتوح ${esc(c.open_code)}</div>` : '';
        $('#ivCust').classList.remove('hidden'); $('#ivRes').innerHTML = ''; $('#dlgErr').textContent = '';
      };
      let t = null, seq = 0, found = [];
      const q = $('#ivQ');
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
      q.addEventListener('input', () => {
        clearTimeout(t); const my = ++seq, v = q.value.trim();
        if (v.length < 2) { $('#ivRes').innerHTML = ''; return; }
        t = setTimeout(async () => {
          try { const r = await api('/customers?limit=8&q=' + encodeURIComponent(v)); if (my !== seq) return; found = r; } catch (e) { $('#dlgErr').textContent = e.message; return; }
          $('#ivRes').innerHTML = found.map((c, i) => `<button type="button" data-i="${i}"><b translate="no">${esc(c.name)}</b> <span dir="ltr">${esc(c.phone || '')}</span> <small class="muted">${esc(c.gov || '')} · ${num(c.orders)} فاتورة</small></button>`).join('') || '<div class="muted small-note">العميل مش موجود — دوس «إضافة عميل»</div>';
        }, 250);
      });
      $('#ivRes').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) pick(found[Number(b.dataset.i)]); });
      $('#ivNew').addEventListener('click', () => {
        const v = q.value.trim(), isNum = /^[\d٠-٩+\s]+$/.test(v);
        seq++; pick(isNum ? { phone: v } : { name: v }); f.elements[isNum || !v ? 'name' : 'phone'].focus();
      });
      // الحقول مخفية = required بيوقف الحفظ من غير رسالة
      $('#dlgOk').addEventListener('click', (e) => { if (!cust && $('#ivCust')) { e.preventDefault(); $('#dlgErr').textContent = 'اختار العميل أو دوس «إضافة عميل»'; } }, { signal: closing() });
    },
    collect,
  }, async (v) => {
    if (!o) return api('/invoices', { body: v });
    const f = $('#dlgForm'), now = snap(f), note = (v.staff || '').trim();
    let r = { message: 'اتحفظ ✅' };
    if (now !== start) { r = await api('/invoices/' + o.id, { method: 'PUT', body: v }); start = now; }
    if (pend) return setTo(pend, note);
    if (note) await api(`/confirm/${o.id}/note`, { body: { note } });
    return r;
  }).then((r) => r && reloadTab());
}
// إشارة بتتقفل مع قفل النافذة (علشان الـ listeners متتكررش)
function closing() { const a = new AbortController(); $('#dlg').addEventListener('close', () => a.abort(), { once: true }); return a.signal; }

// ───── العملاء ─────
let CUSTS = [];
async function loadCustomers() {
  const seq = ++iSeq;
  const r = await api('/customers?limit=100&q=' + encodeURIComponent($('#cSearch').value.trim()));
  if (seq !== iSeq) return;
  CUSTS = r;
  $('#cList').innerHTML = r.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>الاسم</th><th>الرقم</th><th>المحافظة</th><th>العنوان</th><th>الفواتير</th><th></th></tr></thead><tbody>${r.map((c) => `<tr>
    <td translate="no"><b>${esc(c.name)}</b></td><td dir="ltr">${esc([c.phone, c.phone2].filter(Boolean).join(' / ') || '—')}</td><td>${esc(c.gov || '—')}</td><td translate="no" class="c-addr">${esc(c.address || '—')}</td><td>${num(c.orders)}</td><td><button class="link-btn" data-cedit="${c.id}">تعديل</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">مفيش عملاء</div>';
}
$('#cList').addEventListener('click', (e) => { const b = e.target.closest('[data-cedit]'); if (b) customerForm(CUSTS.find((c) => c.id === Number(b.dataset.cedit))); });
function customerForm(c = null) {
  return formLoop({ title: c ? `تعديل «${c.name}»` : 'إضافة عميل', html: custFields(c || {}) },
    (v) => (c ? api('/customers/' + c.id, { method: 'PUT', body: v }) : api('/customers', { body: v }))).then((r) => r && loadCustomers());
}
