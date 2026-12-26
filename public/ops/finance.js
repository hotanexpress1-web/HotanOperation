// ═══════════ تقارير الموظفين + الحسابات + الداشبورد ═══════════
const stat = (k, v, s = '', cls = '') => `<div class="stat ${cls}"><div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
let TTAB = 'ok', TQ = 'today', tSeq = 0; const TG = new Set();
subTabs($('#tTabs'), (v) => { TTAB = v; reloadTab(); });
['#tFrom', '#tTo'].forEach((s) => $(s).addEventListener('change', () => { TQ = ''; reloadTab(); }));
$('#tUser').addEventListener('change', () => reloadTab());
$('#tQuick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) { quickRange(b.dataset.q); reloadTab(); } });
function quickRange(q) {
  const D = (n) => new Date(Date.parse(cairoISO() + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const m = cairoISO().slice(0, 7), prevEnd = new Date(Date.parse(m + '-01T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const [a, b] = { today: [D(0), D(0)], yesterday: [D(-1), D(-1)], week: [D(-6), D(0)], month: [m + '-01', D(0)], last: [prevEnd.slice(0, 7) + '-01', prevEnd] }[q];
  TQ = q; $('#tFrom').value = a + 'T00:00:00'; $('#tTo').value = b + 'T23:59:59';
}
const tParams = () => new URLSearchParams({ from: $('#tFrom').value, to: $('#tTo').value, govs: [...TG].join(','), user: $('#tUser').value });
$('#tExcel').addEventListener('click', () => { location.href = 'api/confirmed-excel?' + tParams(); });
$('#tOkBody').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) invoiceView(Number(b.dataset.open)).catch((er) => toast(er.message, true)); });
async function loadConfirmed() {
  const seq = ++tSeq, r = await api('/confirmed-report?' + tParams());
  if (seq !== tSeq) return;
  govChips($('#tGovs'), r.govs, TG, loadReports);
  keepSel($('#tUser'), '<option value="">كل الموظفين</option>' + r.users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join(''));
  const T = r.totals;
  const box = (t, head, rows, unit) => `<div><div class="row-head"><h2>${t}</h2></div><div class="perf-wrap"><table class="perf"><thead><tr><th>${head}</th><th>${unit}</th><th>القيمة</th></tr></thead><tbody>${rows.map((x) => `<tr><td translate="no">${esc(x.k || dayTxt(x.day))}</td><td><b>${num(x.n)}</b></td><td>${money(x.total)}</td></tr>`).join('')}</tbody></table></div></div>`;
  $('#tOkBody').innerHTML = `<div class="stats">${stat('أوردرات اتأكدت', num(T.n), '', 'good')}${stat('إجمالي القيمة', money(T.total), `منهم توصيل ${money(T.shipping)}`)}${stat('القطع', num(T.pieces))}${stat('متوسط الأوردر', T.n ? money(T.total / T.n) : '—')}</div>` + (T.n ? `
    <div class="d-two">${box('بالموظف', 'الموظف', r.by_user, 'أوردرات')}${box('بالمحافظة', 'المحافظة', r.by_gov, 'أوردرات')}${box('بالمنتج', 'المنتج', r.by_product, 'قطع')}${box('باليوم', 'اليوم', r.by_day, 'أوردرات')}</div>
    <div class="row-head"><h2>الأوردرات</h2></div><div class="perf-wrap"><table class="perf"><thead><tr><th>الفاتورة</th><th>العميل</th><th>المحافظة</th><th>المنتجات</th><th>الإجمالي</th><th>أكّد</th><th>وقت التأكيد</th><th>الحالة</th></tr></thead><tbody>${r.rows.map((o) => { const [t, c] = stOf(o); return `<tr><td dir="ltr"><button class="link-btn" data-open="${o.id}">${o.code}</button></td><td translate="no">${esc(o.name)}</td><td>${esc(o.gov || '—')}</td><td class="c-addr" translate="no">${o.items.map((l) => `${esc(itemTxt(l))} × ${num(l.qty)}`).join('<br>')}</td><td>${money(o.total)}</td><td translate="no">${esc(o.confirmer)}</td><td>${whenTxt(o.confirmed_at)}</td><td><span class="st ${c}">${t}</span></td></tr>`; }).join('')}</tbody></table></div>${T.n > r.rows.length ? `<p class="muted">ظاهر آخر ${num(r.rows.length)} أوردر — الكل في شيت Excel</p>` : ''}` : '<div class="empty">مفيش أوردرات اتأكدت في الفترة دي</div>');
}
async function loadReports() {
  if (!$('#tFrom').value && !$('#tTo').value) quickRange('today');
  $$('#tQuick [data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === TQ));
  $('#tOk').classList.toggle('hidden', TTAB !== 'ok'); $('#tList').classList.toggle('hidden', TTAB === 'ok');
  $('#tBy').textContent = TTAB === 'ok' ? '🕒 وقت التأكيد' : '🕒 الفترة';
  if (TTAB === 'ok') return loadConfirmed();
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
