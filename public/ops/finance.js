// ═══════════ تقارير الموظفين + الحسابات + الداشبورد ═══════════
const stat = (k, v, s = '', cls = '') => `<div class="stat ${cls}"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
['#tFrom', '#tTo'].forEach((s) => $(s).addEventListener('change', () => reloadTab()));
async function loadReports() {
  if (!$('#tFrom').value) $('#tFrom').value = cairoISO() + 'T00:00:00';
  const r = await api('/staff-report?' + new URLSearchParams({ from: $('#tFrom').value, to: $('#tTo').value }));
  const row = (n, a, b, c, cls = '') => `<tr class="${cls}"><td>${n}</td><td>${a}</td><td>${b}</td><td>${c}</td></tr>`;
  $('#tList').innerHTML = `<div class="perf-wrap"><table class="perf"><thead><tr><th>الموظف</th><th>سجّل فواتير</th><th>أكّد فواتير</th><th>حط مواقف على</th></tr></thead><tbody>${r.rows.map((u) => row(`<b translate="no">${esc(u.name)}</b>${u.emp_no ? ` <small class="muted">${esc(u.emp_no)}</small>` : ''}`, num(u.created), num(u.confirmed), num(u.follow))).join('')}${row('السيستم (Shopify)', num(r.shopify), '—', '—', 'muted-row')}${row('<b>الإجمالي</b>', `<b>${num(r.totals.created)}</b>`, `<b>${num(r.totals.confirmed)}</b>`, `<b>${num(r.totals.follow)}</b>`)}</tbody></table></div>`;
}

let ACC = null;
$('#aMonth').addEventListener('change', () => { $('#aCat').value = ''; reloadTab(); });
['#aDir', '#aCat'].forEach((s) => $(s).addEventListener('change', () => reloadTab()));
async function loadAccounts() {
  if (!$('#aMonth').value) $('#aMonth').value = thisMonth();
  const r = ACC = await api('/accounts?' + new URLSearchParams({ month: $('#aMonth').value, dir: $('#aDir').value, category: $('#aCat').value }));
  $('#aOpen').classList.toggle('hidden', !isMoney());
  keepSel($('#aCat'), '<option value="">كل البنود</option>' + r.categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
  $('#aStats').innerHTML = stat('رصيد الخزنة', money(r.balance), `افتتاحي ${money(r.opening)}`, r.balance < 0 ? 'bad' : 'good') + stat('وارد الشهر', money(r.in)) + stat('صادر الشهر', money(r.out)) + stat('مصروفات نثرية غير مستردة', money(r.petty)) + stat('قيمة البضاعة اللي عندي', money(r.stock_value)) + stat('المرتبات المطلوبة', money(r.payroll.due), `الإجمالي ${money(r.payroll.final)}`);
  $('#aList').innerHTML = r.rows.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>اليوم</th><th>البند</th><th>النوع</th><th>المبلغ</th><th>مين</th><th></th></tr></thead><tbody>${r.rows.map((l) => `<tr><td>${dayTxt(l.day)}</td><td class="c-addr" translate="no">${esc(l.title || '')}${l.note ? `<br><small class="muted">${esc(l.note)}</small>` : ''}</td><td>${esc(l.category || '')}</td><td><b class="${l.dir === 'in' ? 't-green' : 't-red'}">${l.dir === 'in' ? '+' : '−'}${money(l.amount)}</b></td><td translate="no">${esc(l.who)}</td><td>${l.auto ? '<span class="flag">تلقائي</span>' : `<button class="link-btn danger-txt" data-ldel="${l.id}">مسح</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">مفيش حركات</div>';
}
$('#aList').addEventListener('click', async (e) => { const b = e.target.closest('[data-ldel]'); if (b && await confirmBox('مسح الحركة', 'هتمسح الحركة دي من الحسابات؟', 'امسح')) act(b, () => api('/accounts/' + b.dataset.ldel, { method: 'DELETE' })).then((r) => r && reloadTab()); });
$('#aAdd').addEventListener('click', () => formLoop({
  title: 'حركة جديدة', html: `<div class="seg-radio">${[['petty', '🧾 مصروف نثري'], ['in', '⬇️ وارد'], ['out', '⬆️ صادر']].map(([k, t], i) => `<label><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'}> ${t}</label>`).join('')}</div>
    <label>البند<input name="title" required autofocus placeholder="مثلًا: كهربا، نقل، أكياس"></label><div class="two"><label>المبلغ (ج)<input name="amount" type="number" min="0.01" step="any" required></label><label>اليوم<input name="day" type="date" value="${cairoISO()}" required></label></div><label>ملاحظة<input name="note"></label>
    <p class="hint">الباتشات والمرتبات والسلف وتقفيل المكاتب بيتسجلوا لوحدهم — متكتبهمش هنا.</p>`,
}, (v) => api('/accounts', { body: v })).then((r) => r && reloadTab()));
$('#aOpen').addEventListener('click', () => formLoop({ title: 'الرصيد الافتتاحي للخزنة', html: `<label>الفلوس اللي كانت في الخزنة قبل السيستم (ج)<input name="amount" type="number" step="any" value="${ACC?.opening ?? 0}" required autofocus></label>` }, (v) => api('/accounts/opening', { body: v })).then((r) => r && reloadTab()));

$('#dMonth').addEventListener('change', () => reloadTab());
async function loadDash() {
  if (!$('#dMonth').value) $('#dMonth').value = thisMonth();
  const r = await api('/dashboard?month=' + $('#dMonth').value), max = Math.max(1, ...r.statuses.map((s) => s.n));
  $('#dBody').innerHTML = `<div class="stats">${stat('إجمالي الأوردرات', num(r.orders_all), 'من أول ما السيستم اشتغل') + stat('أوردرات الشهر', num(r.orders_month)) + stat('قيمة اللي جه', money(r.sales_in)) + stat('قيمة اللي اتسلّم', money(r.sales_delivered), `${num(r.delivered_month)} أوردر`, 'good') + stat('رصيد الخزنة', money(r.balance), '', r.balance < 0 ? 'bad' : '') + stat('مصروفات الإعلانات', money(r.ads)) + stat('مرتبات الشهر', money(r.payroll)) + stat('مصروفات غير مستردة', money(r.petty))}</div>
    <div class="d-two"><div><div class="row-head"><h2>حالات الأوردرات</h2></div><div class="prod-box">${r.statuses.map((s) => `<div class="d-row"><span>${esc(s.t)}</span><span class="d-bar"><i class="b-${s.c}" style="width:${s.n / max * 100}%"></i></span><b>${num(s.n)}</b></div>`).join('') || '<div class="empty">مفيش أوردرات لسه</div>'}</div></div>
    <div><div class="row-head"><h2>الأكثر مبيعًا</h2></div>${r.top.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>المنتج</th><th>القطع</th><th>أوردرات</th></tr></thead><tbody>${r.top.map((t) => `<tr><td translate="no" class="c-addr">${esc(t.title)}</td><td><b>${num(t.qty)}</b></td><td>${num(t.orders)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-box"><div class="empty">مفيش مبيعات لسه</div></div>'}</div></div>`;
}
