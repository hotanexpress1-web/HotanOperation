// ═══════════ لوحة الأوبريشن ═══════════
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('ar-EG'));
const money = (n) => `${num(Math.round(Number(n) || 0))} ج`;
const toDate = (s) => (s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z') : null);
function ago(s) {
  const d = toDate(s); if (!d) return '';
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return `من ${num(m)} د`;
  const h = Math.round(m / 60);
  if (h < 24) return `من ${num(h)} س`;
  return d.toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short' });
}
const when = (s) => { const d = toDate(s); return d ? d.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''; };
const dayTxt = (s) => { if (!s) return ''; if (!/^\d{4}-\d\d-\d\d$/.test(s)) return s; return new Date(s + 'T12:00:00Z').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }); };
const cairoISO = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + offsetDays * 86400000));

let ME = null, M = null; // المستخدم + القوايم الثابتة (الحالات/الأكشنز)
let curTab = null;
const role = () => ME?.role;
const isAdmin = () => role() === 'admin';
const ST = (s) => M.statuses[s] || { t: s, c: 'grey' };
const allowed = (a, o) => M.actions[a]?.allowed && M.actions[a].from.includes(o.status);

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
  if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['content-type'] = 'application/json'; }
  const res = await fetch('api' + path, init);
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

// النوافذ: قفل بالزرار أو بالضغط برّه
document.addEventListener('click', (e) => { const c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close(); });
$$('dialog').forEach((d) => d.addEventListener('click', (e) => {
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
}));

// نافذة عامة بفورم — بترجع القيم أو null
function form({ title, html, ok = 'حفظ', danger = false, onOpen }) {
  return new Promise((resolve) => {
    const d = $('#dlg');
    $('#dlgTitle').textContent = title;
    $('#dlgBody').innerHTML = html;
    $('#dlgErr').textContent = '';
    const okBtn = $('#dlgOk');
    okBtn.textContent = ok;
    okBtn.classList.toggle('danger', danger);
    okBtn.classList.toggle('primary', !danger);
    let done = false;
    const f = $('#dlgForm');
    const submit = async (e) => {
      e.preventDefault();
      const vals = Object.fromEntries(new FormData(f));
      for (const c of $$('input[type=checkbox]', f)) vals[c.name] = c.checked;
      d._resolve = null;
      done = true;
      cleanup();
      resolve({ vals, close: () => d.close(), err: (m) => { $('#dlgErr').textContent = m; } });
    };
    const onClose = () => { if (!done) resolve(null); cleanup(); };
    const cleanup = () => { f.removeEventListener('submit', submit); d.removeEventListener('close', onClose); };
    f.addEventListener('submit', submit);
    d.addEventListener('close', onClose);
    d.showModal();
    onOpen?.(d);
    setTimeout(() => $('#dlgBody [autofocus]')?.focus(), 50);
  });
}
// فورم بيفضل مفتوح لحد ما الحفظ ينجح
async function formLoop(opts, save) {
  let r = await form(opts);
  while (r) {
    const btn = $('#dlgOk');
    btn.disabled = true;
    try { const out = await save(r.vals); $('#dlg').close(); if (out?.message) toast(out.message); return out || true; }
    catch (e) { if (e.message === 'سجّل دخول') { $('#dlg').close(); return null; } $('#dlgErr').textContent = e.message; }
    finally { btn.disabled = false; }
    r = await new Promise((resolve) => {
      const f = $('#dlgForm'), d = $('#dlg');
      const submit = (e) => { e.preventDefault(); const vals = Object.fromEntries(new FormData(f)); for (const c of $$('input[type=checkbox]', f)) vals[c.name] = c.checked; cleanup(); resolve({ vals }); };
      const onClose = () => { cleanup(); resolve(null); };
      const cleanup = () => { f.removeEventListener('submit', submit); d.removeEventListener('close', onClose); };
      f.addEventListener('submit', submit); d.addEventListener('close', onClose);
    });
  }
  return null;
}
// أزرار الاختيارات السريعة جوه الفورم بتملى الخانة
document.addEventListener('click', (e) => {
  const q = e.target.closest('[data-fill]'); if (!q) return;
  e.preventDefault();
  const el = $(`[name="${q.dataset.fill}"]`, q.closest('form, .dlg-body'));
  if (el) { el.value = q.dataset.v; el.dispatchEvent(new Event('input')); }
});

// ───── الدخول ─────
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); stopLive(); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    await api('/login', { body: { username: e.target.username.value, password: e.target.password.value } });
    e.target.password.value = '';
    boot();
  } catch (err) { $('#loginErr').textContent = err.message; }
});
$$('.js-logout').forEach((b) => b.addEventListener('click', async () => { await api('/logout', { body: {} }).catch(() => {}); location.reload(); }));
$('#meBtn').addEventListener('click', () => $('#meSheet').showModal());

// ───── التابات ─────
const TABS = {
  home: { t: 'الشغل', load: () => loadHome() },
  orders: { t: 'الأوردرات', load: () => loadOrders() },
  picking: { t: 'قايمة التجهيز', load: () => loadPicking(), roles: ['admin', 'warehouse'] },
  stock: { t: 'الستوك', load: () => loadStock(), roles: ['admin', 'warehouse'] },
  team: { t: 'الفريق', load: () => loadTeam(), roles: ['admin'] },
  settings: { t: 'الإعدادات', load: () => loadSettings(), roles: ['admin'] },
};
$$('[data-tab]').forEach((b) => b.addEventListener('click', () => { $('#meSheet').close(); openTab(b.dataset.tab); }));
function openTab(tab, opts = {}) {
  if (!TABS[tab] || (TABS[tab].roles && !TABS[tab].roles.includes(role()))) tab = 'home';
  const changed = tab !== curTab;
  curTab = tab;
  $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('[data-page]').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  $('#pageTitle').textContent = TABS[tab].t;
  document.title = `${TABS[tab].t} · الأوبريشن`;
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  if (opts.queue !== undefined) Object.assign(OQ, { queue: opts.queue, status: '' });
  Promise.resolve().then(TABS[tab].load).catch((e) => { if (e?.message !== 'سجّل دخول') toast(e.message || 'حصل خطأ', true); });
}
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS[t] && t !== curTab) openTab(t); });

// ───── فلتر الأيام (الأرقام) ─────
const RANGE_LBL = { today: 'النهارده', yesterday: 'امبارح', '7d': 'آخر ٧ أيام', '30d': 'آخر ٣٠ يوم', all: 'الإجمالي' };
let RANGE = (() => { try { return RANGE_LBL[localStorage.getItem('ops_range')] ? localStorage.getItem('ops_range') : 'today'; } catch { return 'today'; } })();
function paintRange() { $$('.js-range [data-range]').forEach((b) => b.classList.toggle('on', b.dataset.range === RANGE)); }
$$('.js-range').forEach((bar) => bar.addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b || b.dataset.range === RANGE) return;
  RANGE = b.dataset.range; try { localStorage.setItem('ops_range', RANGE); } catch {}
  paintRange();
  (curTab === 'team' ? loadTeam() : loadHome()).catch((er) => toast(er.message, true));
}));

// ───── كارت الأوردر ─────
const waNum = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('0') ? '2' + d : d; };
function waText(o) {
  const items = (o.items || []).map((i) => `${i.qty}× ${i.title}${i.variant ? ` (${i.variant})` : ''}`).join('، ');
  return `أهلاً ${o.customer ? o.customer.split(' ')[0] : ''} 👋\nمعاك ${M.brand} — بنأكد معاك أوردر ${o.name}:\n${items}\nالإجمالي ${num(o.cod || o.amount)} ج (الدفع عند الاستلام).\nتمام نأكده ونشحنه؟`;
}
function itemsTxt(o) { return (o.items || []).map((i) => `<span>${num(i.qty)}× ${esc(i.title)}${i.variant ? ` · ${esc(i.variant)}` : ''}${i.weight ? ` · ⚖️${esc(i.weight)}` : ''}</span>`).join(''); }
function card(o) {
  const s = ST(o.status);
  const res = o.stock_state === 'reserved';
  const flags = [];
  if (res) flags.push('<span class="flag res" title="الكمية محجوزة من الستوك لحد ما يتسلم">محجوز</span>');
  if (o.dup_of) flags.push(`<span class="flag warn" title="فيه أوردر مفتوح تاني لنفس الرقم">🔁 متكرر ${esc(o.dup_of)}</span>`);
  if (o.call_attempts) flags.push(`<span class="flag">📵 ×${num(o.call_attempts)}</span>`);
  if (o.customer_orders > 1) flags.push(`<span class="flag" title="عدد أوردراته على المتجر">⭐ عميل قديم (${num(o.customer_orders)})</span>`);
  const due = ['no_answer', 'postponed'].includes(o.status) && o.next_call_at;
  const notes = [];
  if (o.report) notes.push(`<div class="oc-report">📝 ${esc(o.report)}</div>`);
  if (o.delivery_date && ['confirmed', 'ready', 'shipped', 'out_for_delivery'].includes(o.status)) notes.push(`<div class="oc-report">🗓 التسليم: ${esc(dayTxt(o.delivery_date))}</div>`);
  if (due) notes.push(`<div class="oc-report ${toDate(o.next_call_at) <= Date.now() ? 'bad' : ''}">⏰ نتصل ${toDate(o.next_call_at) <= Date.now() ? 'دلوقتي (الميعاد جه)' : when(o.next_call_at)}</div>`);
  if (o.tracking) notes.push(`<div class="oc-report bosta">🚚 ${esc(o.tracking)}${o.bosta_text ? ` · ${esc(o.bosta_text)}` : ''}${o.bosta_reason ? ` — ${esc(o.bosta_reason)}` : ''}</div>`);
  if (o.status === 'cancelled' && o.cancel_reason) notes.push(`<div class="oc-report bad">🚫 ${esc(o.cancel_reason)}</div>`);
  return `
  <article class="oc ${res ? 'res' : 'c-' + s.c}" data-id="${esc(o.id)}">
    <div class="oc-top"><b class="num">${esc(o.name)}</b><span class="st ${s.c}">${esc(s.t)}</span>${flags.join('')}<span class="ago">${ago(o.created_at)}</span></div>
    <div class="oc-cust"><span class="nm">${esc(o.customer || 'من غير اسم')}</span><span class="amt">${money(o.cod || o.amount)}${o.cod ? '' : ' <small>مدفوع</small>'}</span></div>
    <div class="oc-sub">📍 ${esc([o.province, o.city].filter(Boolean).join(' · ') || '—')}${o.phone ? ` · <span dir="ltr">${esc(o.phone)}</span>` : ''}</div>
    <div class="oc-items">${itemsTxt(o)}</div>
    ${notes.join('')}
    ${quickActs(o)}
  </article>`;
}
// أزرار سريعة على الكارت حسب الدور
function quickActs(o) {
  const b = [];
  const r = role();
  if ((r === 'support' || r === 'admin') && ['new', 'no_answer', 'postponed'].includes(o.status)) {
    if (o.phone) b.push(`<a class="btn small" href="tel:${esc(o.phone)}" data-stop><svg class="ic"><use href="#i-phone"/></svg> اتصل</a>`);
    if (o.phone) b.push(`<a class="btn small wa" href="https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(waText(o))}" target="_blank" rel="noopener" data-stop><svg class="ic"><use href="#i-wa"/></svg> واتساب</a>`);
  }
  for (const a of QUICK[r] || []) if (allowed(a, o)) b.push(`<button class="btn small ${ACT_CLS[a] || ''}" data-act="${a}">${esc(M.actions[a].t)}</button>`);
  if ((r === 'shipping' || r === 'admin') && o.tracking && M.bosta && ['shipped', 'out_for_delivery', 'delivery_failed', 'returned'].includes(o.status)) b.push('<button class="btn small ghost" data-bref title="اسحب الحالة من بوسطة">⟳ بوسطة</button>');
  return b.length ? `<div class="oc-acts">${b.join('')}</div>` : '';
}
const QUICK = {
  support: ['confirm', 'no_answer'],
  warehouse: ['ready', 'ship', 'return_received'],
  shipping: ['delivered', 'delivery_failed', 'returned'],
  admin: [],
};
const ACT_CLS = { confirm: 'ok', delivered: 'ok', ready: 'ok', no_answer: 'warn', delivery_failed: 'warn', returned: 'danger', cancel: 'danger', return_received: 'ok', ship: 'primary' };

function bindList(box, reload) {
  box.onclick = async (e) => {
    if (e.target.closest('[data-stop]')) return;
    const cardEl = e.target.closest('.oc'); if (!cardEl) return;
    const id = cardEl.dataset.id;
    const a = e.target.closest('[data-act]');
    if (a) { if (await runAction(id, a.dataset.act, a)) reload(); return; }
    if (e.target.closest('[data-bref]')) { if (await act(e.target.closest('[data-bref]'), () => api(`/orders/${encodeURIComponent(id)}/bosta/refresh`, { body: {} }))) reload(); return; }
    openOrder(id, reload);
  };
}

// ───── الأكشنز (فورم لكل واحد) ─────
const REASONS = {
  cancel: ['العميل لغى', 'الرقم غلط / مش موجود', 'أوردر متكرر', 'مش جاد', 'غالي عليه', 'مردش أكتر من مرة'],
  delivery_failed: ['العميل مردش على المندوب', 'العنوان غلط', 'طلب يأجل', 'التليفون مقفول'],
  returned: ['رفض الاستلام', 'مردش على المندوب', 'المقاس مش مظبوط', 'مش عاجبه المنتج', 'العنوان غلط'],
  no_answer: ['رن ومردش', 'مقفول', 'غير متاح', 'مشغول'],
  confirm: ['أكد كل حاجة', 'غيّر المقاس', 'غيّر العنوان', 'عايز يفتح الشحنة قبل الاستلام'],
};
const quick = (name, list) => `<div class="quick">${list.map((v) => `<button type="button" data-fill="${name}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
async function runAction(id, action, btn) {
  const o = (await api(`/orders/${encodeURIComponent(id)}`)).order;
  const A = M.actions[action];
  const head = `<div class="muted" style="margin-bottom:12px">${esc(o.name)} · ${esc(o.customer || '')} · ${money(o.cod || o.amount)}</div>`;
  const post = (body) => api(`/orders/${encodeURIComponent(id)}/action`, { body: { action, ...body } });
  // أكشنز بضغطة واحدة
  if (['ready', 'unready', 'out_for_delivery'].includes(action)) return act(btn, () => post({}));
  let html = head, okTxt = A.t.replace(/^\S+\s/, ''), danger = false;
  if (action === 'confirm') {
    const dd = [['النهارده', cairoISO(0)], ['بكره', cairoISO(1)], ['بعد بكره', cairoISO(2)]];
    html += `<label>ميعاد التسليم اللي اتفقتوا عليه<input type="date" name="delivery_date" value="${esc(o.delivery_date && /^\d{4}/.test(o.delivery_date) ? o.delivery_date : '')}"></label>
      <div class="quick">${dd.map(([t, v]) => `<button type="button" data-fill="delivery_date" data-v="${v}">${t}</button>`).join('')}</div>
      <label>التقرير (بيظهر قدام الأوردر)<textarea name="note" rows="2" placeholder="مثلًا: أكد المقاس XL، عايز التوصيل بعد ٥">${esc(o.report || '')}</textarea></label>${quick('note', REASONS.confirm)}`;
  } else if (action === 'no_answer') {
    html += `<p class="hint">هتتسجل محاولة رقم ${num((o.call_attempts || 0) + 1)}، والأوردر هيرجعلك في «محتاجين اتصال» بعد شوية.</p><label>ملاحظة (اختياري)<input name="note" placeholder="رن ومردش"></label>${quick('note', REASONS.no_answer)}`;
  } else if (action === 'postpone') {
    const at = (h) => { const d = new Date(Date.now() + h * 3600000); d.setSeconds(0, 0); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
    html += `<label>نكلمه إمتى؟<input type="datetime-local" name="when" required value="${at(3)}"></label>
      <div class="quick"><button type="button" data-fill="when" data-v="${at(1)}">بعد ساعة</button><button type="button" data-fill="when" data-v="${at(3)}">بعد ٣ ساعات</button><button type="button" data-fill="when" data-v="${at(24)}">بكره نفس الوقت</button></div>
      <label>ليه؟<input name="note" placeholder="مثلًا: في الشغل، قال كلمني بالليل"></label>`;
  } else if (action === 'ship') {
    html += `<label>رقم التتبع بتاع بوسطة<input name="tracking" dir="ltr" inputmode="numeric" placeholder="مثلًا 12345678" ${M.bosta ? '' : 'required'} autofocus></label>
      ${M.bosta ? '<p class="hint">أو سيبه فاضي واختار «اعمل شحنة على بوسطة» من صفحة الأوردر — الشحنة هتتعمل أوتوماتيك برقم تتبع.</p>' : '<p class="hint">اعمل الشحنة على داشبورد بوسطة وحط رقم التتبع هنا. (لو حطيت مفتاح بوسطة في الإعدادات الشحنة هتتعمل من هنا أوتوماتيك.)</p>'}
      <label>ملاحظة (اختياري)<input name="note"></label>`;
  } else if (action === 'cancel') {
    danger = true; okTxt = 'إلغاء الأوردر';
    html += `<p class="hint">الأوردر مش هيتمسح — هيتكتب عليه «ملغي» ويفضل موجود، والكمية المحجوزة هترجع للستوك.</p><label>سبب الإلغاء<textarea name="note" rows="2" required autofocus></textarea></label>${quick('note', REASONS.cancel)}`;
  } else if (action === 'delivered') {
    html += `<p class="hint">🎉 الكمية هتتخصم من الستوك دلوقتي${o.cod ? `، والمفروض بوسطة حصّلت ${money(o.cod)}` : ''}.</p><label>ملاحظة (اختياري)<input name="note"></label>`;
  } else if (action === 'delivery_failed' || action === 'returned') {
    if (action === 'returned') danger = true;
    html += `${action === 'returned' ? '<p class="hint">الأوردر هيستنى أمين المخازن يستلم المرتجع، وساعتها الكمية ترجع متاحة.</p>' : ''}<label>السبب<textarea name="note" rows="2" required autofocus></textarea></label>${quick('note', REASONS[action])}`;
  } else if (action === 'return_received') {
    html += `<p class="hint">اتأكد إن القطع سليمة. الكمية هترجع متاحة في الستوك.</p><label>ملاحظة (اختياري)<input name="note" placeholder="مثلًا: القطعة سليمة"></label>`;
  }
  return formLoop({ title: `${A.t} — ${o.name}`, html, ok: okTxt, danger }, (v) => post(v));
}

// ───── تفاصيل الأوردر ─────
let odReload = null;
async function openOrder(id, reload) {
  odReload = reload || null;
  const d = $('#od');
  if (!d.open) { $('#odBody').innerHTML = '<div class="loading"></div>'; $('#odTitle').textContent = ''; d.showModal(); }
  let r;
  try { r = await api(`/orders/${encodeURIComponent(id)}`); } catch (e) { d.close(); if (e.message !== 'سجّل دخول') toast(e.message, true); return; }
  const o = r.order, s = ST(o.status);
  $('#odTitle').innerHTML = `${esc(o.name)} <span class="st ${s.c}">${esc(s.t)}</span>`;
  const acts = Object.keys(M.actions).filter((a) => allowed(a, o));
  const kv = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const canEdit = ['support', 'admin', 'shipping'].includes(role());
  $('#odBody').innerHTML = `
    ${o.dup_of ? `<div class="dup-warn">🔁 فيه أوردر مفتوح تاني لنفس الرقم: ${esc(o.dup_of)} — اتأكد إنه مش متكرر قبل ما تأكد</div>` : ''}
    <div class="od-sec">
      <h4>👤 العميل ${canEdit ? '<button class="btn small ghost" id="odEdit">✏️ عدّل</button>' : ''}</h4>
      <dl class="od-kv">
        ${kv('الاسم', esc(o.customer || '—'))}
        ${kv('التليفون', o.phone ? `<span dir="ltr">${esc(o.phone)}</span>` : '<span class="t-orange">مفيش رقم — فعّل Protected customer data في Shopify</span>')}
        ${kv('تليفون تاني', o.phone2 ? `<span dir="ltr">${esc(o.phone2)}</span>` : '')}
        ${kv('العنوان', esc([o.address, o.city, o.province].filter(Boolean).join('، ') || '—'))}
        ${kv('ملاحظة العميل', esc(o.customer_note || ''))}
        ${kv('ميعاد التسليم', esc(dayTxt(o.delivery_date)))}
        ${kv('أوردراته', o.customer_orders > 1 ? `${num(o.customer_orders)} على المتجر` : '')}
        ${kv('جه من', o.creative ? `إعلان C${o.creative.id} · ${esc(o.creative.product)}` : esc(o.source || ''))}
      </dl>
      ${o.phone ? `<div class="od-call"><a class="btn" href="tel:${esc(o.phone)}"><svg class="ic"><use href="#i-phone"/></svg> اتصل</a><a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(waText(o))}"><svg class="ic"><use href="#i-wa"/></svg> واتساب</a>${o.phone2 ? `<a class="btn" href="tel:${esc(o.phone2)}">📞 الرقم التاني</a>` : ''}</div>` : ''}
      ${r.history.length ? `<p class="muted" style="margin:10px 0 0">أوردرات تانية لنفس الرقم: ${r.history.map((h) => `${esc(h.name)} (${esc(ST(h.status).t)})`).join('، ')}</p>` : ''}
    </div>
    <div class="od-sec">
      <h4>🛍 القطع <span class="muted">${money(o.amount)}${o.shipping ? ` شامل شحن ${money(o.shipping)}` : ''} · ${o.cod ? `تحصيل ${money(o.cod)}` : 'مدفوع'}</span></h4>
      ${r.items.map((i) => `<div class="od-item"><div><b>${num(i.qty)}× ${esc(i.title)}</b><small>${esc(i.variant || '')}${i.weight ? ` · الوزن ${esc(i.weight)} كجم` : ''}${i.sku ? ` · ${esc(i.sku)}` : ''}</small></div>
        <div class="muted" title="الستوك">${i.stock.tracked ? `المتاح ${num(i.stock.available)}${i.stock.available < 0 ? ' ⚠️' : ''}` : '<span class="untracked">الستوك متسجلش</span>'}</div></div>`).join('')}
      <p class="muted" style="margin:8px 0 0">${o.stock_state === 'reserved' ? '🟠 الكمية محجوزة من الستوك لحد ما يتسلم' : o.stock_state === 'deducted' ? '✅ الكمية اتخصمت من الستوك' : '⚪ مش محسوب على الستوك'}</p>
    </div>
    ${o.tracking || (M.bosta && allowed('ship', o)) ? `<div class="od-sec">
      <h4>🚚 بوسطة</h4>
      ${o.tracking ? `<dl class="od-kv">${kv('رقم التتبع', `<a href="${esc(o.track_url)}" target="_blank" rel="noopener" dir="ltr">${esc(o.tracking)}</a>`)}${kv('الحالة', esc(o.bosta_text || '—'))}${kv('السبب', esc(o.bosta_reason || ''))}${kv('آخر تحديث', o.bosta_at ? ago(o.bosta_at) : '')}</dl>
        ${M.bosta ? '<div class="od-call"><button class="btn ghost" id="odBref">⟳ اسحب الحالة من بوسطة</button></div>' : ''}`
        : '<button class="btn primary" id="odBosta" style="width:100%">🚚 اعمل شحنة على بوسطة (رقم تتبع أوتوماتيك)</button>'}
    </div>` : ''}
    ${acts.length ? `<div class="od-sec"><h4>⚡ الخطوة الجاية</h4><div class="od-acts">${acts.map((a) => `<button class="btn ${ACT_CLS[a] || ''}" data-oact="${a}">${esc(M.actions[a].t)}</button>`).join('')}</div></div>` : ''}
    <div class="od-sec">
      <h4>📝 ملاحظة / تقرير</h4>
      <div class="note-box"><textarea id="odNote" rows="1" placeholder="اكتب اللي حصل مع العميل أو الشحنة…"></textarea><button class="btn primary" id="odNoteBtn">سجّل</button></div>
      ${['support', 'admin'].includes(role()) ? '<label class="chk"><input type="checkbox" id="odReport" checked> تظهر كتقرير قدام الأوردر</label>' : ''}
    </div>
    ${isAdmin() ? `<div class="od-sec"><h4>👑 تغيير الحالة يدوي (لتصليح غلطة)</h4><div class="note-box"><select id="odForce">${Object.entries(M.statuses).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${esc(v.t)}</option>`).join('')}</select><button class="btn" id="odForceBtn">غيّر</button></div><p class="hint" style="margin:6px 0 0">الستوك بيتظبط مع الحالة (اتسلم = يتخصم).</p></div>` : ''}
    <div class="od-sec"><h4>🕓 اللي حصل</h4><ul class="tl">${r.events.map((e) => `<li class="k-${esc(e.kind)}"><span class="who">${esc(e.who)}</span> ${e.to_status && e.to_status !== e.from_status ? `← <span class="st ${ST(e.to_status).c}">${esc(ST(e.to_status).t)}</span>` : ''} <span class="when">${when(e.created_at)}</span>${e.text ? `<div class="txt">${esc(e.text)}</div>` : ''}</li>`).join('')}</ul></div>`;

  const refresh = () => { openOrder(id, odReload); odReload?.(); refreshBadges(); };
  $$('[data-oact]', d).forEach((b) => b.onclick = async () => { if (await runAction(id, b.dataset.oact, b)) refresh(); });
  $('#odNoteBtn').onclick = async (e) => {
    const text = $('#odNote').value.trim(); if (!text) return;
    if (await act(e.target, () => api(`/orders/${encodeURIComponent(id)}/note`, { body: { text, report: $('#odReport')?.checked } }))) refresh();
  };
  if ($('#odBosta')) $('#odBosta').onclick = async (e) => { if (await act(e.target, () => api(`/orders/${encodeURIComponent(id)}/bosta`, { body: {} }))) refresh(); };
  if ($('#odBref')) $('#odBref').onclick = async (e) => { if (await act(e.target, () => api(`/orders/${encodeURIComponent(id)}/bosta/refresh`, { body: {} }))) refresh(); };
  if ($('#odForceBtn')) $('#odForceBtn').onclick = async (e) => {
    const to = $('#odForce').value; if (to === o.status) return;
    const ok = await formLoop({ title: `${o.name}: «${ST(o.status).t}» ← «${ST(to).t}»`, ok: 'غيّر الحالة', html: `<p class="hint">${to === 'delivered' ? 'الكمية هتتخصم من الستوك.' : o.status === 'delivered' ? 'الكمية اللي اتخصمت هترجع للستوك.' : 'الستوك هيتظبط مع الحالة الجديدة.'}</p><label>السبب${to === 'cancelled' ? '' : ' (اختياري)'}<input name="note" ${to === 'cancelled' ? 'required' : ''} autofocus></label>` },
      (v) => api(`/orders/${encodeURIComponent(id)}/force`, { body: { status: to, note: v.note } }));
    if (ok) refresh();
  };
  if ($('#odEdit')) $('#odEdit').onclick = async () => {
    const ok = await formLoop({ title: `تعديل بيانات ${o.name}`, html: `
      <div class="two"><label>التليفون<input name="phone" dir="ltr" inputmode="tel" value="${esc(o.phone || '')}"></label><label>تليفون تاني<input name="phone2" dir="ltr" inputmode="tel" value="${esc(o.phone2 || '')}"></label></div>
      <label>العنوان<textarea name="address" rows="2">${esc(o.address || '')}</textarea></label>
      <div class="two"><label>المنطقة<input name="city" value="${esc(o.city || '')}"></label><label>المحافظة<input name="province" value="${esc(o.province || '')}"></label></div>
      <label>ميعاد التسليم<input type="date" name="delivery_date" value="${esc(/^\d{4}/.test(o.delivery_date || '') ? o.delivery_date : '')}"></label>` },
    (v) => api(`/orders/${encodeURIComponent(id)}/edit`, { body: v }));
    if (ok) refresh();
  };
}

// ───── الرئيسية: الشغل ─────
const HOME_Q = { support: 'to_call', warehouse: 'to_prepare', shipping: 'problems', admin: 'to_call' };
const HELLO = {
  support: 'كلّمي العملاء الجداد، أكدي الأوردر وميعاد التسليم، واكتبي تقرير قدام كل أوردر.',
  warehouse: 'جهّز الأوردرات اللي اتأكدت، سلّمها لبوسطة، واستلم المرتجعات.',
  shipping: 'تابعي الشحنات مع بوسطة: اللي اتسلم، واللي فيه مشكلة، والمرتجع.',
  admin: 'نظرة على كل الشغل والأرقام.',
};
let SUM = null;
async function loadHome() {
  SUM = await api('/summary?range=' + RANGE);
  paintBadges(SUM);
  const h = new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hour12: false });
  $('#hello').innerHTML = `<h2>${Number(h) < 12 ? 'صباح الخير' : 'مساء الخير'} يا ${esc(ME.name)} ${M.roles[role()].icon}</h2><div class="muted">${HELLO[role()]}</div>`;
  const hot = ['to_call', 'to_prepare', 'to_ship', 'problems', 'returns'];
  $('#queues').innerHTML = SUM.queues.filter((q) => q.n !== null).map((q) => `<button class="q-card ${!q.n ? 'zero' : q.key === 'problems' || q.key === 'returns' ? 'bad' : hot.includes(q.key) ? 'hot' : ''}" data-q="${q.key}"><div class="n">${num(q.n)}</div><div class="t">${esc(q.t)}</div></button>`).join('')
    + (isAdmin() || role() === 'warehouse' ? `<button class="q-card ${SUM.lowStock ? 'bad' : 'zero'}" data-goto="stock"><div class="n">${num(SUM.lowStock)}</div><div class="t">أصناف قربت تخلص</div></button>` : '');
  $$('#queues [data-q]').forEach((b) => b.onclick = () => openTab('orders', { queue: b.dataset.q }));
  $$('#queues [data-goto]').forEach((b) => b.onclick = () => openTab(b.dataset.goto));
  // الأرقام: للأدمن كاملة، وللباقي أرقام النهارده
  $('#kpiBox').classList.toggle('hidden', !isAdmin());
  if (isAdmin()) {
    const k = SUM.kpi;
    const pct = (v) => (v == null ? '—' : num(v) + '٪');
    $('#kpis').innerHTML = `
      <div class="stat"><div class="k">🛒 أوردرات — ${esc(k.range.label)}</div><div class="v">${num(k.total)}</div><div class="s">${num(k.pending)} لسه متأكدتش · قيمة ${money(k.value)}</div></div>
      <div class="stat ${k.confirm_rate != null && k.confirm_rate < 60 ? 'warn' : ''}"><div class="k">✅ نسبة التأكيد</div><div class="v">${pct(k.confirm_rate)}</div><div class="s">${num(k.confirmed)} اتأكد · ${num(k.cancelled)} اتلغى</div></div>
      <div class="stat good"><div class="k">🎉 نسبة التسليم</div><div class="v">${pct(k.delivery_rate)}</div><div class="s">${num(k.delivered)} اتسلم من ${num(k.delivered + k.returned)} خلصوا</div></div>
      <div class="stat ${k.return_rate > 25 ? 'bad' : ''}"><div class="k">↩️ نسبة المرتجع</div><div class="v">${pct(k.return_rate)}</div><div class="s">${num(k.returned)} مرتجع</div></div>
      <div class="stat"><div class="k">💵 اتحصّل (اتسلم)</div><div class="v">${money(k.collected)}</div><div class="s">فلوس الأوردرات اللي اتسلمت</div></div>`;
  }
  const qk = HOME_Q[role()];
  const qq = SUM.queues.find((q) => q.key === qk);
  $('#homeQTitle').textContent = qq ? `${qq.t} (${num(qq.n)})` : 'الشغل';
  $('#homeAll').onclick = () => openTab('orders', { queue: qk });
  const r = await api('/orders?queue=' + qk);
  $('#homeList').innerHTML = r.orders.length ? r.orders.slice(0, 30).map(card).join('') : '<div class="empty">👌 مفيش حاجة مستنياك دلوقتي</div>';
  bindList($('#homeList'), loadHome);
}

// ───── كل الأوردرات ─────
const OQ = { queue: null, status: '', q: '' };
async function loadOrders() {
  if (OQ.queue === null) OQ.queue = 'open';
  if (!SUM) SUM = await api('/summary?range=' + RANGE);
  $('#oQueues').innerHTML = SUM.queues.map((q) => `<button data-q="${q.key}" class="${OQ.queue === q.key && !OQ.status ? 'on' : ''}">${esc(q.t)}${q.n != null ? ` <i>${num(q.n)}</i>` : ''}</button>`).join('');
  $('#oStatuses').innerHTML = Object.entries(M.statuses).map(([k, v]) => `<button data-s="${k}" class="${OQ.status === k ? 'on' : ''}"><span class="st ${v.c}" style="padding:0 6px">●</span>${esc(v.t)}${SUM.byStatus[k] ? ` <i>${num(SUM.byStatus[k])}</i>` : ''}</button>`).join('');
  const p = new URLSearchParams();
  if (OQ.status) p.set('status', OQ.status); else if (OQ.queue) p.set('queue', OQ.queue);
  if (OQ.q) p.set('q', OQ.q);
  const r = await api('/orders?' + p);
  $('#oCount').textContent = `${num(r.total)} أوردر${r.total >= 300 ? ' (أول ٣٠٠ — استخدم البحث)' : ''}`;
  $('#oList').innerHTML = r.orders.length ? r.orders.map(card).join('') : `<div class="empty">${OQ.q ? 'مفيش نتايج للبحث ده' : 'مفيش أوردرات هنا'}</div>`;
  bindList($('#oList'), loadOrders);
}
$('#oQueues').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; OQ.queue = b.dataset.q; OQ.status = ''; loadOrders().catch((er) => toast(er.message, true)); });
$('#oStatuses').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; OQ.status = OQ.status === b.dataset.s ? '' : b.dataset.s; loadOrders().catch((er) => toast(er.message, true)); });
let sT = null;
$('#oSearch').addEventListener('input', (e) => { clearTimeout(sT); sT = setTimeout(() => { OQ.q = e.target.value.trim(); if (OQ.q) { OQ.queue = 'all'; OQ.status = ''; } loadOrders().catch((er) => toast(er.message, true)); }, 300); });
$('#oSync').addEventListener('click', async (e) => { if (await act(e.target.closest('button'), () => api('/sync', { body: {} }))) { SUM = null; loadOrders(); } });

// ───── التجهيز ─────
async function loadPicking() {
  const r = await api('/picking');
  $('#pickList').innerHTML = r.items.length
    ? `<p class="muted">${num(r.orders)} أوردر · ${num(r.items.reduce((a, i) => a + i.qty, 0))} قطعة</p>` + r.items.map((i) => {
      const short = i.stock.tracked && i.stock.on_hand < i.qty;
      return `<div class="pick ${short ? 'short' : ''}"><div class="q">${num(i.qty)}</div><div class="nm"><b>${esc(i.title)}</b><small>${esc(i.variant || '')} · ${num(i.orders)} أوردر: ${esc(i.names)}</small></div>
        <div class="muted">${i.stock.tracked ? `في المخزن ${num(i.stock.on_hand)}${short ? ' ⚠️ مش مكفي' : ''}` : ''}</div></div>`;
    }).join('')
    : '<div class="empty">👌 مفيش أوردرات مستنية تجهيز</div>';
}

// ───── الستوك ─────
let STOCK = null, stFilter = 'all';
async function loadStock() {
  STOCK = await api('/stock');
  $$('.admin-only').forEach((x) => x.classList.toggle('hidden', !isAdmin()));
  const t = STOCK.totals;
  $('#stTotals').innerHTML = `
    <div class="stat"><div class="k">📦 الموجود في المخزن</div><div class="v">${num(t.on_hand)}</div><div class="s">قطعة</div></div>
    <div class="stat"><div class="k">🟠 محجوز لأوردرات</div><div class="v t-orange">${num(t.reserved)}</div><div class="s">اتطلب ولسه متسلمش</div></div>
    <div class="stat ${t.low ? 'bad' : ''}"><div class="k">⚠️ قرب يخلص</div><div class="v">${num(t.low)}</div><div class="s">صنف (الحد ${num(STOCK.low_default)} قطع)</div></div>`;
  renderStock();
}
function renderStock() {
  const q = $('#stSearch').value.trim().toLowerCase();
  const rows = STOCK.items.filter((s) => (!q || `${s.title} ${s.variant} ${s.sku}`.toLowerCase().includes(q))
    && (stFilter === 'all' || (stFilter === 'low' && s.low) || (stFilter === 'res' && s.reserved > 0)));
  $('#stList').innerHTML = rows.length ? rows.map((s) => `
    <div class="sti ${s.low ? 'low' : ''}" data-key="${esc(s.key)}">
      <div class="nm"><b>${esc(s.title || '؟')}</b><small>${esc(s.variant || 'من غير مقاس/لون')}${s.sku ? ' · ' + esc(s.sku) : ''}${s.tracked ? '' : ' · <span class="untracked">لسه متحطلوش كمية</span>'}</small></div>
      <div class="num"><b>${num(s.on_hand)}</b><small>موجود</small></div>
      <div class="num res"><b>${num(s.reserved)}</b><small>محجوز</small></div>
      <div class="num av"><b>${s.tracked ? num(s.available) : '—'}</b><small>متاح</small></div>
      <div class="acts">${isAdmin() ? '<button class="btn small primary" data-st="add">+ زوّد</button><button class="btn small ghost" data-st="set" title="جرد / تصليح">✎</button>' : ''}<button class="btn small ghost" data-st="moves" title="الحركة">🕓</button></div>
    </div>`).join('') : `<div class="empty">${STOCK.items.length ? 'مفيش أصناف بالفلتر ده' : 'مفيش أصناف لسه — هتظهر أول ما أوردر ييجي، أو دوس «اسحب الأصناف من Shopify»'}</div>`;
}
$('#stSearch').addEventListener('input', () => STOCK && renderStock());
$('#stFilter').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; stFilter = b.dataset.v; $$('#stFilter button').forEach((x) => x.classList.toggle('on', x === b)); renderStock(); });
$('#stSync').addEventListener('click', async (e) => { if (await act(e.target, () => api('/stock/sync-shopify', { body: {} }))) loadStock(); });
$('#stList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-st]'); if (!b) return;
  const key = b.closest('.sti').dataset.key;
  const s = STOCK.items.find((x) => x.key === key);
  const name = `${s.title || ''}${s.variant ? ' — ' + s.variant : ''}`;
  if (b.dataset.st === 'moves') {
    const m = await api('/stock/moves?key=' + encodeURIComponent(key));
    await form({ title: `حركة ${name}`, ok: 'تمام', html: m.length ? `<ul class="tl">${m.map((x) => `<li><b class="${x.delta > 0 ? 'pos' : 'neg'}">${x.delta > 0 ? '+' : ''}${num(x.delta)}</b> ${esc(x.reason || '')}${x.order_name ? ` (${esc(x.order_name)})` : ''} — <span class="who">${esc(x.who)}</span> <span class="when">${when(x.created_at)}</span>${x.note ? `<div class="txt">${esc(x.note)}</div>` : ''}</li>`).join('')}</ul>` : '<div class="empty">مفيش حركة لسه</div>' });
    $('#dlg').close();
    return;
  }
  const set = b.dataset.st === 'set';
  const ok = await formLoop({ title: set ? `جرد: ${name}` : `زوّد: ${name}`, ok: set ? 'احفظ الكمية' : 'زوّد', html: `
    <p class="hint">الموجود دلوقتي <b>${num(s.on_hand)}</b> · محجوز <b class="t-orange">${num(s.reserved)}</b> · متاح <b>${num(s.available)}</b></p>
    <label>${set ? 'الكمية الموجودة فعلًا بعد العد' : 'هتزوّد كام قطعة؟'}<input type="number" name="qty" min="${set ? 0 : 1}" required autofocus inputmode="numeric"></label>
    <label>${set ? 'السبب' : 'ملاحظة (اختياري)'}<input name="note" ${set ? 'required' : ''} placeholder="${set ? 'جرد آخر الشهر' : 'مثلًا: بضاعة جديدة من المصنع'}"></label>
    <label>تنبيه لما المتاح يوصل لـ (فاضي = ${num(STOCK.low_default)})<input type="number" name="low_alert" min="0" value="${s.low_alert ?? ''}"></label>` },
  async (v) => {
    if (String(v.low_alert) !== String(s.low_alert ?? '')) await api('/stock/alert', { body: { key, low_alert: v.low_alert } });
    return api('/stock/adjust', { body: { key, qty: v.qty, note: v.note, mode: set ? 'set' : 'add' } });
  });
  if (ok) loadStock();
});

// ───── الفريق ─────
const KIND_T = { confirm: '✅ أكد', no_answer: '📵 مردش', postpone: '🕒 أجّل', cancel: '🚫 لغى', ready: '📦 جهّز', ship: '🚚 شحن', delivered: '🎉 سلّم', delivery_failed: '⚠️ مشكلة', returned: '↩️ مرتجع', return_received: '📥 استلم مرتجع', note: '📝 ملاحظات' };
async function loadTeam() {
  const [users, perf] = await Promise.all([api('/users'), api('/team?range=' + RANGE)]);
  $('#users').innerHTML = users.length ? users.map((u) => `
    <div class="user ${u.active ? '' : 'off'}" data-id="${u.id}">
      <div class="av">${M.roles[u.role]?.icon || '👤'}</div>
      <div class="info"><b>${esc(u.name)}</b><small>${esc(M.roles[u.role]?.t || u.role)} · <span dir="ltr">${esc(u.username)}</span></small><small>${u.active ? (u.last_login ? 'آخر دخول ' + ago(u.last_login) : 'لسه مدخلش') : '⛔ موقوف'}</small></div>
      <button class="btn small ghost" data-uedit>تعديل</button>
    </div>`).join('') : '<div class="empty">ضيف الموظفين: أمين المخازن، وخدمة العملاء، ومتابعة الشحن</div>';
  const kinds = Object.keys(KIND_T).filter((k) => perf.team.some((u) => u.acts[k]));
  $('#perf').innerHTML = perf.team.length && kinds.length ? `<div class="perf-wrap"><table class="perf"><thead><tr><th>الموظف</th>${kinds.map((k) => `<th>${KIND_T[k]}</th>`).join('')}<th>الإجمالي</th></tr></thead><tbody>
    ${perf.team.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small class="muted">${esc(M.roles[u.role]?.t || '')}</small></td>${kinds.map((k) => `<td>${num(u.acts[k] || 0)}</td>`).join('')}<td><b>${num(u.total)}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">مفيش شغل متسجل في الفترة دي</div>';
}
const roleOpts = (cur) => Object.entries(M.roles).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.icon} ${esc(v.t)}</option>`).join('');
$('#addUser').addEventListener('click', async () => {
  const ok = await formLoop({ title: 'موظف جديد', ok: 'اعمل اليوزر', html: `
    <label>اسم الموظف<input name="name" required autofocus placeholder="مثلًا: سارة"></label>
    <label>الدور<select name="role" required><option value="">— اختار —</option>${roleOpts('')}</select></label>
    <div class="two"><label>اسم المستخدم (إنجليزي)<input name="username" dir="ltr" autocapitalize="off" required placeholder="sara"></label>
    <label>كلمة السر<input name="password" dir="ltr" required minlength="6" value="${Math.random().toString(36).slice(2, 10)}"></label></div>
    <p class="hint">ابعت للموظف: الرابط + اسم المستخدم + كلمة السر. يقدر يدخل من الموبايل.</p>` },
  (v) => api('/users', { body: v }));
  if (ok) loadTeam();
});
$('#users').addEventListener('click', async (e) => {
  if (!e.target.closest('[data-uedit]')) return;
  const id = e.target.closest('.user').dataset.id;
  const u = (await api('/users')).find((x) => String(x.id) === id);
  const ok = await formLoop({ title: `تعديل ${u.name}`, html: `
    <label>الاسم<input name="name" value="${esc(u.name)}" required></label>
    <label>الدور<select name="role">${roleOpts(u.role)}</select></label>
    <label>كلمة سر جديدة (فاضي = زي ما هي)<input name="password" dir="ltr" minlength="6" autocomplete="new-password"></label>
    <label class="chk"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> شغال (لو شلتها مش هيقدر يدخل)</label>` },
  (v) => api('/users/' + id, { method: 'PUT', body: { name: v.name, role: v.role, active: v.active, ...(v.password ? { password: v.password } : {}) } }));
  if (ok) loadTeam();
});

// ───── الإعدادات ─────
async function loadSettings() {
  const s = await api('/settings');
  const f = $('#setForm');
  for (const k of ['bosta_api_key', 'bosta_package_desc', 'ops_low_stock', 'ops_recall_hours']) f[k].value = s[k] ?? '';
  const copy = (v) => `<div class="copy"><code>${esc(v)}</code><button type="button" class="btn small ghost" data-copy="${esc(v)}">نسخ</button></div>`;
  $('#bostaHook').innerHTML = s.bosta_webhook_url ? `الشحنات اللي بتتعمل من هنا بتبعت حالتها لوحدها. لو بتعمل شحنات من داشبورد بوسطة كمان، حط ده في Settings ← API Integration ← Set Up Your Webhook:<br>الرابط:${copy(s.bosta_webhook_url)}Authorization Key: الاسم <code>Authorization</code> والقيمة:${copy(s.bosta_webhook_secret)}` : '';
  $('#shopHook').innerHTML = `الأوردرات من Shopify: ${s.shopify_webhook ? esc(s.shopify_webhook) : '⏳ لسه متسجلتش'} — وكمان بتتسحب كل دقيقتين احتياطي.`;
}
$('#setForm').addEventListener('click', (e) => { const c = e.target.closest('[data-copy]'); if (c) { navigator.clipboard?.writeText(c.dataset.copy); toast('اتنسخ ✅'); } });
$('#setForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (await act(e.submitter, () => api('/settings', { body: v }))) { loadSettings(); const me = await api('/me'); M.bosta = me.bosta; }
});
$('#testBosta').addEventListener('click', (e) => act(e.target, () => api('/settings/test-bosta', { body: {} })));

// ───── التحديث اللحظي ─────
let liveT = null, lastNew = null;
// الرقم الأحمر على «الشغل» = اللي مستني الدور ده
const WORK_Q = { support: ['to_call'], warehouse: ['to_prepare', 'to_ship', 'returns'], shipping: ['problems', 'returns'], admin: ['to_call', 'to_prepare', 'problems'] };
function paintBadges(s) {
  const work = s.queues.filter((q) => (WORK_Q[role()] || []).includes(q.key)).reduce((a, q) => a + (q.n || 0), 0);
  $$('.js-work').forEach((b) => { b.textContent = work ? num(work) : ''; b.classList.toggle('hidden', !work); });
  $$('.js-low').forEach((b) => { b.textContent = s.lowStock ? num(s.lowStock) : ''; b.classList.toggle('hidden', !s.lowStock); });
  const n = s.byStatus.new || 0;
  if (lastNew !== null && n > lastNew && ['support', 'admin'].includes(role())) toast(`🔔 وصل ${num(n - lastNew)} أوردر جديد`);
  lastNew = n;
}
async function refreshBadges() { try { SUM = await api('/summary?range=' + RANGE); paintBadges(SUM); } catch {} }
function startLive() {
  stopLive();
  liveT = setInterval(async () => {
    if (document.hidden) return;
    await refreshBadges();
    // منحدّثش القايمة واليوزر فاتح نافذة
    if ($$('dialog[open]').length) return;
    if (curTab === 'home') loadHome().catch(() => {});
    else if (curTab === 'orders') loadOrders().catch(() => {});
  }, 25000);
  $('#liveDot').classList.remove('off');
}
function stopLive() { clearInterval(liveT); liveT = null; $('#liveDot')?.classList.add('off'); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && ME && curTab) { refreshBadges(); if (curTab === 'home') loadHome().catch(() => {}); } });

// ───── البداية ─────
async function boot() {
  try {
    M = await api('/me');
  } catch { return; }
  ME = M.user;
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#meIcon').textContent = M.roles[ME.role]?.icon || '👤';
  $('#meName').textContent = ME.name;
  $('#meTitle').textContent = `${ME.name} — ${M.roles[ME.role]?.t || ''}`;
  $$('[data-roles]').forEach((el) => el.classList.toggle('hidden', !el.dataset.roles.split(',').includes(ME.role)));
  // رابط لوحة الإعلانات: نفس الدومين من غير operation.
  const ads = location.hostname.startsWith('operation.') ? `${location.protocol}//${location.hostname.replace(/^operation\./, 'ads.')}/` : '/';
  $('#adsLink').href = ads;
  paintRange();
  openTab(location.hash.slice(1) || 'home');
  startLive();
}
boot();

// ───── بكرة الماوس متغيّرش أي رقم (أو قايمة) متعلّم عليه: الخانة بتسيب التركيز والصفحة بتتحرك عادي — في أي مكان في الموقع ─────
document.addEventListener('wheel', () => {
  const el = document.activeElement;
  if (el?.matches?.('input[type=number], select')) el.blur();
}, { capture: true, passive: true });
