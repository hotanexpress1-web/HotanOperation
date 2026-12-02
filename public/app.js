const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('ar-EG'));

const MODES = {
  active: { label: '🟢 نشط', hint: 'Claude بيعمل كريتف جديد كل يوم وبيحلل' },
  analyze_only: { label: '🟡 تحليل بس', hint: 'الإعلانات الحالية شغالة وبتتحلل — من غير كريتف جديد' },
  off: { label: '🔴 مقفول', hint: 'مفيش كريتف جديد ولا تحليل' },
};
const STATUS = { live: 'شغال', paused: 'متوقف', failed: 'فشل', draft: 'مسودة', publishing: 'بيتنشر' };
// حالة الإعلان على فيسبوك نفسه
const FB = {
  ACTIVE: ['Active', 'شغال على فيسبوك', 'ok'], PENDING_REVIEW: ['In review', 'قيد المراجعة', 'wait'], IN_PROCESS: ['Processing', 'بيتجهز', 'wait'],
  PREAPPROVED: ['Pre-approved', 'متوافق عليه مبدئيًا', 'wait'], DISAPPROVED: ['Rejected', 'مرفوض', 'bad'], WITH_ISSUES: ['With issues', 'فيه مشكلة', 'bad'],
  PENDING_BILLING_INFO: ['Pending billing', 'مستني بيانات الدفع', 'bad'], PAUSED: ['Paused', 'متوقف', 'off'], ADSET_PAUSED: ['Ad set paused', 'المجموعة متوقفة', 'off'],
  CAMPAIGN_PAUSED: ['Campaign paused', 'الحملة متوقفة', 'off'], ARCHIVED: ['Archived', 'متأرشف', 'off'], DELETED: ['Deleted', 'اتمسح', 'off'],
};
const fbPill = (c) => { if (!c.meta_status) return ''; const f = FB[c.meta_status] || [c.meta_status, c.meta_status, 'off']; return `<span class="fb-pill ${f[2]}" title="${esc(f[1])}${c.meta_review ? ' — ' + esc(c.meta_review) : ''}">FB: ${f[0]}</span>`; };

let products = [];

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ''), Math.max(3500, msg.length * 70));
}

async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['content-type'] = 'application/json'; }
  const res = await fetch('/api' + path, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error('سجّل دخول'); }
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}

async function act(btn, fn, okMsg) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (okMsg || r?.message) toast(r?.message || okMsg); return r; }
  catch (e) { toast(e.message, true); }
  finally { if (btn) btn.disabled = false; }
}

// ───── login ─────
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/login', { body: { password: e.target.password.value } });
    $('#login').classList.add('hidden');
    boot();
  } catch (err) { $('#loginErr').textContent = err.message; }
});

// ───── tabs ─────
$$('nav button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
function openTab(tab) {
  $$('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('[data-page]').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  ({ home: loadHome, orders: loadOrders, creatives: loadCreatives, reports: loadReports, settings: loadSettings, logs: loadLogs })[tab]();
  history.replaceState(null, '', '#' + tab);
}

// ───── home ─────
async function loadHome() {
  const [o, p] = await Promise.all([api('/overview'), api('/products')]);
  products = p;
  $('#masterSwitch').checked = o.automation;
  $('#pendingBadge').textContent = o.pending;
  $('#pendingBadge').classList.toggle('hidden', !o.pending);
  const capWarn = o.committed >= o.cap * 0.9;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">صرف امبارح</div><div class="v">${num(o.yesterday.spend)} ج</div><div class="s">${num(o.yesterday.messages)} رسالة</div></div>
    <div class="stat"><div class="k">تكلفة الرسالة امبارح</div><div class="v">${o.yesterday.cpmsg ? num(o.yesterday.cpmsg) + ' ج' : '—'}</div><div class="s">آخر ٧ أيام: ${o.week.cpmsg ? num(o.week.cpmsg) + ' ج' : '—'}</div></div>
    ${o.shopify ? `<div class="stat"><div class="k">طلبات Shopify امبارح</div><div class="v">${num(o.yesterday.orders)}</div><div class="s">تكلفة الطلب: ${o.yesterday.cpo ? num(o.yesterday.cpo) + ' ج' : '—'} · ٧ أيام: ${num(o.week.orders)} طلب</div></div>` : ''}
    <div class="stat"><div class="k">صرف آخر ٧ أيام</div><div class="v">${num(o.week.spend)} ج</div><div class="s">${num(o.week.messages)} رسالة</div></div>
    <div class="stat"><div class="k">إعلانات شغالة</div><div class="v">${num(o.live)}</div><div class="s">${o.pending ? `⏳ ${o.pending} قرار مستني موافقتك` : 'مفيش قرارات مستنية'}</div></div>
    <div class="stat ${o.balance != null && o.balance <= o.balance_limit ? 'warn' : ''}"><div class="k">رصيد الحساب الإعلاني</div><div class="v">${o.balance != null ? num(o.balance) + ' ج' : '—'}</div><div class="s">تنبيه عند ${num(o.balance_limit)} ج</div></div>
    <div class="stat ${capWarn ? 'warn' : ''}"><div class="k">الميزانية اليومية الحالية</div><div class="v">${num(o.committed)} ج</div><div class="s">السقف: ${num(o.cap)} ج</div></div>`;
  renderProducts();
}

function renderProducts() {
  const box = $('#products');
  if (!products.length) { box.innerHTML = '<div class="empty">ضيف أول منتج وارفع صوره الأساسية</div>'; return; }
  box.innerHTML = products.map((p) => `
    <div class="product m-${p.mode}" data-id="${p.id}">
      <div class="p-head">
        <div><h3>${esc(p.name)}</h3><div class="price">${p.ad_goal === 'website' ? '🛒 Shopify' : '💬 رسايل'} · ${esc(p.price || '')} · ${num(p.creatives_per_day)} كريتف/يوم × ${num(p.budget_per_creative)} ج</div></div>
        <button class="btn small ghost" data-edit>تعديل</button>
      </div>
      <div class="thumbs">
        ${p.images.map((i) => `<div class="thumb"><img src="/media/products/${esc(i.file)}" loading="lazy"><button data-delimg="${i.id}" title="مسح">✕</button></div>`).join('')}
        <label class="thumb add" title="رفع صور">+<input type="file" accept="image/*" multiple hidden data-upload></label>
      </div>
      <div class="modes">
        ${Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" class="${p.mode === k ? 'on' : ''}">${m.label}</button>`).join('')}
      </div>
      <div class="mode-hint">${MODES[p.mode].hint}</div>
      ${p.unit_cost ? `<div class="mode-hint">💰 تكلفة القطعة: ${num(p.unit_cost)} ج</div>` : (p.ad_goal === 'website' ? '<div class="mode-hint" style="color:var(--warn,#e0a030)">💰 حط تكلفة القطعة عشان تقرير الربح</div>' : '')}
      ${(() => { try { const o = JSON.parse(p.qty_offers || '[]'); return o.length ? `<div class="mode-hint">🔥 ${o.map((x) => `${x.qty} قطع بـ ${num(x.total)}`).join(' · ')}</div>` : ''; } catch { return ''; } })()}
      <div class="mode-hint">📏 ${esc(p.sizes || 'من غير مقاس')} · 🎨 ${esc(p.colors || 'من غير لون')} · ⚖️ ${p.ask_weight === '1' ? 'بيسأل عن الوزن' : p.ask_weight === '0' ? 'مش بيسأل عن الوزن' : p.sizes ? 'بيسأل عن الوزن (فيه مقاسات)' : 'مش بيسأل عن الوزن'}</div>
      <div class="mode-hint">📍 ${(() => { try { const a = JSON.parse(p.geo_regions || '[]'); return a.length ? a.length + ' محافظة' : 'مصر كلها'; } catch { return 'مصر كلها'; } })()}</div>
      <div class="mode-hint">🎯 ${p.age_min}-${p.age_max} · ${{ male: 'رجالة', female: 'ستات' }[p.genders] || 'الكل'}${p.interest_keywords ? ' · ' + esc(p.interest_keywords) : ' · الاهتمامات: Claude هيختارها'}</div>
      <div class="p-stats">
        <div><b>${num(p.live)}</b><span>شغال</span></div>
        <div><b>${num(p.week_spend)}</b><span>صرف ٧ أيام</span></div>
        ${p.ad_goal === 'website'
          ? `<div><b>${num(p.week_orders)}</b><span>طلبات</span></div><div><b>${p.week_cpo ? num(p.week_cpo) : '—'}</b><span>ج/طلب</span></div>`
          : `<div><b>${num(p.week_messages)}</b><span>رسايل</span></div><div><b>${p.week_cpmsg ? num(p.week_cpmsg) : '—'}</b><span>ج/رسالة</span></div>`}
      </div>
      ${p.ad_goal === 'website' ? `<div class="mode-hint">🛒 ${p.shopify_status === 'pending' ? '⏳ صفحة Shopify مستنية موافقتك' : p.shop_url ? `<a href="${esc(p.shop_url)}" target="_blank" dir="ltr">${esc(p.shop_url.replace(/^https?:\/\//, ''))}</a>` : 'مفيش صفحة على Shopify لسه'}</div>` : ''}
      ${adsTable(p)}
      <div class="pipe">
        <label><input type="checkbox" data-step="creative" checked> 🎨 كريتف جديد <small>(${num(p.creatives_per_day)})</small></label>
        <label><input type="checkbox" data-step="shopify" ${p.ad_goal === 'website' || p.shop_url ? 'checked' : ''}> 🛒 صفحة Shopify <small>${p.shop_url ? '(موجودة — هتتضاف لها الصور)' : '(بصور الكريتف)'}</small></label>
        <label><input type="checkbox" data-step="ads" checked> 📣 إعلان <small data-adkind>${p.ad_goal === 'website' || p.shop_url ? 'Conversion' : 'رسايل'}</small></label>
        <button class="btn primary" data-pipe>🚀 نشر</button>
      </div>
      <div class="p-actions">
        ${p.shopify_status === 'pending' ? '<button class="btn small primary" data-shp="approve">✅ انشر صفحة Shopify</button><button class="btn small" data-shp="reject">❌ امسح المسودة</button>' : ''}
        <button class="btn small" data-view>الكريتفات</button>
        <button class="btn small danger" data-pauseall>⏸ وقّف كل إعلاناته</button>
      </div>
    </div>`).join('');
}

// جدول إعلانات المنتج: كل كريتف بصرفه ونتيجته وزرار إيقاف/تشغيل
function adsTable(p) {
  const ads = p.ads || [];
  if (!ads.length) return '';
  const live = ads.filter((a) => a.status === 'live');
  const sum = (k, arr = ads) => arr.reduce((n, a) => n + (Number(k(a)) || 0), 0);
  const web = (a) => a.ad_goal === 'website';
  const res = (s, a) => (web(a) ? s.orders : s.messages);
  const unit = (a) => (web(a) ? 'أوردر' : 'رسالة');
  const cost = (s, a) => { const r = res(s, a); return r ? Math.round(s.spend / r) : null; };
  const row = (a) => `
    <div class="ad-row ${a.status}" data-cid="${a.id}">
      <div class="ad-img">${a.files[0] ? `<img src="/media/creatives/${esc(a.files[0])}" loading="lazy">` : ''}${a.kind === 'video' ? '<span>▶</span>' : ''}</div>
      <div class="ad-main">
        <div class="ad-title"><b>C${a.id}</b> <span class="tag ${a.status}">${STATUS[a.status] || a.status}</span> ${fbPill(a)} ${esc(a.headline || a.angle || '')}</div>
        ${a.meta_review && ['DISAPPROVED', 'WITH_ISSUES'].includes(a.meta_status) ? `<div class="errtxt">سبب الرفض: ${esc(a.meta_review).slice(0, 200)}</div>` : ''}
        <div class="ad-nums">
          <span>النهارده: <b>${num(a.today.spend)} ج</b> · ${num(res(a.today, a))} ${unit(a)}</span>
          <span>الإجمالي: <b>${num(a.total.spend)} ج</b> · ${num(res(a.total, a))} ${unit(a)}${cost(a.total, a) ? ` · <b>${num(cost(a.total, a))} ج</b>/${unit(a)}` : ''}${web(a) && a.total.roas ? ` · ROAS ${num(a.total.roas)}` : ''}</span>
          <span class="muted">${num(a.daily_budget)} ج/يوم · من ${esc(a.batch_date || '')}</span>
        </div>
        ${a.status === 'failed' && a.error ? `<div class="errtxt">${esc(a.error).slice(0, 160)}</div>` : ''}
      </div>
      <div class="ad-act">
        ${a.status === 'live' ? '<button class="btn small" data-ad="pause" title="إيقاف">⏸ وقّف</button>' : ''}
        ${a.status === 'paused' ? '<button class="btn small" data-ad="activate" title="تشغيل">▶️ شغّل</button>' : ''}
        ${a.status === 'failed' ? '<button class="btn small" data-ad="retry">↻ انشر تاني</button>' : ''}
        ${a.status === 'draft' ? '<button class="btn small" data-ad="retry">📣 انشر</button>' : ''}
      </div>
    </div>`;
  const totalRes = sum((a) => res(a.today, a));
  return `
    <details class="ads-box" ${live.length ? 'open' : ''}>
      <summary>📣 الإعلانات: <b>${live.length}</b> شغال من ${ads.length} · صرف النهارده <b>${num(Math.round(sum((a) => a.today.spend)))} ج</b> · ${num(totalRes)} نتيجة</summary>
      ${ads.map(row).join('')}
    </details>`;
}

$('#products').addEventListener('change', (e) => {
  // لو علّمت على صفحة Shopify، الإعلان بيبقى Conversion
  if (e.target.dataset?.step !== 'shopify') return;
  const card = e.target.closest('.product');
  const p = products.find((x) => String(x.id) === card.dataset.id);
  card.querySelector('[data-adkind]').textContent = e.target.checked || p.ad_goal === 'website' ? 'Conversion' : 'رسايل';
});

$('#products').addEventListener('click', async (e) => {
  const pipeBtn = e.target.closest('button[data-pipe]');
  if (pipeBtn) {
    const card = pipeBtn.closest('.product');
    const p = products.find((x) => String(x.id) === card.dataset.id);
    const st = {};
    card.querySelectorAll('[data-step]').forEach((c) => { st[c.dataset.step] = c.checked; });
    if (!st.creative && !st.shopify && !st.ads) return toast('علّم على خطوة واحدة على الأقل', true);
    if (st.creative && !p.images.length) return toast('ارفع صور المنتج الأول', true);
    const lines = [];
    if (st.creative) lines.push(`🎨 هيتعمل ${p.creatives_per_day} كريتف جديد`);
    if (st.shopify) lines.push(p.shop_url ? '🛒 صور الكريتف هتتضاف لصفحة Shopify الموجودة' : '🛒 هتتعمل صفحة على Shopify بصور الكريتف وهتتنشر في المتجر على طول');
    if (st.ads) lines.push(`📣 ${st.creative ? `${p.creatives_per_day} إعلان` : 'الكريتفات المسودة هتتنشر إعلانات'} (${st.shopify || p.ad_goal === 'website' ? 'Conversion على الموقع' : 'رسايل'}) بميزانية ${p.budget_per_creative} ج/يوم لكل واحد${st.creative ? ` — الإجمالي ${p.creatives_per_day * p.budget_per_creative} ج/يوم` : ''}`);
    if (!confirm(`«${p.name}»\n\n${lines.join('\n')}\n\nتكمل؟`)) return;
    pipeBtn.disabled = true;
    try {
      const r = await api(`/products/${p.id}/pipeline`, { body: st });
      if (r.message.includes('⚠️')) alert(r.message); else toast(r.message);
    } catch (e) { alert(e.message); }
    finally { pipeBtn.disabled = false; }
    setTimeout(loadHome, 1500);
    return;
  }
  const adBtn = e.target.closest('button[data-ad]');
  if (adBtn) {
    const cid = adBtn.closest('.ad-row').dataset.cid;
    const a = adBtn.dataset.ad;
    if (a === 'pause' && !confirm(`توقف الإعلان C${cid} على فيسبوك؟`)) return;
    if (a === 'retry' && !confirm(`تنشر C${cid} إعلان دلوقتي؟`)) return;
    await act(adBtn, () => api(`/creatives/${cid}/${a}`, { body: {} }), a === 'pause' ? `C${cid} اتوقف ⏸` : a === 'activate' ? `C${cid} اشتغل ▶️` : 'بيتنشر...');
    loadHome();
    return;
  }
  const card = e.target.closest('.product');
  if (!card) return;
  const id = card.dataset.id;
  const p = products.find((x) => String(x.id) === id);
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mode) {
    await act(null, () => api(`/products/${id}/mode`, { body: { mode: b.dataset.mode } }), MODES[b.dataset.mode].label);
    loadHome();
  } else if (b.dataset.delimg) {
    if (!confirm('تمسح الصورة دي؟')) return;
    await act(b, () => api(`/images/${b.dataset.delimg}`, { method: 'DELETE' }));
    loadHome();
  } else if (b.dataset.shp) {
    const a = b.dataset.shp;
    if (a === 'create' && !confirm(`هعمل صفحة لـ «${p.name}» على Shopify كمسودة (مش هتظهر في المتجر لحد ما توافق). تكمل؟`)) return;
    if (a === 'reject' && !confirm('تمسح المسودة من Shopify؟')) return;
    await act(b, () => api(`/products/${id}/shopify${a === 'create' ? '' : '/' + a}`, { body: {} }));
    loadHome();
  } else if ('edit' in b.dataset) openProduct(p);
  else if ('gen' in b.dataset) {
    if (!p.images.length) return toast('ارفع صور المنتج الأول', true);
    if (!confirm(`هيتعمل ${p.creatives_per_day} كريتف جديد لـ «${p.name}» ويتنشروا بميزانية ${p.budget_per_creative} ج/يوم لكل واحد. تكمل؟`)) return;
    act(b, () => api(`/products/${id}/generate`, { body: {} }));
  } else if ('view' in b.dataset) {
    $('#creativeFilter').value = id;
    openTab('creatives');
  } else if ('pauseall' in b.dataset) {
    if (!confirm(`توقف كل إعلانات «${p.name}» الشغالة على فيسبوك؟`)) return;
    const r = await act(b, () => api(`/products/${id}/pause-all`, { body: {} }));
    if (r) toast(`اتوقف ${r.paused} إعلان${r.errors.length ? ' — فيه أخطاء في السجل' : ''}`);
    loadHome();
  }
});

$('#products').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-upload]')) return;
  const id = e.target.closest('.product').dataset.id;
  const fd = new FormData();
  for (const f of e.target.files) fd.append('images', f);
  toast('بيرفع الصور...');
  await act(null, () => api(`/products/${id}/images`, { body: fd }), 'الصور اترفعت ✅');
  loadHome();
});

// ───── المحافظات ─────
// القايمة جوه الصفحة نفسها (مش محتاجة السيرفر) — نفس اللي في src/geo.js
const GOVS_LOCAL = [{"id": "cairo", "ar": "القاهرة"}, {"id": "giza", "ar": "الجيزة"}, {"id": "alexandria", "ar": "الإسكندرية"}, {"id": "qalyubia", "ar": "القليوبية"}, {"id": "sharqia", "ar": "الشرقية"}, {"id": "dakahlia", "ar": "الدقهلية"}, {"id": "gharbia", "ar": "الغربية"}, {"id": "monufia", "ar": "المنوفية"}, {"id": "beheira", "ar": "البحيرة"}, {"id": "kafr_el_sheikh", "ar": "كفر الشيخ"}, {"id": "damietta", "ar": "دمياط"}, {"id": "port_said", "ar": "بورسعيد"}, {"id": "ismailia", "ar": "الإسماعيلية"}, {"id": "suez", "ar": "السويس"}, {"id": "faiyum", "ar": "الفيوم"}, {"id": "beni_suef", "ar": "بني سويف"}, {"id": "minya", "ar": "المنيا"}, {"id": "asyut", "ar": "أسيوط"}, {"id": "sohag", "ar": "سوهاج"}, {"id": "qena", "ar": "قنا"}, {"id": "luxor", "ar": "الأقصر"}, {"id": "aswan", "ar": "أسوان"}, {"id": "red_sea", "ar": "البحر الأحمر"}, {"id": "new_valley", "ar": "الوادي الجديد"}, {"id": "matruh", "ar": "مطروح"}, {"id": "north_sinai", "ar": "شمال سيناء"}, {"id": "south_sinai", "ar": "جنوب سيناء"}];
let GOVS = [];
async function loadGovs() {
  if (GOVS.length) return GOVS;
  GOVS = GOVS_LOCAL;
  $('#geoList').innerHTML = GOVS.map((g) => `<label><input type="checkbox" name="geo" value="${g.id}"> ${esc(g.ar)}</label>`).join('');
  return GOVS;
}
function geoSync() {
  const some = $('#productForm').querySelector('[name=geo_mode][value=some]').checked;
  $('#geoList').classList.toggle('hidden', !some);
  $('.geo-actions').classList.toggle('hidden', !some);
  const n = $$('#geoList input:checked').length;
  $('#geoCount').textContent = some ? `${n} من ${GOVS.length} محافظة` : '';
}
$('#productForm').addEventListener('change', (e) => { if (e.target.name === 'geo_mode' || e.target.name === 'geo') geoSync(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-geo]'); if (!b) return;
  $$('#geoList input').forEach((c) => { c.checked = b.dataset.geo === 'all'; }); geoSync();
});

// ───── product dialog ─────
const dlg = $('#productDialog');
function openProduct(p) {
  const f = $('#productForm');
  f.reset();
  $('#productErr').textContent = '';
  $('#productDialogTitle').textContent = p ? 'تعديل المنتج' : 'منتج جديد';
  f.id.value = p?.id || '';
  if (p) for (const el of f.elements) if (el.name && el.name !== 'id' && p[el.name] !== undefined && p[el.name] !== null) el.value = p[el.name];
  loadGovs().then(() => {
    let sel = []; try { sel = JSON.parse(p?.geo_regions || '[]'); } catch {}
    $$('#geoList input').forEach((c) => { c.checked = sel.includes(c.value); });
    f.querySelector(`[name=geo_mode][value=${sel.length ? 'some' : 'all'}]`).checked = true;
    geoSync();
  });
  if (p) { try { f.qty_offers.value = JSON.parse(p.qty_offers || '[]').map((o) => `${o.qty} = ${o.total}`).join('\n'); } catch { f.qty_offers.value = ''; } }
  dlg.showModal();
}
$('#addProductBtn').addEventListener('click', () => openProduct(null));
$('#productForm').addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const f = e.target;
  const body = Object.fromEntries(new FormData(f));
  const id = body.id; delete body.id;
  // المحافظات: مصر كلها = [] ، معينة = المتعلّم عليها
  const geoSome = body.geo_mode === 'some';
  const geoSel = $$('#geoList input:checked').map((c) => c.value);
  delete body.geo_mode; delete body.geo;
  if (geoSome && !geoSel.length) { $('#productErr').textContent = '⚠️ اختار محافظة واحدة على الأقل، أو اختار «مصر كلها»'; return; }
  body.geo_regions = geoSome ? geoSel : [];
  for (const k of ['creatives_per_day', 'budget_per_creative', 'video_enabled', 'age_min', 'age_max']) body[k] = Number(body[k]);
  body.unit_cost = body.unit_cost === '' ? null : Number(body.unit_cost);
  // الأخطاء بتظهر جوه النافذة (التوست بيبقى ورا النافذة ومش باين)
  const err = $('#productErr');
  err.textContent = '';
  const btn = e.submitter; if (btn) btn.disabled = true;
  try {
    const r = await api(id ? `/products/${id}` : '/products', { method: id ? 'PUT' : 'POST', body });
    dlg.close(); toast(r?.message || 'اتحفظ ✅'); loadHome();
  } catch (x) {
    err.textContent = '⚠️ ' + x.message;
    err.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } finally { if (btn) btn.disabled = false; }
});

$('#masterSwitch').addEventListener('change', (e) => act(null, () => api('/settings', { body: { automation_enabled: e.target.checked ? '1' : '0' } }), e.target.checked ? 'الأتمتة اشتغلت' : 'الأتمتة اتوقفت — مفيش أي حاجة هتتعمل لوحدها'));
$('#syncBtn').addEventListener('click', async (e) => { const r = await act(e.target, () => api('/run/sync', { body: {} })); if (r) { toast(`اتحدثت الأرقام وحالة الإعلانات (${r.rows} سطر)`); loadHome(); } });

// ───── creatives ─────
async function loadCreatives() {
  const sel = $('#creativeFilter');
  const cur = sel.value;
  if (!products.length) products = await api('/products');
  sel.innerHTML = '<option value="">كل المنتجات</option>' + products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  sel.value = cur;
  let list = await api('/creatives' + (cur ? `?product_id=${cur}` : ''));
  const st = $('#statusFilter').value;
  if (st) list = list.filter((c) => c.status === st);
  const box = $('#creatives');
  if (!list.length) { box.innerHTML = '<div class="empty">مفيش كريتفات لسه</div>'; return; }
  box.innerHTML = list.map((c) => {
    const s = c.stats.lifetime, r = c.stats.recent;
    return `<div class="creative" data-id="${c.id}">
      <div class="media">
        ${c.files[0] ? `<img src="/media/creatives/${esc(c.files[0])}" loading="lazy">` : ''}
        <span class="tag ${c.status}">${STATUS[c.status] || c.status}</span>
        <span class="kind">${c.kind === 'video' ? '🎬 فيديو' : '🖼 صورة'} · ${c.ad_goal === 'website' ? '🛒' : '💬'} · C${c.id}</span>
        ${c.meta_status ? `<span class="fb-on-media">${fbPill(c)}</span>` : ''}
      </div>
      <div class="body">
        <div class="title">${esc(c.headline || '')}</div>
        <div class="meta">${esc(c.product_name)} · ${esc(c.batch_date)} · ${esc(c.angle || '')} · ${num(c.daily_budget)} ج/يوم</div>
        <div class="nums">
          <div><b>${num(s.spend)}</b>صرف</div>
          ${c.ad_goal === 'website' ? `
          <div><b>${num(s.orders)}</b>طلبات</div>
          <div><b>${s.cost_per_order ? num(s.cost_per_order) : '—'}</b>ج/طلب</div>
          <div><b>${s.roas ? num(s.roas) + 'x' : '—'}</b>العائد</div>
          <div><b>${num(s.ctr)}%</b>CTR</div>
          <div><b>${r.cost_per_order ? num(r.cost_per_order) : '—'}</b>آخر ٤٨س</div>` : `
          <div><b>${num(s.messages)}</b>رسايل</div>
          <div><b>${s.cost_per_message ? num(s.cost_per_message) : '—'}</b>ج/رسالة</div>
          <div><b>${num(s.ctr)}%</b>CTR</div>
          <div><b>${num(s.cpm)}</b>CPM</div>
          <div><b>${r.cost_per_message ? num(r.cost_per_message) : '—'}</b>آخر ٤٨س</div>`}
        </div>
        ${c.error ? `<div class="errtxt">${esc(c.error)}</div>` : ''}
        ${c.meta_review && ['DISAPPROVED', 'WITH_ISSUES'].includes(c.meta_status) ? `<div class="errtxt">سبب الرفض من فيسبوك: ${esc(c.meta_review)}</div>` : ''}
        <details><summary>نص البوست</summary>${esc(c.post_text)}</details>
        <div class="p-actions">
          ${c.status === 'live' ? '<button class="btn small" data-a="pause">⏸ إيقاف</button><button class="btn small" data-a="budget">💰 ميزانية</button>' : ''}
          ${c.status === 'paused' ? '<button class="btn small" data-a="activate">▶️ تشغيل</button>' : ''}
          ${c.status === 'failed' || c.status === 'draft' ? '<button class="btn small" data-a="retry">↻ انشر تاني</button>' : ''}
        </div>
      </div>
    </div>`;
  }).join('');
}
$('#creativeFilter').addEventListener('change', loadCreatives);
$('#statusFilter').addEventListener('change', loadCreatives);
$('#creatives').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const id = b.closest('.creative').dataset.id;
  const a = b.dataset.a;
  if (a === 'budget') {
    const v = prompt('الميزانية اليومية الجديدة (جنيه):');
    if (!v) return;
    await act(b, () => api(`/creatives/${id}/budget`, { body: { budget: Number(v) } }), 'الميزانية اتغيرت ✅');
  } else {
    await act(b, () => api(`/creatives/${id}/${a}`, { body: {} }), 'تمام ✅');
  }
  loadCreatives();
});

// ───── orders ─────
const FINS = { PAID: 'مدفوع', PENDING: 'عند الاستلام', REFUNDED: 'مرتجع', PARTIALLY_REFUNDED: 'مرتجع جزئي', VOIDED: 'ملغي' };
const FULS = { FULFILLED: 'اتشحن', UNFULFILLED: 'لسه متشحنش', PARTIALLY_FULFILLED: 'اتشحن جزئي', ON_HOLD: 'متعلّق' };
let oProductsLoaded = false;
function oQuery() {
  const f = $('#oFilters');
  const p = new URLSearchParams();
  if (f.from.value) p.set('from', new Date(f.from.value).toISOString());
  if (f.to.value) p.set('to', new Date(f.to.value).toISOString());
  for (const k of ['product', 'status', 'ads', 'q']) if (f[k].value && f[k].value !== 'all') p.set(k, f[k].value);
  return p.toString();
}
const localDT = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
async function loadOrders() {
  if (!oProductsLoaded) {
    try {
      const names = await api('/orders/products');
      $('#oFilters').product.innerHTML = '<option value="">كل المنتجات</option>' + names.map((n) => `<option>${esc(n)}</option>`).join('');
      oProductsLoaded = true;
    } catch {}
  }
  const r = await api('/orders?' + oQuery());
  $('#oSummary').innerHTML = `
    <div><b>${num(r.total)}</b><span>طلب</span></div>
    <div><b>${num(r.ok)}</b><span>مش ملغي</span></div>
    <div><b>${num(r.cancelled)}</b><span>ملغي</span></div>
    <div><b>${num(r.pieces)}</b><span>قطعة</span></div>
    <div><b>${num(r.revenue)} ج</b><span>الإيراد</span></div>
    <div><b>${num(r.from_ads)}</b><span>من الإعلانات</span></div>`;
  if (!r.orders.length) { $('#oList').innerHTML = '<div class="empty">مفيش طلبات بالفلتر ده — جرّب فترة أوسع أو «اسحب من Shopify»</div>'; return; }
  $('#oList').innerHTML = `<div class="o-table">${r.orders.map((o) => `
    <div class="o-row ${o.cancelled ? 'cancelled' : ''}">
      <div class="o-main">
        <div class="o-top"><b>${esc(o.name)}</b> <span class="muted">${new Date(o.created_at).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          ${o.cancelled ? '<span class="tag failed">ملغي</span>' : ''} ${o.creative_id ? `<span class="fb-pill ok">C${o.creative_id}</span>` : ''}</div>
        <div class="o-items">${o.items.map((i) => `${esc(i.title)}${i.variant ? ` <span class="muted">(${esc(i.variant)})</span>` : ''} × ${i.qty}${i.weight ? ` · ⚖️ ${esc(i.weight)} كجم` : ''}`).join('<br>')}</div>
        <div class="o-cust">${esc(o.customer) || '<span class="muted">من غير اسم</span>'}${o.phone ? ` · <a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a>` : ''}${o.province ? ` · ${esc(o.province)}` : ''}${o.city ? ` · ${esc(o.city)}` : ''}</div>
        ${o.address ? `<div class="muted">${esc(o.address)}</div>` : ''}${o.note ? `<div class="muted">📝 ${esc(o.note)}</div>` : ''}
      </div>
      <div class="o-side"><b>${num(o.amount)} ج</b><span>${FINS[o.financial] || esc(o.financial)}</span><span>${FULS[o.fulfillment] || esc(o.fulfillment)}</span></div>
    </div>`).join('')}</div>${r.total > 500 ? '<div class="empty">بيظهر أول ٥٠٠ — ضيّق الفلتر أو نزّل الإكسيل</div>' : ''}`;
}
$('#oFilters').addEventListener('submit', (e) => { e.preventDefault(); loadOrders().catch((x) => toast(x.message, true)); });
$('#oFilters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b) return;
  const f = $('#oFilters'); const now = new Date(); const start = new Date(now); start.setHours(0, 0, 0, 0);
  if (b.dataset.range === 'today') { f.from.value = localDT(start); f.to.value = ''; }
  if (b.dataset.range === 'yesterday') { const y = new Date(start.getTime() - 86400000); f.from.value = localDT(y); f.to.value = localDT(new Date(start.getTime() - 60000)); }
  if (b.dataset.range === '7') { f.from.value = localDT(new Date(start.getTime() - 6 * 86400000)); f.to.value = ''; }
  loadOrders().catch((x) => toast(x.message, true));
});
$('#oExcel').addEventListener('click', () => { location.href = '/api/orders.xlsx?' + oQuery(); });
$('#oSync').addEventListener('click', async (e) => {
  await act(e.target, () => api('/orders/sync', { body: { days: Number($('#oSyncDays').value) } }));
  oProductsLoaded = false; loadOrders().catch(() => {});
});

// ───── reports ─────
async function loadReports() {
  const list = await api('/reports');
  const box = $('#reports');
  if (!list.length) { box.innerHTML = '<div class="empty">لسه مفيش تقارير — أول تقرير هيوصل في ميعاده أو دوس «تقرير دلوقتي»</div>'; return; }
  const label = { pending: 'مستني موافقتك', executed: 'اتنفذ', rejected: 'اترفض', approved: 'بيتنفذ', sent: 'اتبعت' };
  box.innerHTML = list.map((r) => `
    <div class="report ${r.status}" data-id="${r.id}">
      <div class="r-head">
        <span>${r.kind === 'decision' ? '🧠 قرار' : '📈 تقرير يومي'} #${r.id} · ${esc(r.created_at)}</span>
        <span class="pill ${r.status}">${label[r.status] || r.status}</span>
      </div>
      <pre>${esc(r.body)}</pre>
      ${r.result ? `<pre>${esc(r.result)}</pre>` : ''}
      ${r.status === 'pending' ? '<div class="actions"><button class="btn primary" data-dec="approve">✅ نفّذ</button><button class="btn ghost" data-dec="reject">❌ لأ</button></div>' : ''}
    </div>`).join('');
}
$('#reports').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-dec]');
  if (!b) return;
  const id = b.closest('.report').dataset.id;
  await act(b, () => api(`/reports/${id}/${b.dataset.dec}`, { body: {} }), b.dataset.dec === 'approve' ? 'اتنفذ ✅' : 'اتلغى');
  loadReports();
});
$$('[data-run]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.run === 'generate' && !confirm('هيتعمل كريتفات النهارده لكل المنتجات النشطة ويتنشروا. تكمل؟')) return;
  act(b, () => api('/run/' + b.dataset.run, { body: {} }));
}));

// ───── settings ─────
async function loadSettings() {
  const s = await api('/settings');
  const f = $('#settingsForm');
  for (const el of f.elements) if (el.name && s[el.name] !== undefined) el.value = s[el.name];
}
$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  await act(e.submitter, () => api('/settings', { body }), 'الإعدادات اتحفظت ✅');
  loadSettings();
});
$('#testBtn').addEventListener('click', async (e) => {
  const r = await act(e.target, () => api('/settings/test', { body: {} }));
  if (!r) return;
  const names = { meta: 'فيسبوك', pixel: 'البيكسل', claude: 'Claude', gemini: 'Gemini', shopify: 'Shopify', telegram: 'تليجرام' };
  $('#testResult').innerHTML = Object.entries(r).map(([k, v]) => `<div class="test-row ${v.ok ? 'ok' : 'bad'}"><b>${names[k]}</b> — ${v.ok ? '✅' : '❌'} ${esc(v.info)}</div>`).join('');
});
$('#logoutBtn').addEventListener('click', async () => { await api('/logout', { body: {} }); showLogin(); });

// ───── logs ─────
async function loadLogs() {
  const list = await api('/logs');
  $('#logs').innerHTML = list.map((l) => `<div class="log ${l.level}"><time>${esc(l.created_at)}</time><span>${esc(l.msg)}</span></div>`).join('') || '<div class="empty">فاضي</div>';
}

// ───── boot ─────
async function boot() {
  try {
    await api('/overview');
    $('#app').classList.remove('hidden');
    openTab(location.hash.slice(1) || 'home');
  } catch { showLogin(); }
}
boot();
