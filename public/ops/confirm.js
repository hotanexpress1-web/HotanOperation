// ═══════════ تأكيد الأوردرات ═══════════
let KV = 'queue', KROWS = [], kWa = false, kN = 0, kSeq = 0, kTimer = null; const KG = new Set(), KSEL = new Set();
const KVIEWS = [['queue', 'لم يتم التأكيد'], ['no_answer', 'لا يرد'], ['closed', 'مغلق'], ['cancelled', 'لاغي'], ['confirmed', 'تم التأكيد']];
$('#kViews').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { KV = b.dataset.v; loadConfirm().catch((er) => toast(er.message, true)); } });
$('#kSearch').addEventListener('input', () => { clearTimeout(kTimer); kTimer = setTimeout(() => loadConfirm().catch((e) => toast(e.message, true)), 250); });
$('#kBranch').addEventListener('change', () => loadConfirm().catch((e) => toast(e.message, true)));
$('#kMore').addEventListener('click', (e) => act(e.currentTarget, () => loadConfirm(true)));
// الأوردرات الجديدة واللي ميعادها جه تظهر لوحدها (لو الموظف مش فاتح نافذة ومش نازل تحت)
setInterval(() => { if (curTab === 'confirm' && ME && !document.hidden && !$('dialog[open]') && !document.activeElement?.matches('.gov-add') && KROWS.length <= 60) loadConfirm().catch(() => {}); }, 60000);

async function loadConfirm(more = false) {
  const seq = ++kSeq, gov = [...KG].join(',');
  const r = await api('/confirm?' + new URLSearchParams({ view: KV, branch: $('#kBranch').value, gov, q: $('#kSearch').value.trim(), offset: more ? KROWS.length : 0 }));
  if (seq !== kSeq) return;
  kWa = r.wa_ready;
  $('#kWaBad').classList.toggle('hidden', !r.wa_link || r.wa_link.ok); $('#kWaBad').textContent = r.wa_link && !r.wa_link.ok ? `⚠️ ردود الواتساب مش بتوصل: ${r.wa_link.msg}` : '';
  KROWS = more ? [...KROWS, ...r.rows.filter((x) => !KROWS.some((y) => y.id === x.id))] : r.rows;
  $('#kHint').textContent = `«لا يرد» و«مغلق» بيرجعوا هنا بعد ${num(r.recall_hours, 1)} ساعة`;
  $('#kViews').innerHTML = KVIEWS.map(([k, t]) => `<button data-v="${k}" class="${k === KV ? 'on' : ''}">${t} <i>${num(r.counts[k])}</i></button>`).join('');
  govChips($('#kGovs'), r.govs, KG, loadConfirm);
  $('#kList').innerHTML = KROWS.map(confirmCard).join('') || '<div class="empty">مفيش أوردرات هنا</div>';
  kN = r.counts[KV];
  $('#kMore').classList.toggle('hidden', KROWS.length >= kN);
  // اللي اختفى من القايمة (اتأكد / فلتر تاني) ميفضلش متعلّم عليه من غير ما يبان
  for (const id of KSEL) if (!KROWS.some((o) => o.id === id && canAsk(o))) KSEL.delete(id);
  $('#kLeft').textContent = r.wa_left ? `📲 لسه ${num(r.wa_left)} في الطريق` : ''; $('#kStop').classList.toggle('hidden', !r.wa_left);
  paintSel();
}
// ينفع يتبعتله طلب تأكيد: لسه مفتوح وليه رقم ومردش قبل كده
const canAsk = (o) => kWa && ['new', 'no_answer', 'closed'].includes(o.status) && !!o.phone && !(o.wa?.kind === 'confirm' && o.wa.answer);
function paintSel() {
  const can = KROWS.filter(canAsk);
  $('#kBulk').classList.toggle('hidden', !can.length && $('#kStop').classList.contains('hidden'));
  $$('#kList .kc-sel').forEach((c) => { c.checked = KSEL.has(Number(c.closest('[data-id]').dataset.id)); });
  $('#kSelN').textContent = KSEL.size ? `${num(KSEL.size)} مختار` : '';
  $('#kSend').disabled = !KSEL.size;
  $('#kAll').textContent = can.length && KSEL.size >= can.length && KROWS.length >= kN ? '✖️ شيل الاختيار' : '☑️ اختار الكل';
}
$('#kList').addEventListener('change', (e) => { const c = e.target.closest('.kc-sel'); if (!c) return; const id = Number(c.closest('[data-id]').dataset.id); if (c.checked) KSEL.add(id); else KSEL.delete(id); paintSel(); });
$('#kAll').addEventListener('click', (e) => act(e.currentTarget, async () => {
  // «الكل» = كل اللي في الفلتر، مش اللي ظاهر بس (لحد 500)
  while (KROWS.length < kN && KROWS.length < 500) { const n = KROWS.length; await loadConfirm(true); if (KROWS.length === n) break; }
  const can = KROWS.filter(canAsk).slice(0, 500), all = can.every((o) => KSEL.has(o.id));
  KSEL.clear(); if (!all) can.forEach((o) => KSEL.add(o.id));
  paintSel();
}));
$('#kSend').addEventListener('click', async (e) => {
  const btn = e.currentTarget, ids = [...KSEL], min = Math.max(1, Math.round(ids.length * 12 / 60));
  if (!(await confirmBox('رسالة تأكيد جماعية', `هتتبعت رسالة تأكيد على واتساب لـ ${num(ids.length)} أوردر، واحدة واحدة في حوالي ${num(min)} دقيقة. اللي اتبعتله في آخر 24 ساعة مش هيتبعتله تاني.`, 'ابعت', false))) return;
  const r = await act(btn, () => api('/confirm-whatsapp', { body: { ids } }));
  if (r) KSEL.clear();
  loadConfirm().catch((er) => toast(er.message, true));
});
$('#kStop').addEventListener('click', (e) => act(e.currentTarget, () => api('/confirm-whatsapp/stop', { body: {} })).then(() => loadConfirm()).catch(() => {}));
// حالة رسالة الواتساب للعميل
function waFlag(w) {
  if (!w) return '';
  if (w.answer) return `<span class="flag ${w.answer === 'yes' ? 'wa-ok' : 'warn'}">💬 العميل ${w.answer === 'yes' ? 'أكد' : 'لغى'} ${whenTxt(w.answer_at)}</span>`;
  if (w.status === 'failed') return `<span class="flag warn" title="${esc(w.error || '')}">📲 الرسالة متبعتتش</span>`;
  if (w.status !== 'sent') return '<span class="flag">📲 بتتبعت…</span>';
  return `<span class="flag">📲 ${{ delivered: 'وصلت', read: 'اتقرت' }[w.delivery] || 'اتبعتت'}${w.kind === 'confirm' ? ' — مستني الرد' : ''}</span>`;
}
function confirmCard(o) {
  const [t, c] = stOf(o);
  const open = ['new', 'no_answer', 'closed'].includes(o.status) || !!o.cs_back;
  const b = (a, txt, cls = 'ghost') => `<button class="btn small ${cls}" data-act="${a}">${txt}</button>`;
  return `<div class="oc kc ${open ? 'res' : 'c-' + c}" data-id="${o.id}">
    <div class="oc-top">${canAsk(o) ? `<input type="checkbox" class="kc-sel" aria-label="اختار ${o.code}" ${KSEL.has(o.id) ? 'checked' : ''}>` : ''}<b class="num" dir="ltr">${o.code}</b><span class="st ${c}">${t}</span>${o.tries ? `<span class="flag warn">${num(o.tries)} محاولة</span>` : ''}${o.source === 'shopify' ? `<span class="flag" dir="ltr">🛒 ${esc(o.shopify_name)}</span>` : ''}${brFlags(o)}${waFlag(o.wa)}<span class="ago">${whenTxt(o.created_at)}</span></div>
    ${o.cs_back ? `<div class="oc-report">🚚 الأوردر عند مكتب الشحن والعميل «${t}» — كلّمه تاني${o.cs_state ? ` · آخر محاولة «${IST[o.cs_state][0]}» ${whenTxt(o.cs_at)}` : ''}</div>` : ''}
    ${o.wa_flag ? `<div class="oc-report bad">⚠️ <span>${esc(o.wa_flag)}</span></div>` : ''}
    ${o.shopify_cancelled && o.status === 'confirmed' ? '<div class="oc-report bad">⚠️ اتلغى على Shopify بعد التأكيد</div>' : ''}
    <div class="oc-cust"><span class="nm" translate="no">${esc(o.name)}</span><span class="amt">${money(o.total)}${o.prepaid ? ' <small>💳 مدفوع</small>' : ''}</span></div>
    <div class="kc-addr"><b>${esc(o.gov || '⚠️ المحافظة ناقصة')}</b> · <span translate="no">${esc(o.address || 'مفيش عنوان')}</span></div>
    ${o.phone ? `<div class="oc-acts"><a class="btn small ghost" href="tel:${esc(o.phone)}">📞 <span dir="ltr">${esc(o.phone)}</span></a><a class="btn small ghost wa" href="${waLink(esc(o.phone))}" target="_blank" rel="noopener">💬 واتساب</a></div>` : '<div class="oc-report bad">⚠️ مفيش رقم</div>'}
    <div class="oc-items" translate="no">${o.items.map((l) => `<span>${l.product_id ? '' : '⚠️ '}${esc(itemTxt(l))} × ${num(l.qty)}</span>`).join('')}</div>
    ${o.note ? `<div class="oc-report" translate="no">${esc(o.note)}</div>` : ''}${o.staff_note ? `<div class="oc-report bosta">📝 <span translate="no">${esc(o.staff_note)}</span></div>` : ''}
    ${o.by ? `<div class="oc-sub">«${t}» · <span translate="no">${esc(o.by)}</span> · ${whenTxt(o.status_at)}</div>` : ''}
    <div class="oc-acts">${open ? b('confirmed', '✅ تم التأكيد', 'ok') + b('no_answer', '📵 لا يرد', 'warn') + b('closed', '🔒 مغلق') + b('cancelled', '🚫 لاغي', 'ghost danger-txt') : ''}${o.can_undo ? b('new', '↩️ ارجع في التأكيد', 'warn') : ''}${o.status === 'cancelled' ? b('new', '↩️ رجّع الأوردر', 'warn') : ''}</div>
    <div class="oc-acts">${open && !o.cs_back ? b('edit', '✏️ تعديل') : ''}${open && !o.cs_back && o.phone && kWa ? b('wa', '📲 ابعت تأكيد واتساب') : ''}${b('note', '📝 ملاحظة')}${b('view', '🧾 التفاصيل')}</div></div>`;
}
$('#kList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const o = KROWS.find((x) => x.id === Number(b.closest('[data-id]').dataset.id)), a = b.dataset.act;
  const send = (body = {}) => api(`/confirm/${o.id}/status`, { body: { to: a, was: o.status, was_at: o.cs_back ? o.cs_at : o.status_at, ...body } });
  // حتى لو اترفض (حد تاني سبقه) القايمة بتتحدث
  const done = () => loadConfirm().catch((er) => toast(er.message, true));
  if (a === 'edit') return void editInvoice(o.id, b);
  if (a === 'view') return void invoiceView(o.id).catch((er) => toast(er.message, true));
  if (a === 'wa') return void act(b, () => api(`/confirm/${o.id}/whatsapp`, { body: {} })).then(done);
  if (a === 'note') return void formLoop({ title: `ملاحظة على ${o.code}`, html: `<label>الملاحظة<textarea name="note" rows="3" maxlength="300" required autofocus>${esc(o.staff_note || '')}</textarea></label>` }, (v) => api(`/confirm/${o.id}/note`, { body: v })).then((r) => r && done());
  if (a === 'cancelled') return void formLoop({ title: `إلغاء ${o.code}`, ok: 'الغي الأوردر', danger: true, html: '<label>سبب الإلغاء<input name="note" required autofocus></label>' }, (v) => send(v)).then(done);
  if (o.status === 'confirmed' && !(await confirmBox('ارجع في التأكيد', `الأوردر ${o.code} هيرجع «لم يتم التأكيد» والقطع هترجع المخزون.`, 'رجّعه'))) return;
  const card = b.closest('.kc'); $$('button', card).forEach((x) => { x.disabled = true; });
  await act(b, () => send()); done();
});
