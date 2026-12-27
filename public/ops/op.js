// ═══════════ سيستم الأوبريشن الجديد ═══════════
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n, d = 0) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString(HX_LOCALE, { maximumFractionDigits: d }));
const money = (n) => `${num(Math.round(Number(n) || 0))} ج`;
const hrs = (n) => num(n, 2);
const toDate = (s) => (s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : String(s).replace(' ', 'T') + 'Z') : null);
const hm = (s) => { const d = toDate(s); return d ? d.toLocaleTimeString(HX_LOCALE, { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }) : ''; };
const dayTxt = (s) => (s ? new Date(s + 'T12:00:00Z').toLocaleDateString(HX_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const cairoISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const thisMonth = () => cairoISO().slice(0, 7);
const NONE = 'لا يوجد';
const lbl = (v) => v || NONE;
const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

let ME = null, META = null, curTab = null;
const can = (sec) => !!ME && ME.sections.includes(sec);
const isAdmin = () => !!ME?.is_admin;
const isMoney = () => !!(ME?.is_admin || ME?.is_accountant);

// ───── توست + API ─────
const HAS_POPOVER = 'showPopover' in HTMLElement.prototype;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = String(msg ?? '');
  if (HAS_POPOVER) { try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch {} }
  else { const open = $$('dialog[open]').pop(); (open || document.body).appendChild(t); }
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.classList.remove('show'); if (HAS_POPOVER) setTimeout(() => { try { t.hidePopover(); } catch {} }, 250); }, bad ? 6000 : 3200);
}
async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['content-type'] = 'application/json'; }
  let res;
  // السيرفر بيعيد التشغيل مع كل تحديث (ثواني): القراية بتستنى وتجرّب لوحدها، والحفظ مبيتكررش
  for (let i = 0; ; i++) {
    const last = init.method !== 'GET' || i >= 15;
    if (opts.files) { res = await hxUpload('api' + path, opts.body, opts.files); break; } // رفع ببروجريس بار (upload.js)
    res = await fetch('api' + path, init).catch((e) => { if (last) throw new Error('السيرفر مردش — اتأكد من النت وجرّب تاني'); return null; });
    if (res && (last || ![502, 503, 504].includes(res.status))) break;
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error('سجّل دخول'); }
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}
async function act(btn, fn) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (r?.message) toast(r.message); return r || true; }
  catch (e) { if (e.message !== 'سجّل دخول') toast(e.message, true); return null; }
  finally { if (btn) btn.disabled = false; }
}

// ───── النوافذ ─────
document.addEventListener('click', (e) => { const c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close(); });
$$('dialog').forEach((d) => d.addEventListener('click', (e) => {
  if (e.target !== d || d.id === 'dlg') return; // الفورم مبيتقفلش بالغلط
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}));
function formVals(f) {
  const vals = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.dataset.multi !== undefined) { (vals[el.name] ||= []); if (el.checked) vals[el.name].push(el.value); } else vals[el.name] = el.checked; }
    else if (el.type === 'radio') { if (el.checked) vals[el.name] = el.value; }
    else vals[el.name] = el.value;
  }
  return vals;
}
// فورم بيفضل مفتوح لحد ما الحفظ ينجح. collect اختياري: يجمع قيم زيادة (زي سطور الباتش)
function formLoop({ title, html, ok = 'حفظ', danger = false, onOpen, collect }, save) {
  return new Promise((resolve) => {
    const d = $('#dlg'), f = $('#dlgForm'), btn = $('#dlgOk');
    $('#dlgTitle').textContent = title;
    $('#dlgBody').innerHTML = html;
    $('#dlgErr').textContent = '';
    f.oninput = null;
    btn.textContent = ok;
    btn.classList.toggle('danger', danger); btn.classList.toggle('primary', !danger);
    const submit = async (e) => {
      e.preventDefault();
      $('#dlgErr').textContent = '';
      let vals = formVals(f);
      try { if (collect) vals = { ...vals, ...collect(f) }; } catch (er) { $('#dlgErr').textContent = er.message; return; }
      btn.disabled = true;
      try { const out = await save(vals); cleanup(); d.close(); if (out?.message) toast(out.message); resolve(out || true); }
      catch (er) { if (er.message === 'سجّل دخول') { cleanup(); d.close(); resolve(null); } else $('#dlgErr').textContent = er.message; }
      finally { btn.disabled = false; }
    };
    const onClose = () => { cleanup(); resolve(null); };
    const cleanup = () => { f.removeEventListener('submit', submit); d.removeEventListener('close', onClose); };
    f.addEventListener('submit', submit);
    d.addEventListener('close', onClose);
    d.showModal();
    onOpen?.(f);
    setTimeout(() => $('#dlgBody [autofocus]')?.focus(), 50);
  });
}
const confirmBox = (title, text, ok = 'تأكيد', danger = true) => formLoop({ title, html: `<p>${text}</p>`, ok, danger }, async () => true);
function view(title, html) { $('#viewTitle').textContent = title; $('#viewBody').innerHTML = html; $('#view').showModal(); }

// ───── الدخول ─────
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); clearInterval(tick); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    await api('/login', { body: { username: e.target.username.value, password: e.target.password.value } });
    e.target.password.value = '';
    boot();
  } catch (err) { $('#loginErr').textContent = err.message; }
});
$$('.js-logout').forEach((b) => b.addEventListener('click', async () => { await api('/logout', { body: {} }).catch(() => {}); hxKeep.forget(); location.reload(); }));
$('#meBtn').addEventListener('click', () => $('#meSheet').showModal());

// ───── التابات ─────
const TABS = {
  home: { t: 'الرئيسية', load: () => loadHome() },
  users: { t: 'المستخدمين', sec: 'users', load: () => loadUsers() },
  stock: { t: 'المخزون', sec: 'stock', load: () => loadStock() },
  bank: { t: 'بنك المنتجات', sec: 'bank', load: () => window.loadBank?.() },
  invoices: { t: 'تسجيل الأوردر', sec: 'invoices', load: () => loadInvoices() },
  confirm: { t: 'تأكيد الأوردرات', sec: 'confirm', load: () => loadConfirm() },
  dashboard: { t: 'الداشبورد', sec: 'dashboard', load: () => loadDash() },
  print: { t: 'طباعة الأوردرات', sec: 'print', load: () => loadPrint() },
  handover: { t: 'تسليم لمكتب الشحن', sec: 'handover', load: () => loadHandover() },
  follow: { t: 'متابعة الشحن', sec: 'follow', load: () => loadFollow() },
  returns: { t: 'استلام المرتجع', sec: 'returns', load: () => loadReturns() },
  reports: { t: 'التقارير', sec: 'reports', load: () => loadReports() },
  accounts: { t: 'الحسابات', sec: 'accounts', load: () => loadAccounts() },
  settings: { t: 'الإعدادات', admin: true, load: () => loadSettings() },
};
$$('[data-tab]').forEach((b) => b.addEventListener('click', () => { $('#meSheet').close(); openTab(b.dataset.tab); }));
function openTab(tab) {
  const T = TABS[tab];
  if (!T || (T.sec && !can(T.sec)) || (T.admin && !isAdmin())) tab = 'home';
  const changed = tab !== curTab;
  curTab = tab;
  $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const nb = $(`#nav [data-tab="${tab}"]`), nav = $('#nav');
  if (nb && nav.scrollWidth > nav.clientWidth) nb.scrollIntoView({ inline: 'center', block: 'nearest' });
  $$('[data-page]').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  $('#pageTitle').textContent = TABS[tab].t;
  document.title = `${TABS[tab].t} · HOTAN OPERATION`;
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  Promise.resolve().then(TABS[tab].load).then(() => hxKeep.after(tab)).catch((e) => { if (e?.message !== 'سجّل دخول') toast(e.message || 'حصل خطأ', true); });
}
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS[t] && t !== curTab) openTab(t); });
function subTabs(bar, onChange) {
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    $$('[data-v]', bar).forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v);
  });
}

// ═══════════ الحضور (الشريط فوق + الرئيسية) ═══════════
let tick = null;
function paintAtt() {
  const chip = $('#attChip');
  if (!ME?.id) { chip.classList.add('hidden'); return; }
  const open = META.attendance?.open;
  chip.classList.remove('hidden');
  chip.classList.toggle('in', !!open);
  if (open) {
    const m = Math.floor((Date.now() - toDate(open.in_at)) / 60000);
    chip.innerHTML = `<span class="dot-live"></span> جوه · ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  } else chip.innerHTML = '🕘 سجّل حضور';
}
$('#attChip').addEventListener('click', () => attToggle($('#attChip')));
async function attToggle(btn) {
  const open = META.attendance?.open;
  if (open && !(await confirmBox('تسجيل انصراف', `هتسجل انصراف دلوقتي؟ (داخل من ${hm(open.in_at)})`, 'سجّل انصراف', false))) return;
  const r = await act(btn, () => api(open ? '/attendance/out' : '/attendance/in', { body: {} }));
  if (!r) return;
  META.attendance.open = open ? null : { in_at: r.at };
  paintAtt();
  if (curTab === 'home') loadHome();
}

// ═══════════ الرئيسية ═══════════
async function loadHome() {
  const h = new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hour12: false });
  const hi = Number(h) < 12 ? 'صباح الخير' : 'مساء الخير';
  $('#hello').innerHTML = `<h2>${hi}، ${esc((ME.name || '').split(' ')[0])} 👋</h2><div class="muted">${new Date().toLocaleDateString(HX_LOCALE, { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
  // الأقسام
  $('#secGrid').innerHTML = META.sections.filter((s) => can(s.key)).map((s) => {
    const built = META.built.includes(s.key);
    return `<button class="sec-card ${built ? '' : 'soon'}" ${built ? `data-go="${s.key}"` : 'disabled'}><span class="ic-big"><svg class="ic"><use href="#s-${s.key}"/></svg></span><b>${esc(s.t)}</b>${built ? '' : '<small>قريبًا</small>'}</button>`;
  }).join('') || '<div class="empty">مفيش أقسام متاحة ليك — كلّم الأدمن</div>';
  $$('#secGrid [data-go]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.go)));
  if (!ME.id) { $('#attBox').innerHTML = `<div class="hint-box">إنت داخل كأدمن رئيسي (مالوش حضور ولا مرتب). لو بتشتغل كموظف اعمل لنفسك يوزر من «المستخدمين».</div>`; $('#myMonth').innerHTML = ''; return; }
  const open = META.attendance?.open;
  $('#attBox').innerHTML = `<div class="att-card ${open ? 'in' : ''}">
      <div><div class="k">${open ? `داخل من ${hm(open.in_at)}` : 'مش مسجل حضور دلوقتي'}</div><div class="muted">الحضور والانصراف من أي مكان بزرار</div></div>
      <button class="btn big ${open ? 'warn' : 'ok'}" id="attBig">${open ? '🚪 سجّل انصراف' : '🕘 سجّل حضور'}</button></div>`;
  $('#attBig').addEventListener('click', (e) => attToggle(e.currentTarget));
  const { payroll: p } = await api('/attendance/mine');
  if (!p) return;
  $('#myMonth').innerHTML = `<div class="row-head"><h2>شهري (${esc(p.month)})</h2></div>
    <div class="stats">
      <div class="stat"><div class="k">ساعات الشغل</div><div class="v">${hrs(p.totals.worked)}</div><div class="s">المطلوب ${hrs(p.totals.required)}</div></div>
      <div class="stat ${p.totals.absent ? 'bad' : ''}"><div class="k">أيام غياب</div><div class="v">${num(p.totals.absent)}</div><div class="s">حضور ${num(p.totals.present)} يوم</div></div>
      <div class="stat ${p.totals.short ? 'warn' : ''}"><div class="k">ساعات ناقصة</div><div class="v">${hrs(p.totals.short)}</div></div>
      <div class="stat good"><div class="k">أوفر تايم</div><div class="v">${hrs(p.totals.ot)}</div></div>
    </div>${daysTable(p, false)}`;
}

// ═══════════ المستخدمين ═══════════
let USERS = [], UTAB = 'team';
subTabs($('#uTabs'), (v) => { UTAB = v; paintUTabs(); loadUsers(); });
function paintUTabs() { $('#uTeam').classList.toggle('hidden', UTAB !== 'team'); $('#uAtt').classList.toggle('hidden', UTAB !== 'att'); $('#uPay').classList.toggle('hidden', UTAB !== 'pay'); }
async function loadUsers() {
  paintUTabs();
  $$('.js-admin').forEach((b) => b.classList.toggle('hidden', !isAdmin()));
  $$('.js-money').forEach((b) => b.classList.toggle('hidden', !isMoney()));
  const r = await api('/users');
  USERS = r.users;
  const opts = USERS.map((u) => `<option value="${u.id}">${esc(u.name)}${u.emp_no ? ` (${esc(u.emp_no)})` : ''}${u.active ? '' : ' — مقفول'}</option>`).join('');
  const keep = (sel, all) => { const v = sel.value; sel.innerHTML = (all ? '<option value="">كل الموظفين</option>' : '') + opts; if ([...sel.options].some((o) => o.value === v)) sel.value = v; };
  keep($('#attUser'), false); keep($('#payUser'), true);
  if (!$('#attMonth').value) $('#attMonth').value = thisMonth();
  if (!$('#payMonth').value) $('#payMonth').value = thisMonth();
  if (UTAB === 'team') paintTeam();
  if (UTAB === 'att') await loadAtt();
  if (UTAB === 'pay') await loadPay();
}
function secNames(keys) { return META.sections.filter((s) => keys.includes(s.key)).map((s) => s.icon).join(' '); }
function paintTeam() {
  $('#users').innerHTML = USERS.map((u) => {
    const t = u.today;
    const st = t ? (t.open ? `<span class="st green">جوه من ${hm(t.first_in)}</span>` : `<span class="st grey">حضر ${hm(t.first_in)} · مشي ${hm(t.last_out)}</span>`) : (Number(u.day_off) === new Date(cairoISO() + 'T12:00:00Z').getUTCDay() ? '<span class="st grey">إجازة</span>' : '<span class="st orange">مسجلش النهارده</span>');
    const roles = [u.is_admin ? '👑 أدمن' : '', u.is_accountant ? '🧮 محاسب' : ''].filter(Boolean).join(' · ');
    return `<div class="user ${u.active ? '' : 'off'}" data-id="${u.id}">
      <div class="av">${u.emp_no ? `<b>${esc(u.emp_no)}</b>` : '👤'}</div>
      <div class="info"><b>${esc(u.name)}</b><small dir="ltr" class="lt">@${esc(u.username)}</small>
        <small>${roles ? roles + ' · ' : ''}${u.is_admin ? 'كل الأقسام' : secNames(u.sections) || 'مفيش أقسام'}</small>
        <small>${u.active ? st : '<span class="st red">مقفول</span>'}</small></div>
      <div class="acts">${isAdmin() ? `<button class="btn small ghost" data-edit="${u.id}">تعديل</button>` : ''}<button class="btn small ghost" data-att="${u.id}">الحضور</button>${isMoney() && u.follow_open ? (u.follow_ok ? '<span class="flag">مسموحله ينصرف</span>' : `<button class="btn small warn" data-exc="${u.id}">${num(u.follow_open)} مفتوح — اسمحله ينصرف</button>`) : ''}</div>
    </div>`;
  }).join('') || '<div class="empty">مفيش موظفين لسه</div>';
  $$('#users [data-edit]').forEach((b) => b.addEventListener('click', () => userForm(USERS.find((u) => u.id === Number(b.dataset.edit)))));
  $$('#users [data-exc]').forEach((b) => b.addEventListener('click', () => act(b, () => api('/follow-excuse', { body: { user_id: Number(b.dataset.exc) } })).then((r) => r && loadUsers())));
  $$('#users [data-att]').forEach((b) => b.addEventListener('click', () => { $('#attUser').value = b.dataset.att; UTAB = 'att'; $$('#uTabs [data-v]').forEach((x) => x.classList.toggle('on', x.dataset.v === 'att')); loadUsers(); }));
}
$('#addUser').addEventListener('click', () => userForm(null));
function userForm(u) {
  const sec = META.sections.map((s) => `<label class="chk"><input type="checkbox" data-multi name="sections" value="${s.key}" ${u?.sections?.includes(s.key) ? 'checked' : ''}> ${s.icon} ${esc(s.t)}${META.built.includes(s.key) ? '' : ' <small class="muted">(قريبًا)</small>'}</label>`).join('');
  const dayOpts = [...DAYS.map((d, i) => `<option value="${i}">${d}</option>`), '<option value="-1">مفيش إجازة ثابتة</option>'].join('');
  return formLoop({
    title: u ? `تعديل «${u.name}»` : 'موظف جديد', ok: u ? 'حفظ' : 'اعمل اليوزر',
    html: `<div class="two"><label>الاسم<input name="name" value="${esc(u?.name || '')}" required autofocus></label>
        <label>رقم الموظف <small class="muted">(عمود «شركة»)</small><input name="emp_no" value="${esc(u?.emp_no || '')}" inputmode="numeric"></label></div>
      <div class="two"><label>اسم المستخدم<input name="username" value="${esc(u?.username || '')}" dir="ltr" autocapitalize="off" required></label>
        <label>كلمة السر ${u ? '<small class="muted">(سيبها فاضية لو مش هتغيرها)</small>' : ''}<input name="password" type="text" autocomplete="new-password" dir="ltr" ${u ? '' : 'required minlength="6"'}></label></div>
      <div class="two"><label>المرتب الثابت الشهري (ج)<input name="salary" type="number" min="0" step="any" value="${u?.salary ?? 0}"></label>
        <label>ساعات الشغل المطلوبة في اليوم<input name="daily_hours" type="number" min="1" max="24" step="0.5" value="${u?.daily_hours ?? 8}"></label></div>
      <div class="two"><label>يوم الإجازة الأسبوعي<select name="day_off">${dayOpts}</select></label>
        <label>أول يوم شغل <small class="muted">(اللي قبله مش غياب)</small><input name="start_date" type="date" value="${esc(u?.start_date || cairoISO())}"></label></div>
      <fieldset class="perm"><legend>الصلاحيات</legend>
        <label class="chk"><input type="checkbox" name="is_admin" ${u?.is_admin ? 'checked' : ''}> 👑 أدمن (كل الأقسام + تعديل الموظفين)</label>
        <label class="chk"><input type="checkbox" name="is_accountant" ${u?.is_accountant ? 'checked' : ''}> 🧮 محاسب (السلف والحوافز وصرف المرتبات وتعديل الحضور)</label>
        <div class="muted small-note">الأقسام اللي يشوفها:</div><div class="sec-checks">${sec}</div>
        <label class="chk"><input type="checkbox" name="bank_cost" ${u?.bank_cost ? 'checked' : ''}> 💰 بنك المنتجات: يشوف أسعار المورد والتكلفة</label></fieldset>
      ${u ? `<label class="chk"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> اليوزر شغال (لو شلتها مش هيقدر يدخل)</label>` : ''}`,
    onOpen: (f) => { f.day_off.value = String(u?.day_off ?? 5); },
  }, (v) => {
    const body = { ...v, sections: v.sections || [] };
    if (u && !body.password) delete body.password;
    return u ? api('/users/' + u.id, { method: 'PUT', body }) : api('/users', { body });
  }).then((r) => r && loadUsers());
}

// ───── الحضور ─────
function daysTable(p, editable) {
  const rows = [...p.days].reverse().map((d) => {
    const cls = d.status === 'غياب' ? 'bad' : d.status === 'نسي الانصراف' ? 'warn' : d.off || d.excused ? 'muted-row' : '';
    const ss = d.sessions.map((s) => `<span class="sess">${esc(s.in)} ← ${s.out ? esc(s.out) : '<b class="t-orange">؟</b>'}${s.edited ? ' ✎' : ''}${editable ? ` <button class="link-btn" data-sess="${s.id}" data-day="${d.day}" data-in="${esc(s.in)}" data-out="${esc(s.out || '')}">تعديل</button>` : ''}</span>`).join('');
    return `<tr class="${cls}"><td>${esc(dayTxt(d.day))}</td><td>${esc(d.status)}</td><td class="sess-cell">${ss || '—'}</td><td>${hrs(d.worked)}</td><td>${d.short ? `<b class="t-red">−${hrs(d.short)}</b>` : '—'}</td><td>${d.ot ? `<b class="t-green">+${hrs(d.ot)}</b>` : '—'}</td>
      ${editable ? `<td><button class="link-btn" data-addday="${d.day}">+ دخول</button>${!d.sessions.length && !d.off ? ` <button class="link-btn" data-exc="${d.day}" data-on="${d.excused ? 0 : 1}">${d.excused ? 'شيل الإجازة' : 'إجازة/إذن'}</button>` : ''}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="perf-wrap"><table class="perf"><thead><tr><th>اليوم</th><th>الحالة</th><th>الدخول ← الخروج</th><th>ساعات</th><th>ناقص</th><th>زيادة</th>${editable ? '<th></th>' : ''}</tr></thead><tbody>${rows || '<tr><td colspan="7">مفيش أيام</td></tr>'}</tbody></table></div>`;
}
$('#attUser').addEventListener('change', () => loadAtt());
$('#attMonth').addEventListener('change', () => loadAtt());
async function loadAtt() {
  const uid = $('#attUser').value;
  if (!uid) { $('#attSum').innerHTML = ''; $('#attDays').innerHTML = '<div class="empty">مفيش موظفين لسه</div>'; return; }
  const p = await api(`/payroll/${uid}?month=${$('#attMonth').value || thisMonth()}`);
  $('#attSum').innerHTML = `
    <div class="stat"><div class="k">ساعات الشغل</div><div class="v">${hrs(p.totals.worked)}</div><div class="s">المطلوب ${hrs(p.totals.required)} · ${num(p.user.daily_hours, 1)} س/يوم</div></div>
    <div class="stat ${p.totals.absent ? 'bad' : ''}"><div class="k">غياب</div><div class="v">${num(p.totals.absent)} يوم</div><div class="s">حضور ${num(p.totals.present)} · نسي الانصراف ${num(p.totals.forgot)}</div></div>
    <div class="stat ${p.totals.short ? 'warn' : ''}"><div class="k">ناقص (مع الغياب)</div><div class="v">${hrs(p.totals.short)} س</div><div class="s">خصم ${money(p.deduction)}</div></div>
    <div class="stat good"><div class="k">أوفر تايم</div><div class="v">${hrs(p.totals.ot)} س</div><div class="s">${money(p.overtime)}</div></div>`;
  $('#attDays').innerHTML = daysTable(p, isMoney());
  const uidN = Number(uid);
  $$('#attDays [data-sess]').forEach((b) => b.addEventListener('click', () => sessForm({ id: Number(b.dataset.sess), user_id: uidN, day: b.dataset.day, in_hm: b.dataset.in, out_hm: b.dataset.out })));
  $$('#attDays [data-addday]').forEach((b) => b.addEventListener('click', () => sessForm({ user_id: uidN, day: b.dataset.addday })));
  $$('#attDays [data-exc]').forEach((b) => b.addEventListener('click', () => act(b, () => api('/excused', { body: { user_id: uidN, day: b.dataset.exc, on: b.dataset.on === '1', note: 'إذن' } })).then((r) => r && loadAtt())));
}
const to24 = (s) => { // «٩:٠٠ ص» أو «09:00» ← 09:00
  const d = String(s || '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  const m = d.match(/(\d{1,2}):(\d\d)/); if (!m) return '';
  let h = Number(m[1]); if (/م|PM/i.test(d) && h < 12) h += 12; if (/ص|AM/i.test(d) && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};
function sessForm(s) {
  return formLoop({
    title: s.id ? 'تعديل حضور' : 'تسجيل حضور يدوي',
    html: `<label>اليوم<input name="day" type="date" value="${esc(s.day || cairoISO())}" required></label>
      <div class="two"><label>الدخول<input name="in_hm" type="time" value="${esc(to24(s.in_hm))}" required></label><label>الخروج <small class="muted">(فاضي = نسي الانصراف)</small><input name="out_hm" type="time" value="${esc(to24(s.out_hm))}"></label></div>
      <label>ملاحظة<input name="note"></label>
      ${s.id ? '<label class="chk"><input type="checkbox" name="del"> 🗑 امسح السجل ده</label>' : ''}`,
  }, (v) => (v.del ? api('/attendance/' + s.id, { method: 'DELETE' }) : api('/attendance/edit', { body: { ...v, id: s.id, user_id: s.user_id } }))).then((r) => r && loadAtt());
}
$('#attAdd').addEventListener('click', () => sessForm({ user_id: Number($('#attUser').value) }));
$('#excAdd').addEventListener('click', () => formLoop({
  title: 'يوم إجازة / إذن (مدفوع — مش غياب)',
  html: `<label>لمين<select name="user_id"><option value="0">كل الموظفين (إجازة رسمية)</option>${USERS.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
    <label>اليوم<input name="day" type="date" value="${cairoISO()}" required></label><label>السبب<input name="note" placeholder="مثلًا: إجازة رسمية / إذن"></label>`,
}, (v) => api('/excused', { body: { ...v, on: true } })).then((r) => r && loadAtt()));

// ───── المرتبات ─────
$('#payMonth').addEventListener('change', () => loadPay());
$('#payUser').addEventListener('change', () => loadPay());
$('#payExcel').addEventListener('click', () => { location.href = `api/payroll-excel?month=${$('#payMonth').value || thisMonth()}&users=${$('#payUser').value}`; });
const KINDS = { advance: '💸 سلفة', bonus: '🎁 حافز', salary: '💵 صرف مرتب' };
let PAY = null;
async function loadPay() {
  const month = $('#payMonth').value || thisMonth();
  PAY = await api('/payroll?month=' + month);
  const uid = Number($('#payUser').value) || null;
  const rows = PAY.rows.filter((r) => !uid || r.user.id === uid);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const r0 = PAY.rows[0];
  $('#payRule').textContent = r0 ? `سعر الساعة = المرتب ÷ (${r0.work_days} يوم × ساعات اليوم) · الأوفر تايم × ${r0.ot_rate} · المرتب النهائي = الثابت − الخصم + الأوفر تايم + الحوافز − السلف` : '';
  $('#paySum').innerHTML = `
    <div class="stat"><div class="k">المرتبات الثابتة</div><div class="v">${money(sum('salary'))}</div></div>
    <div class="stat"><div class="k">المرتب النهائي</div><div class="v">${money(sum('final'))}</div><div class="s">خصم ${money(sum('deduction'))} · أوفر تايم ${money(sum('overtime'))}</div></div>
    <div class="stat"><div class="k">سلف · حوافز</div><div class="v">${money(sum('advances'))}</div><div class="s">حوافز ${money(sum('bonuses'))}</div></div>
    <div class="stat warn"><div class="k">المطلوب صرفه</div><div class="v">${money(sum('due'))}</div><div class="s">اتصرف ${money(sum('paid'))}</div></div>`;
  $('#payTable').innerHTML = `<thead><tr><th>الموظف</th><th>الثابت</th><th>سعر الساعة</th><th>غياب</th><th>ناقص</th><th>زيادة</th><th>الخصم</th><th>أوفر تايم</th><th>حوافز</th><th>سلف</th><th>النهائي</th><th>اتصرف</th><th>الباقي</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr>
    <td><b>${esc(r.user.name)}</b>${r.user.emp_no ? ` <small class="muted">${esc(r.user.emp_no)}</small>` : ''}</td><td>${money(r.salary)}</td><td>${num(r.rate, 2)}</td><td>${num(r.totals.absent)}</td><td>${hrs(r.totals.short)}</td><td>${hrs(r.totals.ot)}</td>
    <td class="t-red">${money(r.deduction)}</td><td class="t-green">${money(r.overtime)}</td><td>${money(r.bonuses)}</td><td>${money(r.advances)}</td><td><b>${money(r.final)}</b></td><td>${money(r.paid)}</td><td><b>${money(r.due)}</b></td>
    <td><a class="link-btn" href="api/payroll-excel?month=${month}&users=${r.user.id}">📊</a></td></tr>`).join('') || '<tr><td colspan="14">مفيش موظفين</td></tr>'}</tbody>`;
  const money_ = rows.flatMap((r) => r.money.map((m) => ({ ...m, name: r.user.name })));
  money_.sort((a, b) => (a.day < b.day ? 1 : -1));
  $('#moneyList').innerHTML = money_.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>اليوم</th><th>الموظف</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th>${isMoney() ? '<th></th>' : ''}</tr></thead><tbody>${money_.map((m) => `<tr>
    <td>${esc(dayTxt(m.day))}</td><td>${esc(m.name)}</td><td>${KINDS[m.kind] || m.kind}</td><td><b>${money(m.amount)}</b></td><td>${esc(m.note || '')}</td>${isMoney() ? `<td><button class="link-btn danger-txt" data-delm="${m.id}">مسح</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`
    : '<div class="empty">مفيش سلف أو حوافز الشهر ده</div>';
  $$('#moneyList [data-delm]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('مسح', 'هتمسح الحركة دي؟ (ولو ليها صادر في الحسابات هيتمسح معاها)', 'امسح'))) return;
    act(b, () => api('/money/' + b.dataset.delm, { method: 'DELETE' })).then((r) => r && loadPay());
  }));
}
$('#moneyAdd').addEventListener('click', () => formLoop({
  title: 'سلفة / حافز / صرف مرتب',
  html: `<label>الموظف<select name="user_id" required>${USERS.filter((u) => u.active).map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></label>
    <div class="seg-radio">${Object.entries(KINDS).map(([k, t], i) => `<label><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'}> ${t}</label>`).join('')}</div>
    <div class="two"><label>المبلغ (ج)<input name="amount" type="number" min="1" step="any" required autofocus></label><label>اليوم<input name="day" type="date" value="${cairoISO()}"></label></div>
    <label>بيتحسب على شهر<input name="month" type="month" value="${$('#payMonth').value || thisMonth()}"></label>
    <label>ملاحظة<input name="note"></label>
    <p class="hint">السلفة وصرف المرتب بيتسجلوا «صادر» في الحسابات على اسم الموظف أوتوماتيك. الحافز بيتضاف على المرتب النهائي.</p>`,
  onOpen: (f) => { if ($('#payUser').value) f.user_id.value = $('#payUser').value; },
}, (v) => api('/money', { body: v })).then((r) => r && loadPay()));

// ═══════════ المخزون ═══════════
let STAB = 'bal', SFILTER = 'all', PRODUCTS = [], STOCK = null;
subTabs($('#sTabs'), (v) => { STAB = v; loadStock(); });
subTabs($('#sFilter'), (v) => { SFILTER = v; paintStock(); });
let sTimer = null;
$('#sSearch').addEventListener('input', () => { clearTimeout(sTimer); sTimer = setTimeout(paintStock, 200); });
async function loadStock() {
  $('#sBal').classList.toggle('hidden', STAB !== 'bal');
  $('#sBatches').classList.toggle('hidden', STAB !== 'batches');
  PRODUCTS = await api('/products');
  if (STAB === 'bal') { STOCK = await api('/stock'); paintStock(); }
  else await loadBatches();
}
function paintStock() {
  if (!STOCK) return;
  const T = STOCK.totals;
  $('#sTotals').innerHTML = `
    <div class="stat"><div class="k">القطع الموجودة</div><div class="v">${num(T.qty)}</div><div class="s">${num(STOCK.products.length)} منتج</div></div>
    <div class="stat"><div class="k">قيمة البضاعة (بسعر الشراء)</div><div class="v">${money(T.value)}</div></div>
    <div class="stat ${T.negative ? 'bad' : ''}"><div class="k">أصناف بالسالب</div><div class="v">${num(T.negative)}</div></div>
    <div class="stat ${T.low ? 'warn' : ''}"><div class="k">قرب يخلص (≤ ${num(STOCK.low_limit)})</div><div class="v">${num(T.low)}</div></div>`;
  const badge = $('.js-neg'); badge.textContent = T.negative || ''; badge.classList.toggle('hidden', !T.negative);
  const q = $('#sSearch').value.trim().toLowerCase();
  const list = STOCK.products.map((p) => {
    let vars = p.variants;
    if (SFILTER === 'has') vars = vars.filter((v) => v.qty !== 0);
    if (SFILTER === 'neg') vars = vars.filter((v) => v.negative || v.low);
    if (q && !p.name.toLowerCase().includes(q)) vars = vars.filter((v) => `${v.color} ${v.size}`.toLowerCase().includes(q));
    return { ...p, vars };
  }).filter((p) => p.vars.length || (SFILTER === 'all' && (!q || p.name.toLowerCase().includes(q))));
  $('#sList').innerHTML = list.map((p) => `<div class="prod-box ${p.active ? '' : 'off'}">
      <div class="prod-head"><div><b>${esc(p.name)}</b> ${p.shopify_id ? '<span class="flag">🛒 Shopify</span>' : ''}${p.active ? '' : '<span class="flag">موقوف</span>'}
        <div class="muted small-note">سعر البيع ${money(p.sale_price)} · الألوان: ${esc(p.colors.join('، ') || NONE)} · المقاسات: ${esc(p.sizes.join('، ') || NONE)}</div></div>
        <div class="p-tot"><b>${num(p.qty)}</b> قطعة · ${money(p.value)}</div>
        <div class="acts"><button class="btn small ghost" data-pedit="${p.id}">تعديل</button><button class="btn small ok" data-padd="${p.id}">+ مخزون</button></div></div>
      ${p.vars.length ? `<div class="var-grid">${p.vars.map((v) => `<button class="var ${v.negative ? 'neg' : v.low ? 'low' : v.qty ? '' : 'zero'}" data-pid="${p.id}" data-c="${esc(v.color)}" data-s="${esc(v.size)}">
        <span class="vn">${esc(lbl(v.color))} · ${esc(lbl(v.size))}</span><b>${num(v.qty)}</b>
        <small>${v.lots.length ? v.lots.map((l) => `${esc(l.batch_no)}: ${num(l.remaining)}×${num(l.unit_cost)}`).join(' · ') : 'مفيش باتشات'}</small></button>`).join('')}</div>` : ''}
    </div>`).join('') || `<div class="empty">${STOCK.products.length ? 'مفيش نتايج' : 'مفيش منتجات لسه — دوس «اسحب من Shopify» أو «+ منتج»'}</div>`;
  $$('#sList [data-pedit]').forEach((b) => b.addEventListener('click', () => productForm(PRODUCTS.find((x) => x.id === Number(b.dataset.pedit)))));
  $$('#sList [data-padd]').forEach((b) => b.addEventListener('click', () => batchForm(Number(b.dataset.padd))));
  $$('#sList .var').forEach((b) => b.addEventListener('click', () => variantView(Number(b.dataset.pid), b.dataset.c, b.dataset.s)));
}
$('#pSync').addEventListener('click', (e) => act(e.currentTarget, () => api('/products/sync-shopify', { body: {} })).then((r) => r && loadStock()));
$('#pAdd').addEventListener('click', () => productForm(null));
$('#bAdd').addEventListener('click', () => batchForm());
$('#bAdd2').addEventListener('click', () => batchForm());
function productForm(p) {
  return formLoop({
    title: p ? `تعديل «${p.name}»` : 'منتج جديد',
    html: `<label>اسم المنتج<input name="name" value="${esc(p?.name || '')}" required autofocus></label>
      <label>الألوان <small class="muted">(واحد في كل سطر — فاضي = لا يوجد)</small><textarea name="colors" rows="3">${esc((p?.colors || []).join('\n'))}</textarea></label>
      <label>المقاسات <small class="muted">(واحد في كل سطر — فاضي = لا يوجد)</small><textarea name="sizes" rows="3">${esc((p?.sizes || []).join('\n'))}</textarea></label>
      <label>سعر البيع (ج)<input name="sale_price" type="number" min="0" step="any" value="${p?.sale_price ?? ''}" required></label>
      ${p ? `<label class="chk"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> المنتج شغال</label>${p.shopify_id ? '<p class="hint">🛒 مربوط بـ Shopify — أوردرات Shopify هتخصم منه (بالـ variant).</p>' : ''}` : ''}`,
  }, (v) => (p ? api('/products/' + p.id, { method: 'PUT', body: v }) : api('/products', { body: v }))).then((r) => r && loadStock());
}
async function variantView(pid, color, size) {
  const p = PRODUCTS.find((x) => x.id === pid);
  const ms = await api(`/stock/moves?product_id=${pid}&color=${encodeURIComponent(color)}&size=${encodeURIComponent(size)}`);
  const R = { batch: '📥 باتش', opening: '📥 رصيد افتتاحي', order: '🧾 أوردر', return: '↩️ مرتجع', writeoff: '🗑 خصم يدوي' };
  view(`${p?.name || ''} — ${lbl(color)} · ${lbl(size)}`, `
    <div class="actions" style="margin-bottom:12px"><button class="btn ok" id="vAdd">+ مخزون</button><button class="btn warn" id="vOff">🗑 خصم (تالف / جرد)</button></div>
    <div class="perf-wrap"><table class="perf"><thead><tr><th>الوقت</th><th>الحركة</th><th>الكمية</th><th>الباتش × السعر</th><th>مين</th></tr></thead><tbody>${ms.map((m) => `<tr>
      <td>${esc(dayTxt(String(m.created_at).slice(0, 10)))} ${hm(m.created_at)}</td><td>${R[m.reason] || esc(m.reason)}${m.note ? `<br><small class="muted">${esc(m.note)}</small>` : ''}</td>
      <td><b class="${m.qty < 0 ? 't-red' : 't-green'}">${m.qty > 0 ? '+' : ''}${num(m.qty)}</b></td><td>${m.pending ? '<span class="t-orange">بالسالب — مستني باتش</span>' : `${esc(m.batch_no || '—')} × ${num(m.unit_cost, 2)}`}</td><td>${esc(m.who)}</td></tr>`).join('') || '<tr><td colspan="5">مفيش حركات</td></tr>'}</tbody></table></div>`);
  $('#vAdd').addEventListener('click', () => { $('#view').close(); batchForm(pid, color, size); });
  $('#vOff').addEventListener('click', () => { $('#view').close(); formLoop({
    title: `خصم يدوي — ${p?.name} (${lbl(color)} · ${lbl(size)})`, ok: 'اخصم', danger: true,
    html: `<label>الكمية<input name="qty" type="number" min="1" required autofocus></label><label>السبب<input name="note" required placeholder="تالف / نقص في الجرد …"></label>`,
  }, (v) => api('/stock/writeoff', { body: { ...v, product_id: pid, color, size } })).then((r) => r && loadStock()); });
}

// ───── إضافة مخزون (باتش بكذا سطر) ─────
const optList = (arr) => (arr.length ? arr : ['']).map((x) => `<option value="${esc(x)}">${esc(lbl(x))}</option>`).join('');
function lineHtml(pid, color, size) {
  const prods = PRODUCTS.filter((p) => p.active || p.id === pid);
  return `<div class="b-line">
    <select class="bl-p" required><option value="">— المنتج —</option>${prods.map((p) => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <select class="bl-c" data-v="${esc(color || '')}"></select><select class="bl-s" data-v="${esc(size || '')}"></select>
    <input class="bl-q" type="number" min="1" placeholder="الكمية"><input class="bl-cost" type="number" min="0" step="any" placeholder="سعر الشراء">
    <button type="button" class="icon-btn bl-x" title="شيل السطر"><svg class="ic"><use href="#i-x"/></svg></button></div>`;
}
function wireLine(el) {
  const fill = () => {
    const p = PRODUCTS.find((x) => x.id === Number($('.bl-p', el).value));
    const c = $('.bl-c', el), s = $('.bl-s', el);
    c.innerHTML = optList(p?.colors || []); s.innerHTML = optList(p?.sizes || []);
    if (c.dataset.v) { c.value = c.dataset.v; c.dataset.v = ''; }
    if (s.dataset.v) { s.value = s.dataset.v; s.dataset.v = ''; }
  };
  $('.bl-p', el).addEventListener('change', fill);
  $('.bl-x', el).addEventListener('click', () => { if ($$('.b-line').length > 1) el.remove(); });
  fill();
}
function batchForm(pid = null, color = '', size = '') {
  if (!PRODUCTS.length) { toast('ضيف منتج الأول (أو اسحب من Shopify)', true); return; }
  return formLoop({
    title: 'إضافة مخزون (باتش)', ok: 'سجّل الباتش',
    html: `<div class="two"><label>رقم الباتش<input name="batch_no" required autofocus placeholder="مثلًا B-12"></label><label>التاريخ<input name="day" type="date" value="${cairoISO()}"></label></div>
      <div class="b-head"><span>المنتج</span><span>اللون</span><span>المقاس</span><span>الكمية</span><span>سعر الشراء</span><span></span></div>
      <div id="bLines">${lineHtml(pid, color, size)}</div>
      <button type="button" class="btn small ghost" id="bMore">+ سطر كمان</button>
      <div class="b-total" id="bTotal"></div>
      <label>ملاحظة<input name="note"></label>
      <label class="chk"><input type="checkbox" name="opening"> 📌 رصيد افتتاحي (بضاعة كانت موجودة قبل السيستم — من غير «صادر» في الحسابات)</label>`,
    onOpen: (f) => {
      $$('.b-line', f).forEach(wireLine);
      $('#bMore').addEventListener('click', () => { $('#bLines').insertAdjacentHTML('beforeend', lineHtml(null)); wireLine($$('.b-line').pop()); });
      const total = () => { const t = $$('.b-line', f).reduce((a, l) => a + (Number($('.bl-q', l).value) || 0) * (Number($('.bl-cost', l).value) || 0), 0); $('#bTotal').textContent = t ? `الإجمالي: ${money(t)}` : ''; };
      f.oninput = total;
    },
    collect: (f) => {
      const lines = $$('.b-line', f).map((l) => ({ product_id: $('.bl-p', l).value, color: $('.bl-c', l).value, size: $('.bl-s', l).value, qty: $('.bl-q', l).value, unit_cost: $('.bl-cost', l).value }))
        .filter((l) => l.product_id || l.qty);
      if (!lines.length) throw new Error('اختار منتج');
      return { lines };
    },
  }, (v) => api('/batches', { body: v })).then((r) => r && loadStock());
}
async function loadBatches() {
  const bs = await api('/batches');
  $('#bList').innerHTML = bs.map((b) => `<div class="prod-box">
      <div class="prod-head"><div><b>باتش ${esc(b.batch_no)}</b> ${b.opening ? '<span class="flag">📌 رصيد افتتاحي</span>' : '<span class="flag">صادر في الحسابات</span>'}
        <div class="muted small-note">${esc(dayTxt(b.day))} · ${esc(b.who)}${b.note ? ' · ' + esc(b.note) : ''}</div></div>
        <div class="p-tot"><b>${num(b.qty)}</b> قطعة · ${money(b.total)}<br><small class="muted">باقي ${num(b.remaining)}</small></div>
        <div class="acts">${isAdmin() && b.remaining === b.qty ? `<button class="btn small ghost danger-txt" data-bdel="${b.id}">مسح</button>` : ''}</div></div>
      <div class="perf-wrap"><table class="perf"><thead><tr><th>المنتج</th><th>اللون</th><th>المقاس</th><th>دخل</th><th>سعر الشراء</th><th>الباقي</th></tr></thead><tbody>${b.lines.map((l) => `<tr>
        <td>${esc(l.product)}</td><td>${esc(lbl(l.color))}</td><td>${esc(lbl(l.size))}</td><td>${num(l.qty_in)}</td><td>${num(l.unit_cost, 2)}</td><td><b>${num(l.remaining)}</b></td></tr>`).join('')}</tbody></table></div>
    </div>`).join('') || '<div class="empty">مفيش باتشات لسه</div>';
  $$('#bList [data-bdel]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('مسح الباتش', 'هتمسح الباتش ده؟ البضاعة بتاعته والصادر بتاعه في الحسابات هيتمسحوا.', 'امسح'))) return;
    act(b, () => api('/batches/' + b.dataset.bdel, { method: 'DELETE' })).then((r) => r && loadBatches());
  }));
}

// ═══════════ الإعدادات ═══════════
async function loadLogo() { const r = await api('/logo'); $('#logoImg').src = r.uri; $('#logoDel').classList.toggle('hidden', !r.custom); }
$('#logoUp').addEventListener('click', () => $('#logoFile').click());
$('#logoDel').addEventListener('click', (e) => act(e.currentTarget, () => api('/logo', { method: 'DELETE' })).then((r) => r && loadLogo()));
$('#logoFile').addEventListener('change', (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (f) act($('#logoUp'), async () => {
    // بنصغّره لـ 600 بكسل علشان الطباعة تبقى سريعة
    const img = await createImageBitmap(f).catch(() => { throw new Error('الملف مش صورة'); });
    const k = Math.min(1, 600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    const res = await fetch('api/logo', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: blob }), j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'حصل خطأ');
    return j;
  }).then((r) => r && loadLogo());
});
async function loadSettings() {
  loadLogo().catch((e) => toast(e.message, true));
  const s = await api('/settings');
  for (const [k, v] of Object.entries(s)) { const el = $(`#setForm [name="${k}"]`); if (el) el.value = v; }
  api('/whatsapp/status').then((r) => { $('#waState').textContent = r.link ? `${r.link.ok ? '✅' : '⚠️'} ${r.link.msg}` : ''; }).catch(() => {});
}
$('#setForm').addEventListener('submit', (e) => { e.preventDefault(); act(e.submitter, () => api('/settings', { body: formVals(e.target) })).then((r) => r && loadSettings()); });
// واتساب العملاء: يحفظ البيانات وبعدين يوصّل
$('#waConnect').addEventListener('click', async (e) => {
  const go = (force) => act(e.target, async () => { await api('/settings', { body: formVals($('#setForm')) }); return api('/whatsapp/connect', { body: { force } }); });
  const r = await go(false);
  if (r?.other && await confirmBox('الواتساب ده مربوط بسيستم تاني', `الردود دلوقتي بتروح لـ <bdi dir="ltr">${esc(r.other)}</bdi>. لو كمّلت هتيجي هنا بس، والسيستم التاني مش هيوصله حاجة.`, 'حوّلها هنا')) await go(true);
  if (r) loadSettings();
});
$('#waTest').addEventListener('click', () => formLoop({ title: 'رسالة تجربة', ok: 'ابعت', html: '<label>رقم الواتساب اللي هيستلم<input name="phone" type="tel" dir="ltr" placeholder="01xxxxxxxxx" required autofocus></label>' }, (v) => api('/whatsapp/test', { body: v })));

// ═══════════ التشغيل ═══════════
async function boot() {
  try { META = await api('/me'); } catch (e) { if (e.message !== 'سجّل دخول') toast(e.message, true); return; }
  ME = META.user;
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#meName').textContent = ME.name;
  $('#meTitle').textContent = `${ME.name}${ME.username ? ` (@${ME.username})` : ''}`;
  $$('[data-sec]').forEach((b) => b.classList.toggle('hidden', !can(b.dataset.sec)));
  $$('[data-admin]').forEach((b) => b.classList.toggle('hidden', !isAdmin()));
  paintAtt();
  clearInterval(tick); tick = setInterval(paintAtt, 30000);
  // التأكيد والطباعة والتسليم: مفيش فلاتر محفوظة بقصد (محدش يطبع أو يسلّم على فلتر قديم) — تاب التسليم بس
  hxKeep.start('u' + (ME.id ?? 'main'), {
    users: { bars: ['uTabs'], fields: ['payUser'] }, stock: { bars: ['sTabs', 'sFilter'], fields: ['sSearch'] },
    invoices: { bars: ['iTabs'], fields: ['iSearch', 'iBranch', 'iSource', 'iStatus', 'cSearch'] }, handover: { bars: ['hTabs'] },
    follow: { bars: ['fViews'], fields: ['fSearch', 'fShip', 'fOffice', 'fGov', 'fEmp'] }, reports: { bars: ['tTabs'], fields: ['tUser'] }, accounts: { fields: ['aDir', 'aCat'] },
  });
  openTab(location.hash.slice(1) || 'home');
}
// بعد ما كل ملفات الأقسام تتحمّل
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

// الأوبريشن بيتحفظ على الجهاز (public/sw.js) — البيانات بس اللي بتيجي من السيرفر كل مرة
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
