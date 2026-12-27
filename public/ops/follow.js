// ═══════════ متابعة الشحن ═══════════
let FV = 'open', FROWS = [], fSeq = 0, fTimer = null;
const FVIEWS = [['open', 'مفتوح'], ['cs', 'عند خدمة العملاء'], ['final', 'مستني التقفيل'], ['settled', 'اتقفل']];
const fGo = () => loadFollow().catch((e) => toast(e.message, true));
$('#fViews').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { FV = b.dataset.v; fGo(); } });
['#fShip', '#fOffice', '#fGov', '#fEmp'].forEach((s) => $(s).addEventListener('change', fGo));
$('#fSearch').addEventListener('input', () => { clearTimeout(fTimer); fTimer = setTimeout(fGo, 250); });
$('#fMore').addEventListener('click', (e) => act(e.currentTarget, () => loadFollow(true)));
const shipOpts = (cur) => Object.entries(META.ship).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.t}</option>`).join('');
let FASG = null;
async function loadFollow(more = false) {
  const seq = ++fSeq;
  $$('.js-assign').forEach((x) => x.classList.toggle('hidden', !isAdmin()));
  if (!IMETA?.govs) IMETA = { ...(await api('/offices')), products: [] };
  if (isAdmin() && !FASG) { FASG = await api('/follow-assign'); }
  if (!$('#fShip').options.length) $('#fShip').innerHTML = `<option value="">كل المواقف</option><option value="none">من غير موقف</option>${shipOpts()}`;
  if (!$('#fGov').options.length) $('#fGov').innerHTML = `<option value="">كل المحافظات</option>${IMETA.govs.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}`;
  if (FASG) keepSel($('#fEmp'), '<option value="">كل الموظفين</option>' + FASG.users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join(''));
  const r = await api('/follow?' + new URLSearchParams({ view: FV, ship: $('#fShip').value, office_id: $('#fOffice').value, gov: $('#fGov').value, employee: $('#fEmp').value, q: $('#fSearch').value.trim(), offset: more ? FROWS.length : 0 }));
  if (seq !== fSeq) return;
  FROWS = more ? [...FROWS, ...r.rows.filter((x) => !FROWS.some((y) => y.id === x.id))] : r.rows;
  keepSel($('#fOffice'), officeOpts(r.offices, 'كل المكاتب'));
  $('#fViews').innerHTML = FVIEWS.map(([k, t]) => `<button data-v="${k}" class="${k === FV ? 'on' : ''}">${t} <i>${num(r.counts[k])}</i></button>`).join('');
  $('#fList').innerHTML = FROWS.map((o) => {
    const [t, c] = stOf(o);
    return `<div class="oc kc c-${c}" data-id="${o.id}"><div class="oc-top"><b class="num" dir="ltr">${o.code}</b><span class="st ${c}">${o.ship ? t : 'من غير موقف'}</span><span class="ago">اتسلم ${whenTxt(o.handed_at)}</span></div>
      ${o.wa_flag ? `<div class="oc-report bad">⚠️ ${esc(o.wa_flag)}</div>` : ''}
      ${o.shopify_cancelled ? '<div class="oc-report bad">⚠️ اتلغى على Shopify</div>' : ''}
      <div class="oc-cust"><span class="nm" translate="no">${esc(o.name)}</span><span class="amt">${money(o.prepaid ? 0 : o.total)}${o.prepaid ? ' <small>💳 مدفوع</small>' : ''}</span></div>
      <div class="kc-addr"><b>${esc(o.gov || '—')}</b> · <span translate="no">${esc(o.address || '')}</span></div><div class="oc-sub">🏢 <span translate="no">${esc(o.office)}</span> · شيت ${num(o.sheet_id)}</div>
      <div class="oc-acts"><a class="btn small ghost" href="tel:${esc(o.phone)}">📞 <span dir="ltr">${esc(o.phone)}</span></a><a class="btn small ghost wa" href="${waLink(esc(o.phone))}" target="_blank" rel="noopener">💬 واتساب</a></div>
      <div class="oc-items" translate="no">${o.items.map((l) => `<span>${esc(itemTxt(l))} × ${num(l.qty)}</span>`).join('')}</div>
      ${o.ship === 'partial' ? `<div class="oc-report">استلم ${num(o.ship_qty)} قطعة · ${money(o.ship_amount)}</div>` : ''}${o.ship_note ? `<div class="oc-report">📝 <span translate="no">${esc(o.ship_note)}</span></div>` : ''}
      ${o.by ? `<div class="oc-sub"><span translate="no">${esc(o.by)}</span> · ${whenTxt(o.ship_at)}</div>` : ''}
      <div class="oc-acts">${o.settlement_id ? '<span class="flag">✅ اتقفل مع المكتب</span>' : `<button class="btn small primary" data-act="ship">${o.ship ? 'غيّر الموقف' : 'حط موقف'}</button>`}<button class="btn small ghost" data-act="view">🧾 التفاصيل</button></div></div>`;
  }).join('') || '<div class="empty">مفيش أوردرات هنا</div>';
  $('#fMore').classList.toggle('hidden', FROWS.length >= r.total);
}
$('#fList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const o = FROWS.find((x) => x.id === Number(b.closest('[data-id]').dataset.id));
  if (b.dataset.act === 'view') return void invoiceView(o.id).catch((er) => toast(er.message, true));
  shipForm(o, '/follow/' + o.id).then(fGo);
});
// نافذة الموقف (المتابعة + التقفيل)
function shipForm(o, url) {
  const n = o.items.reduce((a, l) => a + l.qty, 0), cod = o.prepaid ? 0 : o.total;
  return formLoop({
    title: `موقف ${o.code}`,
    html: `<label>الموقف<select name="to" required><option value="">اختار الموقف</option>${shipOpts(o.ship)}</select></label>
      <div class="two"><label class="js-q">القطع اللي استلمها <small class="muted">(من ${num(n)})</small><input name="qty" type="number" min="1" max="${n - 1}" step="1" value="${o.ship === 'partial' ? o.ship_qty : ''}"></label>
      <label class="js-a">المبلغ اللي اتحصّل<input name="amount" type="number" min="0" step="any" value="${o.ship_amount ?? ''}" placeholder="${cod}"></label></div>
      <label>ملاحظة<input name="note" maxlength="300" value="${esc(o.ship_note || '')}"></label><p class="hint js-h"></p>`,
    onOpen: (f) => {
      const paint = () => { const v = f.to.value; $('.js-q', f).classList.toggle('hidden', v !== 'partial'); $('.js-a', f).classList.toggle('hidden', !['partial', 'delivered'].includes(v)); f.qty.disabled = v !== 'partial'; f.amount.required = v === 'partial';
        $('.js-h', f).textContent = META.ship[v]?.back && url.startsWith('/follow') ? 'هيرجع لخدمة العملاء في «تأكيد الأوردرات».' : v === 'delivered' ? 'لو المبلغ فاضي = إجمالي الأوردر.' : ''; };
      f.to.addEventListener('change', paint); paint();
    },
  }, (v) => api(url, { body: { ...v, amount: ['partial', 'delivered'].includes(v.to) ? v.amount : '', was: o.ship, was_at: o.ship_at } }));
}
$('#fAssign').addEventListener('click', (e) => act(e.currentTarget, async () => {
  FASG = await api('/follow-assign');
  formLoop({
    title: 'توزيع المحافظات', html: `<p class="hint">كل موظف بيشوف محافظاته بس. التوزيع بيفضل زي ما هو لحد ما تغيّره.${FASG.users.length ? '' : ' ⚠️ مفيش موظفين عندهم قسم «متابعة الشحن» — علّمه من «المستخدمين».'}</p><div class="of-grid">${FASG.govs.map((g) => `<label>${esc(g.gov)}${g.open ? ` <small class="muted">(${num(g.open)} مفتوح)</small>` : ''}<select data-gov="${esc(g.gov)}"><option value="">— محدش —</option>${FASG.users.map((u) => `<option value="${u.id}" ${u.id === g.user_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>`).join('')}</div>`,
    collect: (f) => ({ map: Object.fromEntries($$('[data-gov]', f).map((s) => [s.dataset.gov, s.value])) }),
  }, (v) => api('/follow-assign', { body: { map: v.map } })).then((r) => { if (r) { FASG = null; fGo(); } });
}));

// ═══════════ استلام المرتجع والتقفيل ═══════════
let RID = null, REP = null, rOff = new Set(), rNew = true;
async function loadReturns() {
  $('#rSheets').classList.toggle('hidden', !!RID); $('#rSheet').classList.toggle('hidden', !RID);
  if (RID) return loadSettle();
  const rows = await api('/sheets');
  $('#rSheets').innerHTML = `<div class="row-head"><div><h2>استلام المرتجع والتقفيل</h2><div class="muted">اختار الشيت اللي اتسلم للمكتب.</div></div></div>` + (rows.length ? `<div class="olist">${rows.map((s) => `<div class="oc ${s.settled >= s.n && !s.goods ? 'c-green' : 'res'}" data-sheet="${s.id}" role="button" tabindex="0"><div class="oc-top"><b>شيت ${num(s.id)}</b> <span translate="no">${esc(s.office)}</span><span class="ago">${whenTxt(s.created_at)}</span></div>
    <div class="oc-sub">${esc(s.govs)}</div><div class="oc-items"><span>${num(s.n)} أوردر</span><span>اتقفل ${num(s.settled)}</span><span>جاهز للتقفيل ${num(s.ready)}</span>${s.goods ? `<span class="t-orange">بضاعة مستنية استلام ${num(s.goods)}</span>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">مفيش شيتات لسه</div>');
}
const rPick = (e) => { const c = e.target.closest('[data-sheet]'); if (c) { RID = Number(c.dataset.sheet); rNew = true; reloadTab(); } };
$('#rSheets').addEventListener('click', rPick);
$('#rSheets').addEventListener('keydown', (e) => { if (e.key === 'Enter') rPick(e); });
const money2 = (n) => `${num(n, 2)} ج`;
async function loadSettle() {
  REP = await api('/settle/' + RID);
  const { sheet: s, rows, goods, settlements } = REP;
  // الافتراضي: كل اللي ليه موقف نهائي ومش لسه عند خدمة العملاء
  if (rNew) { rOff = new Set(rows.filter((o) => o.can && o.cs_back).map((o) => o.id)); rNew = false; }
  const wait = goods.filter((o) => !o.ret_at), done = goods.filter((o) => o.ret_at);
  $('#rSheet').innerHTML = `<div class="row-head"><div><button class="link-btn" data-r="back">→ كل الشيتات</button><h2>شيت ${num(s.id)} — <span translate="no">${esc(s.office)}</span></h2><div class="muted">${whenTxt(s.created_at)} · ${esc(s.govs)}</div></div></div>
    ${rows.length ? `<div class="o-tools"><a class="btn ghost" href="api/settle/${s.id}/excel">📊 حمّل الشيت</a><button class="btn ghost" data-r="up">⬆️ ارفع الشيت بعد ما يتملي</button><input type="file" id="rFile" accept=".xlsx" hidden></div><div id="rUp"></div>
    <div class="perf-wrap"><table class="perf"><thead><tr><th></th><th>الفاتورة</th><th>العميل</th><th>المحافظة</th><th>القطع</th><th>الإجمالي</th><th>الموقف</th><th>المحصّل</th><th>للمكتب</th><th>لينا</th><th>راجع</th><th></th></tr></thead><tbody>${rows.map((o) => { const [t, c] = stOf(o); return `<tr>
      <td>${o.can ? `<input type="checkbox" data-pick="${o.id}" ${rOff.has(o.id) ? '' : 'checked'} aria-label="${o.code}">` : ''}</td><td dir="ltr">${o.code}</td><td translate="no">${esc(o.name)}</td><td>${esc(o.gov)}</td><td>${num(o.pieces)}</td><td>${money(o.cod)}</td><td><span class="st ${c}">${o.ship ? t : 'من غير موقف'}</span>${o.cs_back ? '<br><small class="muted">عند خدمة العملاء</small>' : ''}</td>
      <td>${o.ship_amount != null ? money2(o.ship_amount) : '—'}</td><td>${!o.can ? '—' : o.due === null ? '<span class="t-red">⚠️ مفيش سعر</span>' : money2(o.fee)}</td><td><b class="${o.due < 0 ? 't-red' : ''}">${o.can && o.due !== null ? money2(o.due) : '—'}</b></td><td>${o.can && o.back ? num(o.back) : '—'}</td><td><button class="link-btn" data-line="${o.id}">تعديل</button></td></tr>`; }).join('')}</tbody></table></div>
    <div class="set-bar" id="rSum"></div>` : '<div class="hint-box">كل أوردرات الشيت اتقفلت ✅</div>'}
    ${goods.length ? `<div class="row-head"><div><h2>البضاعة الراجعة</h2><div class="muted">أمين المخزن يسجل اللي وصل فعلًا. السليم بيرجع لنفس الباتش.</div></div></div><div class="perf-wrap"><table class="perf"><thead><tr><th>الفاتورة</th><th>الأصناف</th><th>المفروض يرجع</th><th>الاستلام</th></tr></thead><tbody>${[...wait, ...done].map((o) => `<tr><td dir="ltr">${o.code}</td><td class="c-addr" translate="no">${o.items.map((l) => `${esc(itemTxt(l))} × ${num(l.qty)}`).join('<br>')}</td><td>${num(o.ret_expected)}</td>
      <td>${o.ret_at ? `سليم ${num(o.ret_good)} · بايظ ${num(o.ret_bad)} · ناقص ${num(o.ret_expected - o.ret_good - o.ret_bad)}<br><small class="muted"><span translate="no">${esc(o.ret_who)}</span> · ${whenTxt(o.ret_at)}</small>` : `<button class="btn small ok" data-recv="${o.id}">📥 استلمته</button>`}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${settlements.length ? `<div class="row-head"><h2>التقفيلات</h2></div><div class="perf-wrap"><table class="perf"><thead><tr><th>التقفيل</th><th>اليوم</th><th>أوردرات</th><th>المفروض</th><th>اتستلم</th><th>الفرق</th><th>مين</th><th></th></tr></thead><tbody>${settlements.map((x) => `<tr><td>${num(x.id)}</td><td>${dayTxt(x.day)}</td><td>${num(x.count)}</td><td>${money2(x.expected)}</td><td><b>${money2(x.received)}</b></td><td class="${x.received < x.expected ? 't-red' : ''}">${money2(x.received - x.expected)}</td><td translate="no">${esc(x.who)}</td><td>${isAdmin() ? `<button class="link-btn danger-txt" data-unset="${x.id}">الغي</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  paintSum();
}
const rSel = () => REP.rows.filter((o) => o.can && !rOff.has(o.id));
function paintSum() {
  const el = $('#rSum'); if (!el) return;
  const l = rSel(), exp = l.reduce((a, o) => a + (o.due || 0), 0), col = l.reduce((a, o) => a + (['delivered', 'partial'].includes(o.ship) ? o.ship_amount || 0 : 0), 0);
  el.innerHTML = `<div>${num(l.length)} أوردر · المحصّل ${money2(col)} · للمكتب ${money2(col - exp)}</div><div>${exp < 0 ? 'المفروض تدفع' : 'المفروض تستلم'} <b>${money2(Math.abs(exp))}</b></div><button class="btn primary" data-r="settle" ${l.length ? '' : 'disabled'}>✅ أكّد التقفيل</button>`;
}
$('#rSheet').addEventListener('change', async (e) => {
  if (e.target.dataset.pick) { rOff[e.target.checked ? 'delete' : 'add'](Number(e.target.dataset.pick)); return paintSum(); }
  if (e.target.id !== 'rFile' || !e.target.files[0]) return;
  const f = e.target.files[0], b = $('[data-r=up]');
  const r = await act(b, async () => { const res = await fetch(`api/settle/${RID}/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f }); const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || 'حصل خطأ'); return j; });
  rNew = true; await loadSettle().catch((er) => toast(er.message, true));
  if (r?.errors?.length) $('#rUp').innerHTML = `<div class="dup-warn">${r.errors.map((x) => `<div>⚠️ ${esc(x)}</div>`).join('')}</div>`;
});
$('#rSheet').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, again = (r) => r && reloadTab();
  if (d.r === 'back') { RID = null; return reloadTab(); }
  if (d.r === 'up') return $('#rFile').click();
  if (d.line) { const o = REP.rows.find((x) => x.id === Number(d.line)); return shipForm(o, `/settle/${RID}/line/${o.id}`).then((r) => { if (r) rOff.delete(o.id); again(r); }); }
  if (d.recv) return receiveForm(REP.goods.find((x) => x.id === Number(d.recv))).then(again);
  if (d.unset) { if (await confirmBox('إلغاء التقفيل', 'الأوردرات هترجع مفتوحة للتقفيل والمبلغ هيتشال من الحسابات.', 'الغي التقفيل')) act(b, () => api('/settlements/' + d.unset, { method: 'DELETE' })).then(again); return; }
  if (d.r === 'settle') {
    const l = rSel(), exp = Math.round(l.reduce((a, o) => a + (o.due || 0), 0) * 100) / 100;
    formLoop({
      title: 'تأكيد التقفيل', ok: 'أكّد التقفيل',
      html: `<p>${num(l.length)} أوردر · ${exp < 0 ? 'المفروض تدفع للمكتب' : 'المفروض تستلم'} <b>${money2(Math.abs(exp))}</b></p><label>المبلغ اللي استلمته فعلًا (ج)${exp < 0 ? ' <small class="muted">(بالسالب = إنت اللي دفعت)</small>' : ''}<input name="received" type="number" step="any" value="${exp}" required autofocus></label><label>اليوم<input name="day" type="date" value="${cairoISO()}"></label><label>ملاحظة<input name="note"></label><p class="hint">المبلغ بيتسجل في الحسابات لوحده.</p>`,
    }, (v) => api('/settle/' + RID, { body: { ...v, ids: l.map((o) => o.id) } })).then((r) => { if (r) rNew = true; again(r); });
  }
});
function receiveForm(o) {
  const one = o.items.length === 1;
  return formLoop({
    title: `استلام مرتجع ${o.code}`, ok: 'سجّل الاستلام',
    html: `<p>المفروض يرجع <b>${num(o.ret_expected)}</b> قطعة. اللي مش هتكتبه بيتسجل «ناقص».</p>${o.items.map((l) => `<div class="rc-line" data-item="${l.id}"><span translate="no">${esc(itemTxt(l))} × ${num(l.qty)}</span><label>سليم<input class="rc-g" type="number" min="0" max="${l.qty}" step="1" value="${one ? o.ret_expected : o.ret_expected === o.pieces ? l.qty : 0}"></label><label>بايظ<input class="rc-b" type="number" min="0" max="${l.qty}" step="1" value="0"></label></div>`).join('')}<label>ملاحظة<input name="note"></label>`,
    collect: (f) => ({ items: $$('.rc-line', f).map((x) => ({ id: x.dataset.item, good: $('.rc-g', x).value, bad: $('.rc-b', x).value })) }),
  }, (v) => api('/receive/' + o.id, { body: v }));
}
