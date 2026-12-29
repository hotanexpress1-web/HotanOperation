const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString(HX_LOCALE));

const MODES = {
  active: { label: '🟢 نشط', hint: 'Claude بيعمل كريتف جديد كل يوم وبيحلل' },
  analyze_only: { label: '🟡 تحليل بس', hint: 'الإعلانات الحالية شغالة وبتتحلل — من غير كريتف جديد' },
  off: { label: '🔴 مقفول', hint: 'مفيش كريتف جديد ولا تحليل' },
};
const STATUS = { live: 'شغال', paused: 'متوقف', failed: 'فشل', draft: 'مسودة', publishing: 'بيتنشر', review: 'مستني موافقتك', rejected: 'اترفضت', grouped: 'جوه كاروسيل' };
let APPROVAL = true; // إعداد «استنى موافقتي على الصور»
const REVIEW = {};   // قراراتك على الصور قبل ما تبعتها: { creativeId: true/false }
// حالة الإعلان على فيسبوك نفسه
const FB = {
  ACTIVE: ['Active', 'شغال على فيسبوك', 'ok'], PENDING_REVIEW: ['In review', 'قيد المراجعة', 'wait'], IN_PROCESS: ['Processing', 'بيتجهز', 'wait'],
  PREAPPROVED: ['Pre-approved', 'متوافق عليه مبدئيًا', 'wait'], DISAPPROVED: ['Rejected', 'مرفوض', 'bad'], WITH_ISSUES: ['With issues', 'فيه مشكلة', 'bad'],
  PENDING_BILLING_INFO: ['Pending billing', 'مستني بيانات الدفع', 'bad'], PAUSED: ['Paused', 'متوقف', 'off'], ADSET_PAUSED: ['Ad set paused', 'المجموعة متوقفة', 'off'],
  CAMPAIGN_PAUSED: ['Campaign paused', 'الحملة متوقفة', 'off'], ARCHIVED: ['Archived', 'متأرشف', 'off'], DELETED: ['Deleted', 'اتمسح', 'off'],
};
const fbPill = (c) => { if (!c.meta_status) return ''; const f = FB[c.meta_status] || [c.meta_status, c.meta_status, 'off']; return `<span class="fb-pill ${f[2]}" title="${esc(f[1])}${c.meta_review ? ' — ' + esc(c.meta_review) : ''}">FB: ${f[0]}</span>`; };
// صورة الكريتف في اللوحة — الفيديو المرفوع (clip) ملفه فيديو مش صورة
const isVid = (f) => /\.(mp4|mov|m4v|webm)$/i.test(String(f || ''));
// all = كل ملفات الكريتف (الكاروسيل) — بتتحفظ على العنصر عشان نافذة التكبير تقلب بينهم
const cImg = (f, all) => { if (!f) return ''; const lb = all && all.length > 1 ? ` data-lb="${esc(all.join('|'))}"` : ''; return isVid(f) ? `<video src="/media/creatives/${esc(f)}#t=0.5" muted playsinline preload="metadata"${lb}></video>` : `<img src="/media/creatives/${esc(f)}" loading="lazy"${lb}>`; };

// ───── تكبير صورة / فيديو الكريتف (الرئيسية، الإعلانات، الكريتفات، الموافقة) ─────
const LB = { files: [], i: 0 };
// shop = صور صفحة Shopify لمنتج: نفس النافذة ومعاها «ولّد صورة تانية بدالها» و«امسح»
function lbShow() {
  const f = LB.files[LB.i], box = $('#lbMedia'), url = `/media/${LB.shop ? 'products' : 'creatives'}/${esc(f)}`;
  box.innerHTML = isVid(f) ? `<video src="${url}" controls autoplay playsinline></video>` : `<img src="${url}" alt="">`;
  const many = LB.files.length > 1;
  $('#lbPrev').hidden = $('#lbNext').hidden = !many;
  $('#lbCount').textContent = many ? `${LB.i + 1} / ${LB.files.length}` : '';
  $('#lbOpen').href = url;
  const im = LB.shop?.imgs[LB.i];
  $('#lbActs').hidden = !im; $('#lbSwap').hidden = !(im?.gen && LB.shop.canGen);
}
function openLightbox(files, i = 0, shop = null) {
  LB.files = files; LB.i = Math.max(0, i); LB.shop = shop; lbShow();
  const d = $('#lightbox'); if (!d.open) d.showModal();
}
// بعد أي تغيير: القايمة ورا بتتحدث، والنافذة تفضل على نفس المكان
async function lbShopRefresh() {
  await loadHome();
  const p = products.find((x) => x.id === LB.shop?.id), l = p?.shop_images || [];
  if (!l.length || !$('#lightbox').open) return $('#lightbox').close();
  LB.shop.imgs = l; LB.files = l.map((x) => x.file); LB.i = Math.min(LB.i, l.length - 1); lbShow();
}
const lbStep = (n) => { if (LB.files.length < 2 || LB.busy) return; LB.i = (LB.i + n + LB.files.length) % LB.files.length; lbShow(); };
document.addEventListener('click', (e) => {
  const m = e.target.closest('.ad-img, .rv-img, .creative .media');
  if (!m || e.target.closest('button, a.tag, input, label, .fb-on-media')) return;
  const el = m.querySelector('img[src^="/media/creatives/"], video[src^="/media/creatives/"]');
  if (!el) return;
  e.preventDefault(); e.stopPropagation();
  const cur = decodeURIComponent(el.getAttribute('src').replace('/media/creatives/', '').split('#')[0]);
  const all = el.dataset.lb ? el.dataset.lb.split('|') : [cur];
  openLightbox(all, all.indexOf(cur));
}, true);
const rtl = () => document.documentElement.dir === 'rtl';
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-shopimg]'); if (!t || e.target.closest('button')) return;
  const p = products.find((x) => String(x.id) === t.closest('.product')?.dataset.id), l = p?.shop_images || [], i = l.findIndex((x) => String(x.id) === t.dataset.shopimg);
  if (i >= 0) openLightbox(l.map((x) => x.file), i, { id: p.id, imgs: l, canGen: !(p.shopify_product_id || p.shop_url) });
});
async function lbShopDo(btn, wait, fn) {
  if (LB.busy) return;
  const text = btn.textContent, both = [$('#lbSwap'), $('#lbDel')];
  LB.busy = true; both.forEach((b) => { b.disabled = true; }); btn.textContent = wait; $('#lbMedia').classList.add('busy');
  try { const r = await fn(); await lbShopRefresh(); toast(r?.message || '🗑 الصورة اتمسحت'); }
  catch (e) { toast(e.message, true); }
  finally { LB.busy = false; both.forEach((b) => { b.disabled = false; }); btn.textContent = text; $('#lbMedia').classList.remove('busy'); }
}
$('#lbSwap').addEventListener('click', (e) => { const im = LB.shop?.imgs[LB.i], id = LB.shop?.id; if (im) lbShopDo(e.currentTarget, '⏳ بيولّد صورة واحدة…', () => api(`/products/${id}/shop-images/generate`, { body: { replace: im.id } })); });
$('#lbDel').addEventListener('click', (e) => {
  const im = LB.shop?.imgs[LB.i], b = e.currentTarget; if (!im) return;
  lbShopDo(b, '⏳ بيمسح…', async () => { if (im.on_shopify && !await uiConfirm('الصورة دي على صفحة Shopify، وهتتشال من هناك كمان. تمسحها؟', { danger: true })) throw new Error('متمسحتش'); return api(`/shop-images/${im.id}`, { method: 'DELETE' }); });
});
$('#lbPrev').addEventListener('click', () => lbStep(-1));
$('#lbNext').addEventListener('click', () => lbStep(1));
$('#lightbox').addEventListener('close', () => { $('#lbMedia').innerHTML = ''; });
$('#lightbox').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') lbStep(rtl() ? 1 : -1);
  if (e.key === 'ArrowRight') lbStep(rtl() ? -1 : 1);
});
{ let x0 = null; const d = $('#lightbox');
  d.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  d.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) lbStep((dx > 0) === rtl() ? 1 : -1); }); }

const KBADGE = { video: ['▶', '▶ فيديو'], clip: ['📹', '📹 فيديوك'], carousel: ['🎠', '🎠 كاروسيل'] };
const kBadge = (k, long) => (KBADGE[k] ? `<span>${KBADGE[k][long ? 1 : 0]}</span>` : '');
const KIND_TXT = { image: '🖼 صورة', video: '🎬 فيديو', clip: '📹 فيديو من عندك', carousel: '🎠 كاروسيل' };

let products = [];
let seBranches = null; // فروع Stores Empire (id + الاسم)

// ───── فلتر الفرع — مشترك بين الرئيسية والإعلانات، وبيتفتكر ─────
// «all» = كل الفروع. الأزرار: كل الفروع + الفروع اللي فيها إعلانات شغالة (والفرع المختار حتى لو وقفت إعلاناته)
let BRANCH = (() => { try { return localStorage.getItem('branch') || 'all'; } catch { return 'all'; } })();
// فروع HOTAN OPERATION (ثابتة) — بتظهر جنب فروع Stores Empire
const HB = { products: ['📦', 'المنتجات'], furniture: ['🛋', 'الأثاث'], clothes: ['👕', 'الملابس'] };
const brName = (id) => (HB[id] ? `HOTAN · ${HX_T(HB[id][1])}` : id === 'hotan' ? 'HOTAN' : (seBranches || []).find((b) => String(b.id) === String(id))?.name || HX_T(`فرع ${id}`));
const branchQ = () => (BRANCH === 'all' ? '' : '&branch=' + encodeURIComponent(BRANCH));
async function loadBranchBar() {
  const list = await api('/ad-branches').catch(() => []);
  // أسماء الفروع من Stores Empire — مش بنستناها: الأزرار بتظهر بالأرقام وتتحدث لما الأسماء توصل
  if (!seBranches && !loadBranchBar.busy) loadBranchBar.busy = api('/empire/branches').then((r) => { seBranches = r; loadBranchBar(); renderBranchCamps(); }).catch(() => {});
  // كل الفروع: فروع Stores Empire كلها + أي فرع ليه منتجات (حتى لو مفيهوش إعلانات شغالة)
  const shown = [...list];
  for (const b of seBranches || []) if (!shown.some((x) => String(x.id) === String(b.id))) shown.push({ id: b.id, live: 0, products: 0 });
  for (const id of Object.keys(HB)) if (!shown.some((x) => x.id === id)) shown.push({ id, live: 0, products: 0 });
  if (BRANCH !== 'all' && seBranches && !shown.some((b) => String(b.id) === BRANCH)) { BRANCH = 'all'; try { localStorage.setItem('branch', BRANCH); } catch {} }
  const total = list.reduce((n, b) => n + b.live, 0);
  const html = `<span class="range-lbl">🏬 الفرع:</span>
    <button data-branch="all" class="${BRANCH === 'all' ? 'on' : ''}">كل الفروع <small>${num(total)}</small></button>
    ${shown.map((b) => `<button data-branch="${b.id}" class="${String(b.id) === BRANCH ? 'on' : ''}" title="${num(b.live)} إعلان شغال"><span translate="no">${esc(brName(b.id))}</span> <small>${num(b.live)}</small></button>`).join('')}`;
  $$('.js-branch').forEach((bar) => { bar.innerHTML = html; });
}
$$('.js-branch').forEach((bar) => bar.addEventListener('click', (e) => {
  const b = e.target.closest('[data-branch]'); if (!b || b.dataset.branch === BRANCH) return;
  BRANCH = b.dataset.branch; try { localStorage.setItem('branch', BRANCH); } catch {}
  BC.show = 'live'; $$('#bcShow button').forEach((x) => x.classList.toggle('on', x.dataset.v === 'live'));
  $$('.js-branch [data-branch]').forEach((x) => x.classList.toggle('on', x.dataset.branch === BRANCH));
  Promise.resolve(curTab === 'live' ? loadLiveAds() : loadHome()).catch((er) => toast(er.message, true));
}));

// ───── حملات الفرع المختار (الرئيسية) — الشغالة بس / الواقفة بس / الاتنين. الافتراضي: الشغالة ─────
// الحملة = منتج + هدف (رسايل / موقع). شغالة = فيها إعلان شغال أو بيتنشر، واقفة = كل إعلاناتها متوقفة
const BC = { show: 'live', data: null };
const bcLive = (c) => c.live + c.publishing > 0;
async function loadBranchCamps() {
  const box = $('#branchCamps');
  if (BRANCH === 'all') { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const want = BRANCH;
  const d = await api('/live-ads?all=1&range=' + RANGE + branchQ()).catch((e) => { toast(e.message, true); return null; });
  if (!d || want !== BRANCH) return;
  BC.data = d; renderBranchCamps();
}
function renderBranchCamps() {
  const d = BC.data; if (!d) return;
  const name = brName(BRANCH);
  $('#bcName').textContent = name;
  const all = d.products.flatMap((p) => p.campaigns.map((c) => ({ p, c })));
  const nLive = all.filter((x) => bcLive(x.c)).length;
  $('#bcCount').textContent = `${num(nLive)} شغالة · ${num(all.length - nLive)} واقفة`;
  const list = all.filter((x) => BC.show === 'all' || (BC.show === 'live') === bcLive(x.c))
    .sort((a, b) => bcLive(b.c) - bcLive(a.c) || b.c.per.spend - a.c.per.spend);
  if (!list.length) { $('#bcList').innerHTML = `<div class="empty">${BC.show === 'live' ? 'مفيش حملات شغالة في الفرع ده' : BC.show === 'paused' ? 'مفيش حملات واقفة في الفرع ده' : 'مفيش حملات في الفرع ده'}</div>`; return; }
  $('#bcList').innerHTML = list.map(({ p, c }) => {
    const on = bcLive(c), web = c.goal === 'website';
    const res = web ? `${num(c.per.orders)} أوردر` : `${num(c.per.msgs)} رسالة`;
    const am = amLink(c.account || d.account, 'campaigns', c.campaign_id);
    return `<div class="bc-row ${on ? '' : 'off'}">
      ${p.image ? `<img src="/media/products/${esc(p.image)}" loading="lazy" alt="">` : '<span class="ph">📦</span>'}
      <div class="bc-txt"><b>${esc(p.name)}</b> <span class="tag ${on ? 'live' : 'paused'}">${on ? 'شغالة' : 'واقفة'}</span>
        <small class="muted">${GOAL[c.goal].i} ${GOAL[c.goal].t} · ${num(c.live)} إعلان شغال${c.paused ? ` · ${num(c.paused)} واقف` : ''}${on ? ` · ${money(c.budget)}/يوم` : ''}</small></div>
      <div class="bc-num"><small>${esc(d.range.label)}</small><b>${money(c.per.spend)}</b><small>${res}</small></div>
      ${am ? `<a class="btn small ghost" href="${am}" target="_blank" rel="noopener" title="افتحها في Ads Manager">↗</a>` : ''}
    </div>`;
  }).join('');
}
$('#bcShow').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  BC.show = b.dataset.v; $$('#bcShow button').forEach((x) => x.classList.toggle('on', x === b));
  renderBranchCamps();
});

// ───── فلتر الأيام (الصرف) — مشترك بين الرئيسية والإعلانات، وبيتفتكر ─────
const RANGE_LBL = { today: 'النهارده', yesterday: 'امبارح', '7d': 'آخر ٧ أيام', '30d': 'آخر ٣٠ يوم', all: 'الإجمالي' };
let RANGE = (() => { try { const r = localStorage.getItem('range'); return RANGE_LBL[r] ? r : 'today'; } catch { return 'today'; } })();
const rangeLbl = () => RANGE_LBL[RANGE];
function paintRange() { $$('.js-range [data-range]').forEach((b) => b.classList.toggle('on', b.dataset.range === RANGE)); }
paintRange();
$$('.js-range').forEach((bar) => bar.addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b || b.dataset.range === RANGE) return;
  RANGE = b.dataset.range; try { localStorage.setItem('range', RANGE); } catch {}
  paintRange();
  Promise.resolve(curTab === 'live' ? loadLiveAds() : loadHome()).catch((er) => toast(er.message, true));
}));

// التوست في الـ top layer (popover) عشان يبان فوق أي نافذة مفتوحة
const HAS_POPOVER = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
function toast(msg, bad = false) {
  const t = $('#toast');
  msg = String(msg ?? '');
  t.textContent = msg;
  if (HAS_POPOVER) { try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch {} }
  else { const open = $$('dialog[open]').pop(); (open || document.body).appendChild(t); }
  t.className = '';
  void t.offsetWidth;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => {
    t.className = '';
    setTimeout(() => { if (HAS_POPOVER && !t.className) { try { t.hidePopover(); } catch {} } }, 250);
  }, Math.max(3500, msg.length * 70));
}

// ───── نوافذ التأكيد والإدخال (بدل confirm / alert / prompt) ─────
function ask({ title = 'متأكد؟', text = '', ok = 'أيوه، كمّل', cancel = 'إلغاء', danger = false, input = null }) {
  const d = $('#askDialog');
  $('#askTitle').textContent = title;
  $('#askText').textContent = text;
  $('#askText').classList.toggle('hidden', !text);
  $('#askOk').textContent = ok;
  $('#askCancel').textContent = cancel;
  $('#askCancel').classList.toggle('hidden', cancel === null);
  d.classList.toggle('danger', !!danger);
  const lab = $('#askLabel'), inp = $('#askInput');
  lab.classList.toggle('hidden', !input);
  if (input) {
    $('#askLabelText').textContent = input.label || '';
    inp.type = input.type || 'text';
    inp.value = input.value ?? '';
    inp.placeholder = input.placeholder || '';
    inp.inputMode = input.inputmode || '';
    if (input.min != null) inp.min = input.min; else inp.removeAttribute('min');
    inp.required = true;
  } else inp.required = false;
  d.returnValue = '';
  return new Promise((resolve) => {
    d.addEventListener('close', () => {
      const yes = d.returnValue === 'ok';
      resolve(input ? (yes ? inp.value.trim() : null) : yes);
    }, { once: true });
    d.showModal();
    if (input) setTimeout(() => { inp.focus(); inp.select?.(); }, 60);
    else $('#askOk').focus();
  });
}
const uiConfirm = (text, o = {}) => {
  const danger = o.danger ?? /توقف|تمسح|امسح/.test(text);
  return ask({ title: o.title || 'متأكد؟', text, ok: o.ok || (/تمسح|امسح/.test(text) ? '🗑 امسح' : danger ? '⏸ أيوه، وقّف' : 'أيوه، كمّل'), danger });
};
const uiAlert = (text, title = 'تنبيه') => ask({ title, text, ok: 'تمام', cancel: null });
const uiPrompt = (title, input = {}) => ask({ title, ok: 'حفظ', input });

// قفل أي نافذة بزرار ✕ أو بالضغط برّه (ما عدا نافذة المنتج عشان البيانات متضيعش)
document.addEventListener('click', (e) => {
  const x = e.target.closest('[data-close]');
  if (x) { x.closest('dialog')?.close('cancel'); return; }
  if (e.target.tagName === 'DIALOG' && e.target.id !== 'productDialog') {
    const r = e.target.getBoundingClientRect();
    const out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (out) e.target.close('cancel');
  }
});

async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {} };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body) { init.body = JSON.stringify(opts.body); init.headers['content-type'] = 'application/json'; }
  const res = await (opts.files ? hxUpload('/api' + path, opts.body, opts.files) : fetch('/api' + path, init)); // files = رفع ببروجريس بار (upload.js)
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
const TABS = {
  home: { t: 'الرئيسية', load: () => loadHome() },
  live: { t: 'الإعلانات الحالية', load: () => loadLiveAds() },
  hourly: { t: 'تقرير الساعة', load: () => loadHourly() },
  orders: { t: 'الطلبات', load: () => loadOrders() },
  tracking: { t: 'تتبع الأوردرات', load: () => loadTracking() },
  bank: { t: 'بنك المنتجات', load: () => loadBankJs().then(() => window.loadBank?.()) },
  store: { t: 'منتجات الموقع', load: () => loadStoreProducts() },
  creatives: { t: 'الكريتفات', load: () => loadCreatives() },
  reports: { t: 'التقارير', load: () => loadReports() },
  defaults: { t: 'افتراضيات المنتج', load: () => loadDefaults() },
  settings: { t: 'الإعدادات', load: () => loadSettings() },
  logs: { t: 'السجل', load: () => loadLogs() },
};
// بنك المنتجات تقيل (ملف لوحده) — بيتحمّل بس أول ما تفتح القسم
let bankJs = null;
function loadBankJs() {
  return bankJs ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = $('#bankSrc')?.dataset.src || '/bank.js';
    s.onload = ok; s.onerror = () => { bankJs = null; no(new Error('بنك المنتجات متحملش — جرّب تاني')); };
    document.body.appendChild(s);
  });
}
const SECONDARY = ['bank', 'store', 'creatives', 'reports', 'defaults', 'settings', 'logs'];
let curTab = null;
$$('[data-tab]').forEach((b) => b.addEventListener('click', () => { $('#moreSheet').close(); openTab(b.dataset.tab); }));
$('#moreBtn').addEventListener('click', () => $('#moreSheet').showModal());
function openTab(tab) {
  if (!TABS[tab]) tab = 'home';
  const changed = tab !== curTab;
  curTab = tab;
  $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#moreBtn').classList.toggle('active', SECONDARY.includes(tab));
  $$('[data-page]').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  $('#pageTitle').textContent = TABS[tab].t;
  document.title = `${TABS[tab].t} · مدير الإعلانات`;
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  Promise.resolve().then(TABS[tab].load).then(() => hxKeep.after(tab)).catch((e) => { if (e?.message !== 'سجّل دخول') toast(e.message || 'حصل خطأ', true); });
}
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS[t] && t !== curTab) openTab(t); });
function setPending(n) {
  $$('.js-pending').forEach((b) => { b.textContent = n || ''; b.classList.toggle('hidden', !n); });
  $$('.js-pending-dot').forEach((d) => d.classList.toggle('hidden', !n));
}

// ───── home ─────
async function loadHome() {
  loadSyncAt();
  const [o, p] = await Promise.all([api('/overview?range=' + RANGE + branchQ()), api('/products?range=' + RANGE), loadBranchBar(), loadBranchCamps()]);
  products = p;
  $('#masterSwitch').checked = o.automation;
  APPROVAL = o.image_approval !== false;
  setPending(o.pending);
  const capWarn = o.committed >= o.cap * 0.9;
  const P = o.period;
  $('#stats').innerHTML = `
    <div class="stat period"><div class="k">💸 الصرف — ${esc(P.label)}</div><div class="v">${num(P.spend)} ج</div><div class="s">${o.shopify ? `${num(P.orders)} أوردر${P.cpo ? ` · ${num(P.cpo)} ج/أوردر` : ''}${P.roas ? ` · ROAS ${num(P.roas)}` : ''} · ` : ''}${num(P.messages)} رسالة${P.cpmsg ? ` · ${num(P.cpmsg)} ج/رسالة` : ''}</div></div>
    <div class="stat"><div class="k">صرف امبارح</div><div class="v">${num(o.yesterday.spend)} ج</div><div class="s">${num(o.yesterday.messages)} رسالة</div></div>
    <div class="stat"><div class="k">تكلفة الرسالة امبارح</div><div class="v">${o.yesterday.cpmsg ? num(o.yesterday.cpmsg) + ' ج' : '—'}</div><div class="s">آخر ٧ أيام: ${o.week.cpmsg ? num(o.week.cpmsg) + ' ج' : '—'}</div></div>
    ${o.shopify ? `<div class="stat"><div class="k">طلبات Shopify امبارح</div><div class="v">${num(o.yesterday.orders)}</div><div class="s">تكلفة الطلب: ${o.yesterday.cpo ? num(o.yesterday.cpo) + ' ج' : '—'} · ٧ أيام: ${num(o.week.orders)} طلب</div></div>` : ''}
    <div class="stat"><div class="k">صرف آخر ٧ أيام</div><div class="v">${num(o.week.spend)} ج</div><div class="s">${num(o.week.messages)} رسالة</div></div>
    <div class="stat"><div class="k">إعلانات شغالة</div><div class="v">${num(o.live)}</div><div class="s">${o.pending ? `⏳ ${o.pending} قرار مستني موافقتك` : 'مفيش قرارات مستنية'}</div></div>
    <div class="stat ${o.balance != null && o.balance <= o.balance_limit ? 'warn' : ''}"><div class="k">رصيد الحساب الإعلاني${o.balance_2 !== undefined || o.balance_3 !== undefined ? ' 👕 الملابس' : ''}</div><div class="v">${o.balance != null ? num(o.balance) + ' ج' : '—'}</div><div class="s">تنبيه عند ${num(o.balance_limit)} ج</div></div>
    ${[[o.balance_2, '📦 المنتجات'], [o.balance_3, '🛋 الأثاث']].filter(([b]) => b !== undefined).map(([b, n]) => `<div class="stat ${b != null && b <= o.balance_limit ? 'warn' : ''}"><div class="k">رصيد الحساب الإعلاني ${n}</div><div class="v">${b != null ? num(b) + ' ج' : '—'}</div><div class="s">تنبيه عند ${num(o.balance_limit)} ج</div></div>`).join('')}
    <div class="stat ${capWarn ? 'warn' : ''}"><div class="k">الميزانية اليومية الحالية</div><div class="v">${num(o.branch_budget ?? o.committed)} ج</div><div class="s">${o.branch_budget != null ? `الحساب كله: ${num(o.committed)} ج · ` : ''}السقف: ${num(o.cap)} ج</div></div>`;
  renderProducts();
  loadTrash();
}

// ───── سلة المنتجات ─────
async function loadTrash() {
  const list = await api('/products/trash').catch(() => []);
  $('#trashBox').classList.toggle('hidden', !list.length);
  $('#trashCount').textContent = list.length;
  $('#trashList').innerHTML = list.map((p) => `
    <div class="trash-item" data-id="${p.id}" data-name="${esc(p.name)}">
      ${p.image ? `<img src="/media/products/${esc(p.image)}" loading="lazy" alt="">` : '<span class="ph">📦</span>'}
      <div class="ti-txt"><b>${esc(p.name)}</b><small>${p.days_left ? `بيتمسح نهائي بعد ${num(p.days_left)} يوم` : 'بيتمسح نهائي النهارده'}</small></div>
      <button class="btn small" data-restore>↩️ رجّعه</button>
      <button class="btn small danger" data-forever>❌ امسح نهائي</button>
    </div>`).join('');
}
$('#trashList').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); const it = e.target.closest('.trash-item');
  if (!b || !it) return;
  const { id, name } = it.dataset;
  if ('restore' in b.dataset) {
    await act(b, () => api(`/products/${id}/restore`, { body: {} }));
    loadHome();
  } else if ('forever' in b.dataset) {
    if (!await uiConfirm(`تمسح «${name}» نهائي؟\nكل كريتفاته وأرقامه وصوره هتتمسح ومش هتقدر ترجّعه.`, { ok: '❌ امسح نهائي', danger: true })) return;
    await act(b, () => api(`/products/${id}`, { method: 'DELETE' }));
    loadTrash();
  }
});

// اختيارات الميديا للمنتج (صور الإعلانات / إعلانات الصور / الفيديو)
const vMode = (p) => (['generate', 'own', 'both', 'none'].includes(p.video_mode) ? p.video_mode : (Number(p.video_enabled) ? 'generate' : 'none'));
const VMODE_TXT = { generate: '🎬 فيديو السيستم (slideshow)', own: '📹 فيديوهاتي (كل فيديو إعلان)', both: '🎬 + 📹 الاتنين', none: 'من غير فيديو' };
const newImgs = (p) => p.images.filter((i) => !i.ad_used).length;
const newVids = (p) => (p.videos || []).filter((v) => !v.ad_used).length;
const ownNew = (p) => [newImgs(p) && `${newImgs(p)} صورة جديدة`, ['own', 'both'].includes(vMode(p)) && newVids(p) && `${newVids(p)} فيديو`].filter(Boolean).join(' + ') || 'مفيش جديد — ارفع';
const shopHint = (p) => {
  if ((p.shop_images || []).length) return 'للصفحة بس — مش هتنزل في الإعلانات';
  const fromAds = p.media_source === 'own' ? p.images.length : true;
  return fromAds ? 'اختياري — الصفحة هتاخد صور الإعلانات' : p.shop_url ? 'اختياري — الصفحة موجودة' : '⚠️ مفيش صور إعلانات — ارفع هنا صور للصفحة';
};
function mediaHint(p) {
  const src = p.media_source === 'own' ? '📸 صوري بس' : '✨ Gemini يعمل صور جديدة';
  const ads = p.image_ad_mode === 'carousel' ? '🎠 الصور في إعلان كاروسيل واحد' : '🖼 كل صورة إعلان لوحدها';
  return `${src} · ${ads} · ${VMODE_TXT[vMode(p)]}`;
}

// الدرافت اللي جاي من بنك المنتجات: ناقصه إيه قبل ما يتنشر
function draftMiss(p) {
  const miss = [!String(p.price || '').trim() && 'سعر البيع', !p.order_system && 'سيستم الأوردرات', p.order_system !== 'hotan' && !p.se_branch && 'الفرع'].filter(Boolean);
  return miss.length ? `<span>ناقص</span>: ${miss.map((x) => `<span>${x}</span>`).join('، ')}` : '<span>راجع بياناته واحفظ علشان تقدر تنشره</span>';
}
function renderProducts() {
  const box = $('#products');
  if (!products.length) { box.innerHTML = '<div class="empty">ضيف أول منتج وارفع صوره الأساسية</div>'; return; }
  const list = BRANCH === 'all' ? products : products.filter((p) => String(p.branch) === BRANCH);
  if (!list.length) { box.innerHTML = '<div class="empty">مفيش منتجات في الفرع ده</div>'; return; }
  box.innerHTML = list.map((p) => `
    <div class="product m-${p.mode}${p.draft ? ' is-draft' : ''}" data-id="${p.id}">
      ${p.draft ? `<div class="draft-bar"><span>📝 <b>درافت</b> — ${draftMiss(p)}</span><button class="btn small primary" data-edit>✏️ كمّل بياناته</button></div>` : ''}
      <div class="p-head">
        <div><h3>${esc(p.name)}</h3><div class="price">${p.ad_goal === 'website' ? '🛒 Shopify' : '💬 رسايل'}${p.acc ? ` · ${{ 2: '📦 حساب المنتجات', 3: '🛋 حساب الأثاث' }[p.acc] || '👕 حساب الملابس'}` : ''} · ${esc(p.price || '')} · ${num(p.creatives_per_day)} كريتف/يوم × ${num(p.budget_per_creative)} ج</div></div>
        <button class="btn small ghost" data-edit>تعديل</button>
      </div>
      <div class="thumbs">
        ${p.images.map((i) => `<div class="thumb ${p.media_source === 'own' && i.ad_used ? 'used' : ''}"><img src="/media/products/${esc(i.file)}" loading="lazy"><button data-delimg="${i.id}" title="مسح">✕</button></div>`).join('')}
        ${(p.videos || []).map((v) => `<div class="thumb ${v.ad_used ? 'used' : ''}"><video src="/media/products/${esc(v.file)}#t=0.5" muted playsinline preload="metadata"></video><span class="vbadge">▶</span><button data-delvid="${v.id}" title="مسح">✕</button></div>`).join('')}
        <label class="thumb add" title="رفع صور أو فيديوهات">+<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov,.m4v" multiple hidden data-upload></label>
      </div>
      <div class="shop-imgs" data-shopzone>
        <div class="shop-imgs-t">🛒 صور صفحة Shopify <small>${shopHint(p)}</small>${p.shopify_product_id || p.shop_url ? '' : '<button type="button" class="btn small" data-shopgen title="بيخصم من رصيد Gemini">✨ ولّد صورة واحدة بـ Gemini</button>'}</div>
        <div class="thumbs">
          ${(p.shop_images || []).map((i) => `<div class="thumb zoomable ${i.on_shopify ? 'onshop' : ''}" data-shopimg="${i.id}"><img src="/media/products/${esc(i.file)}" loading="lazy" alt=""><button data-delshop="${i.id}" title="مسح">✕</button></div>`).join('')}
          <label class="thumb add" title="رفع صور لصفحة Shopify بس">+<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-uploadshop></label>
        </div>
      </div>
      <div class="modes">
        ${Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}" class="${p.mode === k ? 'on' : ''}">${m.label}</button>`).join('')}
      </div>
      <div class="mode-hint">${MODES[p.mode].hint}</div>
      <div class="mode-hint sys-line"><span>🧾 أوردراته تتسجل في</span>: <b translate="no">${p.order_system === 'hotan' ? 'HOTAN OPERATION' : p.draft && !p.order_system ? '—' : 'Stores Empire'}</b>${p.order_system === 'hotan' && HB[p.hotan_branch] ? ` · <b>${HB[p.hotan_branch].join(' ')}</b>` : ''}</div>${p.order_system === 'hotan' && !HB[p.hotan_branch] ? '<div class="mode-hint warn-txt">⚠️ اختار فرع HOTAN OPERATION من «تعديل»</div>' : ''}
      ${p.unit_cost ? `<div class="mode-hint">💰 تكلفة القطعة: ${num(p.unit_cost)} ج</div>` : (p.ad_goal === 'website' ? '<div class="mode-hint warn-txt">💰 حط تكلفة القطعة عشان تقرير الربح</div>' : '')}
      ${(() => { try { const o = JSON.parse(p.qty_offers || '[]'); return o.length ? `<div class="mode-hint">🔥 ${o.map((x) => `${x.qty} قطع بـ ${num(x.total)}`).join(' · ')}</div>` : ''; } catch { return ''; } })()}
      <div class="mode-hint">📏 ${esc(p.sizes || 'من غير مقاس')} · 🎨 ${esc(p.colors || 'من غير لون')} · ⚖️ ${p.ask_weight === '1' ? 'بيسأل عن الوزن' : p.ask_weight === '0' ? 'مش بيسأل عن الوزن' : p.sizes ? 'بيسأل عن الوزن (فيه مقاسات)' : 'مش بيسأل عن الوزن'}</div>
      <div class="mode-hint">${mediaHint(p)}</div>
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
      ${reviewBox(p)}
      <div class="pipe">
        <label><input type="checkbox" data-step="creative" checked> ${p.media_source === 'own' ? `📸 إعلانات من صورك <small>(${ownNew(p)})</small>` : `🎨 كريتف جديد <small>(${num(p.creatives_per_day)}${newVids(p) && ['own', 'both'].includes(vMode(p)) ? ` + ${newVids(p)} فيديو` : ''})</small>`}</label>
        <label><input type="checkbox" data-step="shopify" ${p.ad_goal === 'website' || p.shop_url ? 'checked' : ''}> 🛒 صفحة Shopify <small>${p.shop_url ? '(موجودة — هتتضاف لها الصور)' : (p.shop_images || []).length ? `(${p.shop_images.length} صورة للصفحة)` : '(بصور الكريتف)'}</small></label>
        <label><input type="checkbox" data-step="ads" checked> 📣 إعلان <small data-adkind>${p.ad_goal === 'website' || p.shop_url ? 'Conversion' : 'رسايل'}</small></label>
        <button class="btn primary" data-pipe ${p.draft ? 'disabled title="كمّل بياناته الأول"' : ''}>🚀 نشر</button>
        <label class="appr" title="لو مقفول، الصور بتتنشر على Shopify والإعلانات على طول من غير ما تستناك"><input type="checkbox" data-approval ${APPROVAL ? 'checked' : ''}> 👀 استنى موافقتي على الصور</label>
      </div>
      <div class="p-actions">
        ${p.shopify_status === 'pending' ? '<button class="btn small primary" data-shp="approve">✅ انشر صفحة Shopify</button><button class="btn small" data-shp="reject">❌ امسح المسودة</button>' : ''}
        <button class="btn small" data-view>الكريتفات</button>
        <button class="btn small" data-own title="ارفع صورة إعلان جاهزة وهتتنشر بميزانية المنتج من غير ما يتعمل كريتف جديد">📤 موّل كريتف جاهز</button>
        <button class="btn small danger" data-pauseall>⏸ وقّف كل إعلاناته</button>
        <button class="btn small danger" data-trash title="يتنقل للسلة 30 يوم وتقدر ترجّعه">🗑 امسح المنتج</button>
      </div>
      ${adsTable(p)}
    </div>`).join('');
}

// كريتف جاهز: تختار صور الإعلان ← (اختياري) العنوان ونص البوست ← تتنشر إعلانات بميزانية المنتج
function ownCreative(p) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp'; inp.multiple = true;
  inp.onchange = async () => {
    const files = [...inp.files];
    if (!files.length) return;
    const headline = prompt('عنوان الإعلان (سيبه فاضي وClaude يكتبه من الصورة):', '') ?? null;
    if (headline === null) return;
    const post = prompt('نص البوست (سيبه فاضي وClaude يكتبه):', '') ?? null;
    if (post === null) return;
    const budget = Number(p.budget_per_creative) || 0;
    if (!await uiConfirm(`هيتعمل ${files.length} إعلان لـ «${p.name}» من الصور دي بميزانية ${budget} ج/يوم لكل واحد (${files.length * budget} ج/يوم) — من غير ما يتعمل كريتف جديد. تكمل؟`, { ok: 'موّل' })) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('images', f));
    fd.append('headline', headline); fd.append('post_text', post);
    try {
      const j = await api(`/products/${p.id}/own-creative`, { body: fd, files });
      toast(j.message);
    } catch (e) { toast(e.message, true); }
  };
  inp.click();
}

// الصور المستنية موافقتك: ✅ / ❌ لكل صورة، وبعدين «تأكيد» — الموافق عليها بس هي اللي بتتنشر
function reviewBox(p) {
  const list = p.review || [];
  if (!list.length) return '';
  const st = (c) => (c.review_ok === 1 ? true : REVIEW[c.id]);
  const n = list.filter((c) => st(c) !== undefined).length;
  return `
    <div class="review-box">
      <div class="rv-head">👀 <b>${list.length}</b> صورة مستنية موافقتك — مفيش حاجة اتنشرت لسه <small>(${n} من ${list.length} اتحسمت)</small></div>
      <div class="rv-grid">
        ${list.map((c) => `
          <div class="rv-item ${st(c) === true ? 'yes' : st(c) === false ? 'no' : ''}" data-rv="${c.id}">
            <a href="/media/creatives/${esc(c.files[0] || '')}" target="_blank" class="rv-img">${cImg(c.files[0], c.files)}${kBadge(c.kind, true)}</a>
            <div class="rv-cap"><b>C${c.id}</b> ${esc(c.headline || '')}</div>
            <details class="rv-post"><summary>البوست</summary><div>${esc(c.post_text || '').replace(/\n/g, '<br>')}</div></details>
            <div class="rv-btns">
              <button class="btn small ${st(c) === true ? 'primary' : ''}" data-rvset="1" ${c.review_ok === 1 ? 'disabled' : ''}>✅ تمام</button>
              <button class="btn small ${st(c) === false ? 'danger' : ''}" data-rvset="0" ${c.review_ok === 1 ? 'disabled' : ''}>❌ امسحها</button>
            </div>
          </div>`).join('')}
      </div>
      <div class="rv-actions">
        <button class="btn small" data-rvall="1">✅ علّم الكل تمام</button>
        <button class="btn primary" data-rvsend>تأكيد وكمّل النشر</button>
        <button class="btn small danger" data-rvall="0">❌ ارفض الكل</button>
      </div>
    </div>`;
}

// جودة الإعلان من أول ما اشتغل: CTR · CPC · CPM — أخضر في الحد الكويس، أصفر قريب منه، أحمر بعيد
const QUALITY = {
  ctr: { good: 2, warn: 1.5, higher: true },   // % — من 2 لفوق كويس
  cpc: { good: 1.5, warn: 2 },                  // ج — جنيه لجنيه ونص
  cpm: { good: 200, warn: 250 },                // ج لكل 1000 ظهور — 150 لـ 200
};
function qLevel(k, v) {
  const t = QUALITY[k];
  if (t.higher) return v >= t.good ? 'q-good' : v >= t.warn ? 'q-warn' : 'q-bad';
  return v <= t.good ? 'q-good' : v <= t.warn ? 'q-warn' : 'q-bad';
}
function qStrip(spend, clicks, imp) {
  spend = Number(spend) || 0; clicks = Number(clicks) || 0; imp = Number(imp) || 0;
  const chip = (k, lbl, v, txt, tip) => `<span class="q-chip ${v == null ? 'q-na' : qLevel(k, v)}" title="${tip}"><span>${lbl}</span><b>${v == null ? '—' : txt}</b></span>`;
  const ctr = imp ? 100 * clicks / imp : null;
  const cpc = clicks ? spend / clicks : null;
  const cpm = imp ? 1000 * spend / imp : null;
  return `<div class="q-strip" title="من أول ما اشتغل"><span class="q-chips">
    ${chip('ctr', 'CTR', ctr, ctr != null ? ctr.toFixed(2) + '%' : '', 'نسبة الضغطات للظهور — الكويس من 2% لفوق')}
    ${chip('cpc', 'CPC', cpc, cpc != null ? cpc.toFixed(2) + ' ج' : '', 'تكلفة الضغطة — الكويس من جنيه لجنيه ونص')}
    ${chip('cpm', 'CPM', cpm, cpm != null ? num(Math.round(cpm)) + ' ج' : '', 'تكلفة كل 1000 ظهور — الكويس 150 لـ 200 جنيه')}
  </span></div>`;
}

// جدول أرقام الإعلان: الفترة على الجنب، وقدامها الصرف · الأوردرات (أحمر لو صرف ومفيش) · التكلفة · ROAS
function mGrid(unit, rows, web) {
  const cell = (v, cls) => (v ? `<span class="mg-c ${cls}">${v}</span>` : '<span class="mg-c mg-na">—</span>');
  return `<div class="mgrid${web ? '' : ' no-roas'}">
    <span></span><span class="mg-h">الصرف</span><span class="mg-h">${unit === 'أوردر' ? 'الأوردرات' : 'الرسايل'}</span><span class="mg-h">ج/${unit}</span>${web ? '<span class="mg-h">ROAS</span>' : ''}
    ${rows.map(([label, kind, spend, res, cost, roas]) => `
      <span class="m-lbl m-${kind}">${esc(label)}</span>
      <span class="mg-c m-spend">${num(Math.round(spend || 0))}</span>
      <span class="mg-c ${!Number(res) && Number(spend) > 0 ? 'm-zero' : 'm-res'}">${num(res || 0)}</span>
      ${cell(cost ? num(cost) : '', 'm-cost')}
      ${web ? cell(roas ? num(roas) : '', 'm-roas') : ''}`).join('')}
  </div>`;
}

// صندوق الإعلانات مطوي افتراضيًا — بيفتح بس لما تدوس عليه، وبيفضل مفتوح لو الصفحة اتحدّثت
const ADS_OPEN = new Set();
document.addEventListener('toggle', (e) => { const d = e.target; if (d.dataset?.adsbox) d.open ? ADS_OPEN.add(d.dataset.adsbox) : ADS_OPEN.delete(d.dataset.adsbox); }, true);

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
      <div class="ad-top">
        <div class="ad-img">${cImg(a.files[0], a.files)}${kBadge(a.kind)}</div>
        <div class="ad-main">
          <div class="ad-title"><b>C${a.id}</b> <span class="tag ${a.status}">${STATUS[a.status] || a.status}</span> ${fbPill(a)} ${esc(a.headline || a.angle || '')}</div>
          ${a.meta_review && ['DISAPPROVED', 'WITH_ISSUES'].includes(a.meta_status) ? `<div class="errtxt">سبب الرفض: ${esc(a.meta_review).slice(0, 200)}</div>` : ''}
          ${a.status === 'failed' && a.error ? `<div class="errtxt">${esc(a.error).slice(0, 160)}</div>` : ''}
        </div>
      </div>
      ${mGrid(unit(a), [
        [rangeLbl(), 'per', a.per.spend, res(a.per, a), cost(a.per, a), web(a) ? a.per.roas : null],
        ['الإجمالي', 'tot', a.total.spend, res(a.total, a), cost(a.total, a), web(a) ? a.total.roas : null],
      ], web(a))}
      ${qStrip(a.total.spend, a.total.clicks, a.total.impressions)}
      <div class="ad-foot">
        <span class="m-meta"><span>${num(a.daily_budget)} ج/يوم</span>${a.batch_date ? ` · <span>من</span> <span>${esc(a.batch_date)}</span>` : ''}</span>
        <div class="ad-act">
          ${a.status === 'live' ? '<button class="btn small" data-ad="pause" title="إيقاف">⏸ وقّف</button>' : ''}
          ${a.status === 'paused' ? '<button class="btn small" data-ad="activate" title="تشغيل">▶️ شغّل</button>' : ''}
          ${a.status === 'failed' ? '<button class="btn small" data-ad="retry">↻ انشر تاني</button>' : ''}
          ${a.status === 'draft' ? '<button class="btn small" data-ad="retry">📣 انشر</button>' : ''}
          ${['failed', 'draft'].includes(a.status) ? '<button class="btn small danger" data-ad="del" title="يتمسح، وصورك اللي اتعمل بيها ترجع جديدة عشان تستخدمها تاني">🗑 امسح</button>' : ''}
          ${a.on_shopify ? '<button class="btn small danger" data-ad="unshop" title="الصورة مش عاجباك؟ تتشال من صفحة المنتج على Shopify">🗑 من Shopify</button>' : ''}
        </div>
      </div>
    </div>`;
  const totalRes = sum((a) => res(a.per, a));
  return `
    <details class="ads-box" data-adsbox="${p.id}" ${ADS_OPEN.has(String(p.id)) ? 'open' : ''}>
      <summary>📣 الإعلانات: <b>${live.length}/${ads.length}</b> شغال · صرف ${rangeLbl()} <b>${num(Math.round(sum((a) => a.per.spend)))} ج</b> · ${num(totalRes)} نتيجة</summary>
      ${ads.map(row).join('')}
    </details>`;
}

$('#products').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-approval]')) return;
  const on = e.target.checked;
  const r = await act(null, () => api('/settings', { body: { image_approval: on ? '1' : '0' } }), on ? '👀 الصور الجديدة هتستنى موافقتك قبل النشر' : '⚡ الصور هتتنشر على طول من غير موافقة');
  if (r) { APPROVAL = on; $$('[data-approval]').forEach((c) => { c.checked = on; }); } else e.target.checked = !on;
});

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
    const own = p.media_source === 'own';
    const vids = ['own', 'both'].includes(vMode(p)) ? newVids(p) : 0;
    if (st.creative && own && !newImgs(p) && !vids) return toast(p.images.length || (p.videos || []).length ? 'كل صورك وفيديوهاتك اتعمل بيها إعلانات قبل كده — ارفع جديد' : 'ارفع صور أو فيديوهات المنتج الأول', true);
    if (st.creative && !own && !p.images.length) return toast('ارفع صور المنتج الأول', true);
    const lines = [];
    const carousel = p.image_ad_mode === 'carousel';
    if (st.creative && own) {
      const n = newImgs(p);
      if (n) lines.push(`📸 ${n} صورة من صورك هتتعمل إعلانات ${carousel && n >= 2 ? `— كلهم في إعلان كاروسيل واحد${n > 10 ? ' (كل 10 صور كاروسيل)' : ''}` : '— كل صورة إعلان لوحدها'} (من غير موافقة)`);
      if (n && ['generate', 'both'].includes(vMode(p))) lines.push('🎬 + فيديو slideshow من صورك (إعلان لوحده)');
      if (vids) lines.push(`📹 ${vids} فيديو من فيديوهاتك — كل فيديو إعلان لوحده`);
    } else if (st.creative) {
      lines.push(`🎨 هيتعمل ${p.creatives_per_day} كريتف جديد${carousel ? ' — الصور هتتجمع في إعلان كاروسيل واحد' : ''}`);
      if (vids) lines.push(`📹 + ${vids} فيديو من فيديوهاتك — كل فيديو إعلان لوحده`);
    }
    if (st.shopify) lines.push(p.shop_url ? '🛒 الصور الجديدة هتتضاف لصفحة Shopify الموجودة' : `🛒 هتتعمل صفحة على Shopify ${(p.shop_images || []).length ? `بـ ${p.shop_images.length} صورة من «صور صفحة Shopify» + صور الإعلانات لو فيه` : 'بصور الكريتف'} وهتتنشر في المتجر على طول`);
    if (st.ads) lines.push(`📣 ${st.creative ? 'الإعلانات' : 'الكريتفات المسودة هتتنشر إعلانات'} (${st.shopify || p.ad_goal === 'website' ? 'Conversion على الموقع' : 'رسايل'}) بميزانية ${p.budget_per_creative} ج/يوم لكل إعلان${st.creative && !own ? ` — حوالي ${(carousel ? 2 : p.creatives_per_day) * p.budget_per_creative + vids * p.budget_per_creative} ج/يوم` : ''}`);
    if (st.creative && APPROVAL && !own) lines.push('\n👀 الصور هتستنى موافقتك هنا (أو على تليجرام) — مفيش حاجة هتتنشر قبلها');
    if (!await uiConfirm(`«${p.name}»\n\n${lines.join('\n')}\n\nتكمل؟`)) return;
    pipeBtn.disabled = true;
    try {
      const r = await api(`/products/${p.id}/pipeline`, { body: st });
      if (r.message.includes('⚠️')) uiAlert(r.message, 'تنبيه'); else toast(r.message);
    } catch (e) { uiAlert(e.message, 'حصلت مشكلة'); }
    finally { pipeBtn.disabled = false; }
    setTimeout(loadHome, 1500);
    return;
  }
  // ───── موافقة الصور ─────
  const rvSet = e.target.closest('button[data-rvset]');
  if (rvSet) {
    const item = rvSet.closest('[data-rv]');
    REVIEW[item.dataset.rv] = rvSet.dataset.rvset === '1';
    renderProducts();
    return;
  }
  const rvAll = e.target.closest('button[data-rvall]');
  if (rvAll) {
    const p = products.find((x) => String(x.id) === rvAll.closest('.product').dataset.id);
    for (const c of p.review || []) if (c.review_ok !== 1) REVIEW[c.id] = rvAll.dataset.rvall === '1';
    renderProducts();
    return;
  }
  const rvSend = e.target.closest('button[data-rvsend]');
  if (rvSend) {
    const p = products.find((x) => String(x.id) === rvSend.closest('.product').dataset.id);
    const open = (p.review || []).filter((c) => c.review_ok !== 1);
    const decisions = {};
    for (const c of open) if (REVIEW[c.id] !== undefined) decisions[c.id] = REVIEW[c.id];
    const left = open.length - Object.keys(decisions).length;
    if (!Object.keys(decisions).length) return toast('علّم ✅ أو ❌ على الصور الأول', true);
    const yes = Object.values(decisions).filter(Boolean).length, no = Object.values(decisions).length - yes;
    const txt = `${yes ? `✅ ${yes} صورة هتتنشر` : ''}${yes && no ? '\n' : ''}${no ? `🗑 ${no} صورة هتتمسح ومش هتتنشر` : ''}${left ? `\n\n⏳ فاضل ${left} صورة محسمتهاش — النشر هيستنى لحد ما تحسمهم` : '\n\nبعدها النشر هيكمّل لوحده (Shopify + الإعلانات) وتتابعه على تليجرام.'}`;
    if (!await uiConfirm(txt, { title: `«${p.name}»`, ok: 'تأكيد', danger: false })) return;
    const r = await act(rvSend, () => api(`/products/${p.id}/review`, { body: { decisions } }));
    if (r) { for (const k of Object.keys(decisions)) delete REVIEW[k]; }
    loadHome();
    return;
  }
  const adBtn = e.target.closest('button[data-ad]');
  if (adBtn) {
    const cid = adBtn.closest('.ad-row').dataset.cid;
    const a = adBtn.dataset.ad;
    if (a === 'del') {
      if (!await uiConfirm(`تمسح الإعلان C${cid}؟\nلو اتعمل من صورك أو فيديوهاتك، هترجع «جديدة» وتقدر تعمل بيها إعلان تاني.`, { ok: '🗑 امسح', danger: true })) return;
      await act(adBtn, () => api(`/creatives/${cid}`, { method: 'DELETE' }));
      loadHome();
      return;
    }
    if (a === 'unshop') {
      if (!await uiConfirm(`تشيل صورة C${cid} من صفحة المنتج على Shopify؟\nولو إعلانها شغال هيتوقف كمان.`, { ok: '🗑 شيلها', danger: true })) return;
      await act(adBtn, () => api(`/creatives/${cid}/unshop`, { body: {} }));
      loadHome();
      return;
    }
    if (a === 'pause' && !await uiConfirm(`توقف الإعلان C${cid} على فيسبوك؟`)) return;
    if (a === 'retry' && !await uiConfirm(`تنشر C${cid} إعلان دلوقتي؟`)) return;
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
  } else if (b.dataset.delvid) {
    if (!await uiConfirm('تمسح الفيديو ده؟ (لو اتعمل بيه إعلان، الإعلان بيفضل زي ما هو)')) return;
    await act(b, () => api(`/videos/${b.dataset.delvid}`, { method: 'DELETE' }));
    loadHome();
  } else if ('shopgen' in b.dataset) {
    b.textContent = '⏳ بيولّد…';
    await act(b, () => api(`/products/${b.closest('.product').dataset.id}/shop-images/generate`, { body: {} }));
    loadHome();
  } else if (b.dataset.delshop) {
    if (!await uiConfirm('تمسح الصورة دي؟ (لو على صفحة Shopify هتتشال منها كمان)')) return;
    await act(b, () => api(`/shop-images/${b.dataset.delshop}`, { method: 'DELETE' }));
    loadHome();
  } else if (b.dataset.delimg) {
    if (!await uiConfirm('تمسح الصورة دي؟')) return;
    await act(b, () => api(`/images/${b.dataset.delimg}`, { method: 'DELETE' }));
    loadHome();
  } else if (b.dataset.shp) {
    const a = b.dataset.shp;
    if (a === 'create' && !await uiConfirm(`هعمل صفحة لـ «${p.name}» على Shopify كمسودة (مش هتظهر في المتجر لحد ما توافق). تكمل؟`)) return;
    if (a === 'reject' && !await uiConfirm('تمسح المسودة من Shopify؟')) return;
    await act(b, () => api(`/products/${id}/shopify${a === 'create' ? '' : '/' + a}`, { body: {} }));
    loadHome();
  } else if ('edit' in b.dataset) openProduct(p);
  else if ('gen' in b.dataset) {
    if (!p.images.length) return toast('ارفع صور المنتج الأول', true);
    if (!await uiConfirm(`هيتعمل ${p.creatives_per_day} كريتف جديد لـ «${p.name}» ويتنشروا بميزانية ${p.budget_per_creative} ج/يوم لكل واحد. تكمل؟`)) return;
    act(b, () => api(`/products/${id}/generate`, { body: {} }));
  } else if ('own' in b.dataset) {
    ownCreative(p);
  } else if ('view' in b.dataset) {
    $('#creativeFilter').value = id;
    openTab('creatives');
  } else if ('trash' in b.dataset) {
    if (!await uiConfirm(`تمسح «${p.name}»؟\n\n• هيتنقل للسلة وتقدر ترجّعه خلال 30 يوم\n• إعلاناته الشغالة هتتوقف${p.shopify_status === 'active' ? '\n• صفحته على Shopify هتتحول مسودة' : ''}`, { ok: '🗑 امسح', danger: true })) return;
    await act(b, () => api(`/products/${id}/trash`, { body: {} }));
    loadHome();
  } else if ('pauseall' in b.dataset) {
    if (!await uiConfirm(`توقف كل إعلانات «${p.name}» الشغالة على فيسبوك؟`)) return;
    const r = await act(b, () => api(`/products/${id}/pause-all`, { body: {} }));
    if (r) toast(`اتوقف ${r.paused} إعلان${r.errors.length ? ' — فيه أخطاء في السجل' : ''}`);
    loadHome();
  }
});

$('#products').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-upload], [data-uploadshop]')) return;
  const id = e.target.closest('.product').dataset.id;
  if (e.target.matches('[data-uploadshop]')) { await uploadShop(id, [...e.target.files]); return loadHome(); }
  await uploadMedia(id, [...e.target.files]);
  loadHome();
});

// نافذة المنتج: الصور والفيديوهات بتتجمع فوق بعض (اختار واحدة واحدة أو كذا مرة، أو اسحبهم وارميهم على الخانة)
// كل ملف بيظهر صغير وعليه ✕ تشيله بيه — وبيترفعوا كلهم مع «حفظ»
const picks = { img: [], vid: [], shop: [] };
const pickKey = (f) => `${f.name}|${f.size}|${f.lastModified}`;
function addPicks(kind, files) {
  const isV = (f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  const added = [];
  for (const f of files) {
    const k = isV(f) ? 'vid' : /^image\/(jpeg|png|webp)$/.test(f.type) ? (kind === 'shop' ? 'shop' : 'img') : null; // نفس الأنواع اللي السيرفر بياخدها
    if (!k) continue;
    if (picks[k].some((x) => pickKey(x) === pickKey(f))) continue;
    f._url = URL.createObjectURL(f);
    picks[k].push(f); added.push(f.name);
  }
  renderPicks();
  if (added.length) toast(`اتضاف: ${added.join('، ')} ✅ (${picks.img.length} صورة · ${picks.vid.length} فيديو${picks.shop.length ? ` · ${picks.shop.length} لـ Shopify` : ''})`);
}
function renderPicks() {
  for (const k of ['img', 'vid', 'shop']) {
    const box = $({ img: '#newImgsList', vid: '#newVidsList', shop: '#newShopList' }[k]);
    if (!box) continue;
    box.innerHTML = picks[k].map((f, i) => `<div class="pick" title="${esc(f.name)}">${k !== 'vid' ? `<img src="${f._url}">` : `<video src="${f._url}#t=0.5" muted playsinline preload="metadata"></video><span class="vbadge">▶</span>`}<button type="button" data-unpick="${k}:${i}" title="شيل">✕</button></div>`).join('')
      + (picks[k].length ? `<small class="pick-count">${picks[k].length} ${k !== 'vid' ? 'صورة' : 'فيديو'}</small>` : '');
  }
}
for (const [id, k] of [['#newImgs', 'img'], ['#newVids', 'vid'], ['#newShop', 'shop']]) {
  const inp = $(id);
  inp.addEventListener('change', () => { addPicks(k, [...inp.files]); inp.value = ''; });
  const zone = inp.closest('label');
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drop-on'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drop-on'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('drop-on'); addPicks(k, [...e.dataTransfer.files]); });
}
// سحب ملفات من الجهاز: لو اتسابت في أي حتة في نافذة المنتج بتتضاف برضه (الصور للصور والفيديو للفيديو)
// ولو اتسابت بره أي مكان مخصص، المتصفح ميفتحش الملف ويضيّع اللي اتكتب
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
const isMedia = (f) => /^(image\/(jpeg|png|webp)|video\/)/.test(f.type) || /\.(jpe?g|png|webp|mp4|mov|m4v|webm)$/i.test(f.name);
document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (e.target.closest?.('#productDialog')) addPicks(null, [...e.dataTransfer.files]);
});
// كارت المنتج في الرئيسية: اسحب الصور أو الفيديوهات وسيبها على الكارت ← بتترفع على طول زي زرار «+»
let dropCard = null;
const markCard = (c) => { if (dropCard === c) return; dropCard?.classList.remove('drop-on'); dropCard = c; c?.classList.add('drop-on'); };
$('#products').addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  const c = e.target.closest('.product');
  if (!c) return markCard(null);
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; markCard(c);
});
$('#products').addEventListener('dragleave', (e) => { if (!e.relatedTarget || !dropCard?.contains(e.relatedTarget)) markCard(null); });
$('#products').addEventListener('drop', async (e) => {
  const c = e.target.closest('.product');
  markCard(null);
  if (!hasFiles(e) || !c) return;
  e.preventDefault(); e.stopPropagation();
  const all = [...e.dataTransfer.files], files = all.filter(isMedia);
  if (!files.length) return toast('اسحب صور (jpg / png / webp) أو فيديوهات (mp4 / mov) بس', true);
  if (files.length < all.length) toast(`اتساب ${all.length - files.length} ملف مش صورة ولا فيديو`, true);
  if (e.target.closest('[data-shopzone]')) await uploadShop(c.dataset.id, files);
  else await uploadMedia(c.dataset.id, files);
  loadHome();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-unpick]');
  if (!b) return;
  e.preventDefault();
  const [k, i] = b.dataset.unpick.split(':');
  const [f] = picks[k].splice(Number(i), 1);
  if (f?._url) URL.revokeObjectURL(f._url);
  renderPicks();
  toast(`اتشالت: ${f?.name || ''}`);
});

// صور وفيديوهات المنتج: الصور لـ /images والفيديوهات لـ /videos
async function uploadMedia(id, files) {
  const vids = files.filter((f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name));
  const imgs = files.filter((f) => !vids.includes(f));
  const big = vids.find((f) => f.size > 500 * 1024 * 1024);
  if (big) { toast(`الفيديو «${big.name}» أكبر من 500 ميجا — صغّره الأول`, true); return; }
  const out = [];
  if (imgs.length) {
    const fd = new FormData(); imgs.forEach((f) => fd.append('images', f));
    try { const r = await api(`/products/${id}/images`, { body: fd, files: imgs }); out.push(`${r.uploaded} صورة`); } catch (x) { if (x.cancelled) { toast(x.message, true); return out; } toast('الصور مترفعتش: ' + x.message, true); }
  }
  if (vids.length) {
    const fd = new FormData(); vids.forEach((f) => fd.append('videos', f));
    try { const r = await api(`/products/${id}/videos`, { body: fd, files: vids }); out.push(`${r.uploaded} فيديو`); } catch (x) { if (x.cancelled) { toast(x.message, true); return out; } toast('الفيديو مترفعش: ' + x.message + ' (mp4 أو mov، أقل من 500 ميجا)', true); }
  }
  if (out.length) toast(`اترفع ${out.join(' و')} ✅`);
  return out;
}

// صور صفحة Shopify بس (مبتدخلش في الإعلانات)
async function uploadShop(id, files) {
  const imgs = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
  if (!imgs.length) { toast('المكان ده للصور بس (jpg / png / webp)', true); return []; }
  if (imgs.length > 15) { toast('15 صورة بالكتير في المرة الواحدة', true); return []; }
  const fd = new FormData(); imgs.forEach((f) => fd.append('images', f));
  try {
    const r = await api(`/products/${id}/shop-images`, { body: fd, files: imgs });
    if (r.warn) toast('الصور اتحفظت بس متضافتش للصفحة، وهتتجرب تاني مع النشر: ' + r.warn, true);
    else toast(r.added ? 'اترفعت واتضافت لصفحة Shopify ✅' : 'اترفعت ✅ وهتنزل على الصفحة مع النشر');
    return [`${r.uploaded} صورة لـ Shopify`];
  } catch (x) { toast('صور Shopify مترفعتش: ' + x.message, true); return []; }
}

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

// خانة الفرع على حسب السيستم: فرع Stores Empire أو فرع HOTAN OPERATION (ولو السيستم لسه متختارش مفيش خانة فرع)
function syncSystem(f) {
  for (const [n, k] of [['se_branch', 'empire'], ['hotan_branch', 'hotan']]) {
    const on = f.order_system.value === k, b = f[n];
    b.closest('label').classList.toggle('hidden', !on); b.disabled = !on; b.required = on;
  }
}
$('#productForm').order_system.addEventListener('change', (e) => syncSystem(e.target.form));
// فروع Stores Empire (اختيار فرع المنتج)
async function loadSeBranches() {
  if (!seBranches) seBranches = await api('/empire/branches').catch(() => []);
  const sel = $('#productForm').se_branch;
  for (const x of [sel, $('#defaultsForm').se_branch]) {
    if (!x || x.options.length > 2) continue; // «اختار الفرع» + «الافتراضي» موجودين من الأول
    for (const b of seBranches) x.add(new Option(`${b.name} (${b.id})`, String(b.id)));
  }
}

// ───── product dialog ─────
const dlg = $('#productDialog');
// d = افتراضيات المنتج الجديد (صفحة «افتراضيات المنتج»)
function openProduct(p, d = {}) {
  const f = $('#productForm');
  f.reset();
  $('#productErr').textContent = '';
  $('#productDialogTitle').textContent = p ? 'تعديل المنتج' : 'منتج جديد';
  f.id.value = p?.id || '';
  if (p) for (const el of f.elements) if (el.name && el.name !== 'id' && p[el.name] !== undefined && p[el.name] !== null) el.value = p[el.name];
  if (!p) for (const [k, v] of Object.entries(d)) if (f.elements[k] && k !== 'geo_regions') f.elements[k].value = v;
  if (p && !p.draft && !f.order_system.value) f.order_system.value = 'empire'; // القديم اللي متختارلوش = Stores Empire، والجديد لازم تختار
  syncSystem(f);
  loadSeBranches().then(() => { f.se_branch.value = (p || d).se_branch || ''; });
  loadGovs().then(() => {
    let sel = []; try { sel = p ? JSON.parse(p.geo_regions || '[]') : d.geo_regions || []; } catch {}
    $$('#geoList input').forEach((c) => { c.checked = sel.includes(c.value); });
    f.querySelector(`[name=geo_mode][value=${sel.length ? 'some' : 'all'}]`).checked = true;
    geoSync();
  });
  f.video_mode.value = p ? vMode(p) : d.video_mode || 'generate';
  if (p) { try { f.qty_offers.value = JSON.parse(p.qty_offers || '[]').map((o) => `${o.qty} = ${o.total}`).join('\n'); } catch { f.qty_offers.value = ''; } }
  $('#pasteArea').classList.add('hidden'); $('#pasteArea').value = '';
  $('#newImgs').value = ''; $('#newVids').value = ''; $('#newShop').value = ''; picks.img = []; picks.vid = []; picks.shop = []; renderPicks();
  $$('.filled, .need, .guess', f).forEach((el) => el.classList.remove('filled', 'need', 'guess'));
  CODE.def = p ? null : d; CODE.need = []; CODE.last = []; codeNotes();
  dlg.showModal();
}

// ───── صفحة «افتراضيات المنتج»: نفس خانات نافذة المنتج (منسوخة منها علشان أي اختيار جديد يظهر هنا كمان) ─────
const DEF_GROUPS = [
  ['📣 الإعلان', ['ad_goal', 'media_source', 'image_ad_mode', 'video_mode', 'creatives_per_day', 'budget_per_creative', 'meta_acc']],
  ['💰 السعر والعروض', ['price', 'old_price', 'unit_cost', 'offer', 'qty_offers']],
  ['🧾 الأوردرات', ['order_system', 'hotan_branch', 'se_branch']],
  ['🎯 الاستهداف', ['age_min', 'age_max', 'genders', 'advantage_audience', 'interest_keywords']],
  ['📏 بيانات المنتج', ['sizes', 'colors', 'ask_weight', 'description', 'creative_notes']],
];
function buildDefaults() {
  const form = $('#defaultsForm'), src = $('#productForm');
  if (form.children.length) return form;
  for (const [title, names] of DEF_GROUPS) {
    const fs = document.createElement('fieldset');
    fs.innerHTML = `<legend>${title}</legend>`;
    for (const n of names) {
      const lab = src.elements[n].closest('label').cloneNode(true), el = lab.querySelector('[name]');
      lab.classList.remove('hidden'); el.required = false; el.disabled = false; el.classList.remove('filled');
      const ph = el.tagName === 'SELECT' && el.querySelector('option[disabled]');
      if (ph) { ph.disabled = false; ph.hidden = false; ph.textContent = '— اختار كل مرة —'; }
      fs.append(lab);
    }
    if (names.includes('genders')) fs.insertAdjacentHTML('beforeend', `<details class="def-geo"><summary>📍 المحافظات: <b id="defGeoN"></b></summary><div class="geo-list">${GOVS_LOCAL.map((g) => `<label><input type="checkbox" name="geo" value="${g.id}"> ${esc(g.ar)}</label>`).join('')}</div></details>`);
    form.append(fs);
  }
  form.insertAdjacentHTML('beforeend', '<div class="actions sticky"><button class="btn primary">حفظ</button><button type="button" class="btn ghost" id="defReset">↩️ رجّع الأصلي</button></div>');
  form.addEventListener('change', () => defSync(form));
  $('#defReset').addEventListener('click', async (e) => {
    if (!await uiConfirm('ترجّع كل الافتراضيات زي الأول؟', { ok: 'رجّعها' })) return;
    if (await act(e.target, () => api('/product-defaults', { body: {} }))) loadDefaults();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form)); delete body.geo;
    body.geo_regions = $$('[name=geo]:checked', form).map((x) => x.value);
    if (await act(e.submitter, () => api('/product-defaults', { body }))) loadDefaults();
  });
  return form;
}
function defSync(form) {
  for (const [n, k] of [['se_branch', 'empire'], ['hotan_branch', 'hotan']]) form[n].closest('label').classList.toggle('hidden', form.order_system.value !== k);
  const n = $$('[name=geo]:checked', form).length;
  $('#defGeoN').textContent = n ? `${n} محافظة` : 'مصر كلها';
}
async function loadDefaults() {
  const d = await api('/product-defaults'), form = buildDefaults();
  form.reset();
  const put = () => { for (const [k, v] of Object.entries(d)) if (form.elements[k] && k !== 'geo_regions') form.elements[k].value = v; };
  put();
  $$('[name=geo]', form).forEach((x) => { x.checked = (d.geo_regions || []).includes(x.value); });
  defSync(form);
  loadSeBranches().then(() => { if (d.se_branch) form.se_branch.value = d.se_branch; });
}

// ───── 📋 لصق كود المنتج من Claude: بيملى كل الخانات، وإنت تراجع وتعدّل قبل «حفظ» ─────
// الكود JSON (ممكن يكون جوه ```), والمفاتيح نفس أسماء الخانات. نسخة الشكل الكامل في docs/PASTE_FORMAT.md
function parseProductCode(text) {
  const t = String(text || '').trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  if (!raw) throw new Error('مفيش كود منتج في اللي اتنسخ');
  let j;
  try { j = JSON.parse(raw); } catch { throw new Error('الكود ده مش كامل أو اتنسخ ناقص — انسخه تاني من Claude كله'); }
  return j.product && typeof j.product === 'object' ? j.product : j;
}
function fillProduct(j) {
  const f = $('#productForm');
  const ALIAS = { title: 'name', notes: 'creative_notes', interests: 'interest_keywords', cost: 'unit_cost', compare_at_price: 'old_price', gender: 'genders', video: 'video_enabled', media: 'media_source', image_ads: 'image_ad_mode', video_source: 'video_mode' };
  const list = (v, sep) => (Array.isArray(v) ? v.join(sep) : v);
  let n = 0;
  const blank = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
  // منتج جديد واتلصق كود تاني فوق الأول: خانات الكود القديم ترجع للافتراضي علشان المنتجين ميتلخبطوش
  if (CODE.def) for (const k of CODE.last) {
    if (k === 'geo_regions') { j = { geo_regions: CODE.def.geo_regions || [], ...j }; continue; }
    const el = f.elements[k], base = CODE.def[k];
    el.value = base ?? (el.tagName === 'SELECT' ? ([...el.options].find((o) => o.defaultSelected) || el.options[0]).value : el.defaultValue);
  }
  $$('.filled, .need, .guess', f).forEach((el) => el.classList.remove('filled', 'need', 'guess'));
  CODE.last = [];
  for (let [k, v] of Object.entries(j)) {
    k = ALIAS[k] || k;
    if (k === 'id' || k === 'ask' || k === 'guessed') continue;
    if (blank(v) && !(k === 'geo_regions' && CODE.def)) continue; // الفاضي بيسيب الافتراضي (أو اللي مكتوب) زي ما هو
    if (k === 'geo_regions') {
      const arr = blank(v) ? CODE.def.geo_regions || [] : Array.isArray(v) ? v : [];
      const ids = arr.map((x) => (GOVS_LOCAL.find((g) => g.id === x || g.ar === x) || {}).id).filter(Boolean);
      loadGovs().then(() => {
        $$('#geoList input').forEach((c) => { c.checked = ids.includes(c.value); });
        f.querySelector(`[name=geo_mode][value=${ids.length ? 'some' : 'all'}]`).checked = true;
        geoSync();
      });
      CODE.last.push(k);
      n++; continue;
    }
    // الكود القديم: video_enabled → اختيار «الفيديو» (لو الكود مفيهوش video_mode)
    if (k === 'video_enabled') { if ('video_mode' in j) continue; k = 'video_mode'; v = (v === true || String(v) === '1') ? 'generate' : 'none'; }
    const el = f.elements[k];
    if (!el || el instanceof RadioNodeList || el.type === 'hidden' || el.type === 'file') continue;
    if (k === 'qty_offers') v = Array.isArray(v) ? v.map((o) => (typeof o === 'object' ? `${o.qty} = ${o.total}` : o)).join('\n') : v;
    else if (k === 'sizes' || k === 'colors') v = list(v, ' - ');
    else if (k === 'interest_keywords') v = list(v, ', ');
    else if (k === 'video_enabled' || k === 'ask_weight' || k === 'advantage_audience') v = v === true ? '1' : v === false ? '0' : String(v);
    if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v))) continue;
    el.value = String(v);
    el.classList.add('filled');
    CODE.last.push(k);
    n++;
  }
  // لو فيه لينك Shopify أو الهدف موقع
  syncSystem(f);
  if (!n) throw new Error('الكود مفيهوش ولا خانة أعرفها');
  // ask = محتاج منك · guessed = اختيار الذكاء. الكود القديم من غير ask: السعر والتكلفة لو جم فاضيين
  const arrOf = (v) => (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 30).map((x) => ALIAS[x] || x);
  const ask = new Set(arrOf(j.ask));
  for (const k of ['price', 'unit_cost']) if (k in j && blank(j[k])) ask.add(k);
  const isField = (k) => CODE_FIELDS.some((c) => c[0] === k);
  // اللي اتملى خلاص مش محتاج سؤال. الكلام اللي مش اسم خانة (زي «مدة الضمان») بيتعرض تنبيه بس
  CODE.need = [...ask].filter((k) => !isField(k) || (k !== 'geo_regions' && !f.elements[k].value.trim()));
  CODE.guess = arrOf(j.guessed).filter((k) => isField(k) && CODE.last.includes(k));
  codeNotes();
  return n;
}
async function doPaste(text) {
  const n = fillProduct(parseProductCode(text));
  $('#pasteArea').classList.add('hidden');
  $('#productErr').textContent = '';
  toast(`📋 اتملى ${n} خانة (متعلّمين بالأخضر) — راجع وعدّل اللي محتاجه وبعدين دوس «حفظ»`);
  (CODE.need.length || CODE.guess.length ? $('#codeNotes') : $('#productForm [name=name]')).scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ───── خيارات الكود: كل خانة «اسألني» أو «يختار هو» أو «الافتراضي» ─────
// [الخانة، اسمها، المقترح، حقيقة؟ (مينفعش تتخمن — يا من الملفات يا سؤال)، شكلها في الكود، الشرح]
const CODE_FIELDS = [
  ['name', 'اسم المنتج', 'ai', 0, '', 'اسم واضح فيه نوع المنتج وأهم ميزة.'],
  ['price', 'السعر', 'ask', 0, '', 'سعر البيع للزبون بالجنيه، رقم بس.'],
  ['old_price', 'السعر قبل الخصم', 'ai', 1, '', 'السعر قبل الخصم، لو فيه خصم حقيقي بس.'],
  ['unit_cost', 'تكلفة القطعة', 'ask', 1, '', 'السعر اللي القطعة بتقف علينا بيه، رقم من غير علامات تنصيص.'],
  ['description', 'الوصف', 'ai', 0, '', 'الخامة، الأبعاد أو المقاس، عدد القطع واللي داخل في السعر، المميزات. وللأثاث كمان: نوع الخشب والقماش والسفنج، الأبعاد بالسم (طول × عرض × ارتفاع)، أقصى حمولة، التركيب، الضمان، مدة التصنيع والتوصيل.'],
  ['creative_notes', 'تعليمات الكريتف', 'ai', 0, '', 'أهم خانة. المنتج بيتستخدم أو بيتلبس أو بيتحط فين، لمين، بيحل مشكلة إيه، حجمه الحقيقي جنب الحاجات اللي حواليه، وإيه اللي لازم يبان في الصورة أو مايتغيرش (الشكل، اللون، عدد الأجزاء).'],
  ['offer', 'العرض الحالي', 'ai', 1, '', 'عرض حقيقي موجود دلوقتي بس.'],
  ['qty_offers', 'عروض الكمية', 'ai', 1, [], 'لو فيه سعر للكمية، بالشكل ده: [{"qty": 2, "total": 850}]'],
  ['sizes', 'المقاسات', 'ai', 1, [], 'لو فيه أكتر من مقاس للاختيار بس. المقاس الواحد يتكتب في description.'],
  ['colors', 'الألوان', 'ai', 0, [], 'الألوان المتاحة بنفس ترتيب الصور.'],
  ['ask_weight', 'سؤال الوزن', 'ai', 0, '0', '"1" لو هدوم والمقاس بيتحدد بالوزن، "0" لأي حاجة تانية.'],
  ['age_min', 'السن من', 'ai', 0, 18, 'أصغر سن للجمهور، من 18 لـ 65.'],
  ['age_max', 'السن لحد', 'ai', 0, 45, 'أكبر سن للجمهور، من 18 لـ 65.'],
  ['genders', 'النوع', 'ai', 0, 'all', '"all" الكل، "male" رجالة، "female" ستات.'],
  ['geo_regions', 'المحافظات', 'def', 0, [], '[] لو التوصيل لمصر كلها، أو أسماء المحافظات بالعربي.'],
  ['interest_keywords', 'الاهتمامات', 'ai', 0, [], 'من 4 لـ 8 اهتمامات فيسبوك بالإنجليزي مناسبة للمنتج.'],
  ['advantage_audience', 'نوع الاستهداف', 'def', 0, '0', '"0" استهداف دقيق، "1" فيسبوك يوسّع الجمهور (Advantage+).'],
  ['ad_goal', 'الإعلان يودّي على', 'def', 0, 'website', '"website" موقع Shopify، "messages" رسايل ماسنجر أو واتساب.'],
  ['order_system', 'سيستم الأوردرات', 'ask', 1, '', '"empire" يعني Stores Empire، "hotan" يعني HOTAN OPERATION.'],
  ['hotan_branch', 'فرع HOTAN', 'ai', 0, '', 'لو السيستم hotan بس: "products" منتجات، "furniture" أثاث، "clothes" ملابس.'],
  ['meta_acc', 'الحساب الإعلاني', 'ai', 0, '', '"1" ملابس، "2" منتجات، "3" أثاث.'],
  ['media_source', 'صور الإعلانات', 'def', 0, 'generate', '"generate" Gemini يعمل صور جديدة، "own" صورنا زي ما هي (لو جاهزة للإعلان).'],
  ['image_ad_mode', 'إعلانات الصور', 'def', 0, 'each', '"each" كل صورة إعلان، "carousel" كل الصور في إعلان واحد.'],
  ['video_mode', 'الفيديو', 'def', 0, 'generate', '"generate" فيديو من الصور، "own" فيديوهاتنا، "both" الاتنين، "none" من غير فيديو.'],
  ['creatives_per_day', 'كريتف في اليوم', 'def', 0, 5, 'رقم من 1 لـ 10.'],
  ['budget_per_creative', 'ميزانية الإعلان', 'def', 0, 300, 'ميزانية كل إعلان بالجنيه في اليوم، رقم من 50 لفوق.'],
];
const CODE = { opts: {}, need: [], guess: [], last: [], def: null };
const codeMode = (c) => CODE.opts[c[0]] || c[2];
const codeLabel = (k) => CODE_FIELDS.find((c) => c[0] === k)?.[1];

// التعليمات اللي بتتبعت لـ Codex / Claude — على حسب الاختيارات
function codePrompt() {
  const used = CODE_FIELDS.filter((c) => codeMode(c) !== 'def');
  const shape = Object.fromEntries(used.map((c) => [c[0], c[4]]));
  const line = (c) => `* ${c[0]}: ${c[5]}`;
  const ask = used.filter((c) => codeMode(c) === 'ask'), ai = used.filter((c) => codeMode(c) === 'ai');
  const fact = ai.filter((c) => c[3]), free = ai.filter((c) => !c[3]);
  return `عندي منتجات، وعايزك تجهّز تفاصيل كل منتج عشان أعمل بيها إعلانات فيسبوك وصفحات بيع على Shopify في مصر.
اقرا كل الصور والملفات والتفاصيل اللي معاك عن كل منتج، وطلّع لكل منتج عنوان برقمه واسمه، وتحته بلوك كود JSON لوحده بالشكل ده بالظبط:
\`\`\`json
${JSON.stringify({ ...shape, ask: [], guessed: [] }, null, 2)}
\`\`\`
القيم اللي في الشكل ده مثال للنوع بس، مش اختيار.
${ask.length ? `
🙋 خانات لازم تسألني عنها (لو إجابتها مكتوبة في الملفات خدها، غير كده سيبها فاضية وحط اسمها في "ask"):
${ask.map(line).join('\n')}
` : ''}${free.length ? `
🤖 خانات اختارها إنت على حسب فهمك للمنتج، ومتسألنيش عنها (وحط اسم أي خانة خمّنتها في "guessed"):
${free.map(line).join('\n')}
` : ''}${fact.length ? `
📄 خانات خدها من الملفات والصور بس، ولو مش موجودة سيبها فاضية ومتخمنش:
${fact.map(line).join('\n')}
` : ''}
خانتين ثابتين:
* ask: أسماء الخانات الفاضية اللي محتاجة إجابة مني، وممكن تزوّد معلومة ناقصة بالعربي زي "مدة الضمان". لو مفيش: [].
* guessed: أسماء الخانات اللي اخترتها بفهمك من غير ما تكون مكتوبة. لو مفيش: [].

القواعد:
1. اكتب بالعامية المصرية، من غير مبالغة أو وعود مش حقيقية.
2. ماتخترعش حقايق عن المنتج: الخامة والأبعاد والضمان والتكلفة والخصم. اللي مش عارفه منها سيبه بره الوصف وحطه في "ask".
3. ماتغيرش أسماء الخانات وماتضيفش خانات جديدة. القيم اللي بين علامات تنصيص في الشرح تتكتب زي ما هي بالإنجليزي.
4. تحت كل كود اكتب: «ناقص: …» بالمعلومات الناقصة، و«الصور: …» بأسماء صور المنتج بالترتيب.
5. لو المنتجات كتير، طلّع 5 في كل رد وكمّل لما أقولك.
6. في الآخر اسألني عن كل النواقص مرة واحدة، ولما أرد طلّع الأكواد المتعدلة كاملة.`;
}
function renderCodeOpts() {
  $('#codeOptsList').innerHTML = CODE_FIELDS.map((c) => `<div class="co-row"><b>${c[1]}</b><div class="modes" role="group" aria-label="${c[1]}">${[['ask', '🙋 اسألني'], ['ai', c[3] ? '🤖 من الملفات' : '🤖 يختار هو'], ['def', '⚙️ الافتراضي']].map(([m, t]) => `<button type="button" data-co="${c[0]}:${m}" class="${codeMode(c) === m ? 'on' : ''}" aria-pressed="${codeMode(c) === m}">${t}</button>`).join('')}</div></div>`).join('');
  $('#codePrompt').value = codePrompt();
}
for (const s of ['#codeOptsBtn', '#codeOptsBtn2']) $(s).addEventListener('click', (e) => act(e.currentTarget, async () => {
  try { CODE.opts = JSON.parse((await api('/settings')).code_opts) || {}; } catch (x) { if (!(x instanceof SyntaxError)) throw x; }
  renderCodeOpts(); $('#codeDialog').showModal();
}));
$('#codeDialog').addEventListener('click', (e) => {
  const b = e.target.closest('[data-co]'), all = e.target.closest('[data-coall]');
  if (b) { const [k, m] = b.dataset.co.split(':'); CODE.opts[k] = m; }
  else if (all) CODE.opts = all.dataset.coall === 'rec' ? {} : Object.fromEntries(CODE_FIELDS.map((c) => [c[0], all.dataset.coall]));
  else return;
  const top = $('#codeDialog .dlg-body').scrollTop; renderCodeOpts(); $('#codeDialog .dlg-body').scrollTop = top;
});
$('#codeCopy').addEventListener('click', async (e) => {
  const btn = e.currentTarget, text = codePrompt();
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch { // المتصفح مسمحش: نفتح النص متعلّم عليه
    ok = false; $('.co-prev').open = true; $('#codePrompt').focus(); $('#codePrompt').select();
  }
  await act(btn, () => api('/settings', { body: { code_opts: JSON.stringify(CODE.opts) } }), ok ? 'اتنسخت ✅ — ابعتها لـ Codex مع صور وملفات المنتجات' : 'اتحفظت — انسخ النص المتعلّم عليه بإيدك');
});

// بعد اللصق: «محتاج منك» بالبرتقالي (مطلوبة قبل الحفظ، أو ✕ لو مش محتاجها) و«اختيار الذكاء» للمراجعة
function codeNotes() {
  const f = $('#productForm'), box = $('#codeNotes');
  $$('.need, .guess', f).forEach((el) => el.classList.remove('need', 'guess'));
  const field = (k) => (codeLabel(k) && f.elements[k]?.classList ? f.elements[k] : null);
  CODE.need.forEach((k) => field(k)?.classList.add('need'));
  CODE.guess.forEach((k) => field(k)?.classList.add('guess'));
  const chip = (k, x) => `<span class="cn-chip"><button type="button" data-cngo="${esc(k)}">${esc(codeLabel(k) || k)}</button>${x ? `<button type="button" data-cnx="${esc(k)}" aria-label="مش محتاجها" title="مش محتاجها">✕</button>` : ''}</span>`;
  box.innerHTML = (CODE.need.length ? `<div class="cn-need"><b>🙋 محتاج منك:</b> ${CODE.need.map((k) => chip(k, true)).join('')}</div>` : '')
    + (CODE.guess.length ? `<div><b>🤖 اختيار الذكاء، راجعه:</b> ${CODE.guess.map((k) => chip(k)).join('')}</div>` : '');
  box.classList.toggle('hidden', !box.innerHTML);
}
$('#codeNotes').addEventListener('click', (e) => {
  const x = e.target.closest('[data-cnx]'), go = e.target.closest('[data-cngo]');
  if (x) { CODE.need = CODE.need.filter((k) => k !== x.dataset.cnx); codeNotes(); }
  else if (go) { const el = $('#productForm').elements[go.dataset.cngo]; if (el?.focus) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); } }
});
$('#productForm').addEventListener('change', (e) => {
  const k = e.target.name;
  if (CODE.need.includes(k) && e.target.value.trim()) { CODE.need = CODE.need.filter((x) => x !== k); codeNotes(); }
});
$('#pasteBtn').addEventListener('click', async () => {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch {}
  if (!text) { // المتصفح مسمحش (أو الموبايل) — نفتح خانة تلصق فيها بإيدك
    $('#pasteArea').classList.remove('hidden');
    $('#pasteArea').focus();
    return toast('الصق الكود في الخانة اللي ظهرت');
  }
  try { await doPaste(text); } catch (e) { $('#pasteArea').classList.remove('hidden'); $('#pasteArea').value = text; $('#productErr').textContent = '⚠️ ' + e.message; }
});
$('#pasteArea').addEventListener('input', async (e) => {
  const t = e.target.value.trim();
  if (!t.includes('}')) return;
  try { await doPaste(t); } catch (x) { $('#productErr').textContent = '⚠️ ' + x.message; }
});
$('#productForm').addEventListener('input', (e) => e.target.classList?.remove('filled'));
$('#addProductBtn').addEventListener('click', (e) => act(e.currentTarget, async () => { openProduct(null, await api('/product-defaults')); }));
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
  if (!body.order_system) { $('#productErr').textContent = '⚠️ اختار السيستم اللي أوردراته هتتسجل فيه'; f.order_system.focus(); return; }
  if (body.order_system === 'hotan' && !body.hotan_branch) { $('#productErr').textContent = '⚠️ اختار فرع HOTAN OPERATION'; f.hotan_branch.focus(); return; }
  if (body.order_system !== 'hotan' && !body.se_branch) { $('#productErr').textContent = '⚠️ اختار فرع Stores Empire قبل الحفظ'; f.se_branch.focus(); return; }
  if (geoSome && !geoSel.length) { $('#productErr').textContent = '⚠️ اختار محافظة واحدة على الأقل، أو اختار «مصر كلها»'; return; }
  // خانات الكود قال إنها محتاجاك ولسه فاضية (الفرع اللي مش ظاهر مش محسوب)
  const miss = CODE.need.filter((k) => codeLabel(k) && f.elements[k]?.classList && !f.elements[k].disabled && !f.elements[k].value.trim());
  if (miss.length) { $('#productErr').textContent = `⚠️ لسه محتاج منك: ${miss.map(codeLabel).join('، ')} — املاها، أو دوس ✕ جنبها فوق لو مش محتاجها`; f.elements[miss[0]].focus(); return; }
  body.geo_regions = geoSome ? geoSel : [];
  for (const k of ['creatives_per_day', 'budget_per_creative', 'age_min', 'age_max']) body[k] = Number(body[k]);
  body.unit_cost = body.unit_cost === '' ? null : Number(body.unit_cost);
  // الأخطاء بتظهر جوه النافذة (التوست بيبقى ورا النافذة ومش باين)
  const err = $('#productErr');
  err.textContent = '';
  const btn = e.submitter; if (btn) btn.disabled = true;
  try {
    const r = await api(id ? `/products/${id}` : '/products', { method: id ? 'PUT' : 'POST', body });
    // الصور اللي اخترتها في النافذة بتترفع بعد الحفظ
    const files = [...picks.img, ...picks.vid], shopFiles = [...picks.shop];
    dlg.close();
    const up = files.length ? await uploadMedia(id || r.id, files) || [] : [];
    if (shopFiles.length) {
      const s = await uploadShop(id || r.id, shopFiles);
      if (!s.length) return loadHome();
      up.push(...s);
    }
    toast(r?.message || (up?.length ? `اتحفظ ✅ واترفع ${up.join(' و')}` : 'اتحفظ ✅')); loadHome();
  } catch (x) {
    err.textContent = '⚠️ ' + x.message;
    err.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } finally { if (btn) btn.disabled = false; }
});

$('#masterSwitch').addEventListener('change', (e) => act(null, () => api('/settings', { body: { automation_enabled: e.target.checked ? '1' : '0' } }), e.target.checked ? 'الأتمتة اشتغلت' : 'الأتمتة اتوقفت — مفيش أي حاجة هتتعمل لوحدها'));
$('#syncBtn').addEventListener('click', async (e) => { const r = await act(e.target, () => api('/run/sync', { body: {} })); if (r) { toast(`اتحدثت الأرقام وحالة الإعلانات (${r.rows} سطر)`); loadHome(); loadSyncAt(); } });

// «آخر تحديث» تحت زرار تحديث الأرقام — بيتحدث كل دقيقة (التحديث الأوتوماتيك كمان بيبان)
let syncTimes = {};
function fmtSyncAt(iso) {
  if (!iso) return 'آخر تحديث: لسه';
  const d = new Date(iso), mins = Math.round((Date.now() - d) / 60000);
  const day = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) === new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }) ? 'النهارده' : d.toLocaleDateString(HX_LOCALE, { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString(HX_LOCALE, { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
  const ago = mins < 1 ? 'دلوقتي' : mins < 60 ? `من ${mins} دقيقة` : mins < 1440 ? `من ${Math.floor(mins / 60)} ساعة` : '';
  return `آخر تحديث: ${day === 'النهارده' ? '' : day + ' '}${time}${ago ? ` · ${ago}` : ''}`;
}
function showSyncAt() { for (const el of $$('[data-sync-at]')) el.textContent = fmtSyncAt(syncTimes[el.dataset.syncAt]); }
async function loadSyncAt() { try { syncTimes = await api('/sync-status'); } catch {} showSyncAt(); }
loadSyncAt();
setInterval(showSyncAt, 60000);
setInterval(loadSyncAt, 5 * 60000); // التحديث الأوتوماتيك على السيرفر كمان يبان
setInterval(loadSyncAt, 5 * 60000);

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
        ${cImg(c.files[0], c.files)}
        <span class="tag ${c.status}">${STATUS[c.status] || c.status}</span>
        <span class="kind">${KIND_TXT[c.kind] || KIND_TXT.image} · ${c.ad_goal === 'website' ? '🛒' : '💬'} · C${c.id}</span>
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
    const v = await uiPrompt('الميزانية اليومية الجديدة لـ C' + id, { label: 'الميزانية (جنيه/يوم)', type: 'number', min: 50, inputmode: 'numeric' });
    if (!v || !(Number(v) > 0)) return;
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
// ───── تتبع الأوردرات ─────
const tQuery = () => new URLSearchParams([...new FormData($('#tFilters'))].filter(([, v]) => v).map(([k, v]) => [k, /^(from|to)$/.test(k) ? new Date(v).toISOString() : v])).toString();
const tPill = (name, color) => `<span class="tag" style="background:${color || '#555'}22;color:${color || 'var(--muted)'};border:1px solid ${color || '#555'}66">${esc(name)}</span>`;
let tOutcomes = {};
const smoney = (n) => `${n < 0 ? "−" : ""}${num(Math.abs(Math.round(n || 0)))} ج`;
// شرح كل كارت (بيظهر في بوب أب لما تدوس على ❗)
const FIN_HELP = {
  ad_spend: 'كل اللي اتصرف على إعلانات فيسبوك في الفترة اللي مختارها (من / لحد). لو مفيش تاريخ = كل الصرف.',
  collected: 'الفلوس اللي اتحصّلت فعلًا من الأوردرات اللي خلصت: استلم، استلم جزئي، استلم بقيمة أقل، ورفض ودفع الشحن. شامل الشحن اللي العميل دفعه.',
  product_cost: 'تكلفة القطع اللي اتسلّمت بس، محسوبة من «تكلفة القطعة» في كارت المنتج. المرفوض والمرتجع مش داخل فيها.',
  ship_cost: 'اللي بندفعه لشركة الشحن: على كل أوردر اتسلّم وعلى كل رفض. التهرب واللاغي مفيش عليهم شحن.',
  gross: 'المحصّل − الشحن − تكلفة البضاعة، للأوردرات اللي خلصت بس. ده الربح قبل ما نخصم الإعلانات.',
  net: 'ربح قبل الإعلانات − صرف الإعلانات. ده الكسبان أو الخسران الحقيقي في الفترة دي.',
  pending_value: 'قيمة الأوردرات اللي لسه ماخلصتش (قيد التسليم + المتابعة). فلوس متوقعة ومش داخلة في الربح لسه.',
  orders: 'عدد كل الأوردرات اللي في الفلتر الحالي (التاريخ والحالة والموقف).',
  delivered: 'الأوردرات اللي اتسلّمت: استلم + استلم جزئي + استلم بقيمة أقل. نسبة التسليم = اتسلّم ÷ (اتسلّم + رفض/تهرب).',
  refused: 'الأوردرات اللي خرجت ومتسلّمتش: رفض، رفض ودفع الشحن، وتهرب.',
  cancelled_confirm: 'اتلغت قبل الشحن — حالتها «ملغي» في Stores Empire أو المنطقة Cancelled. مفيش عليها شحن.',
  cancelled_delivery: 'الأوردرات اللي متسجّل لها موقف «لاغي» وقت التوصيل (من اللوحة أو شيت المتابعة).',
  in_delivery: 'اتأكدت في Stores Empire (أو موقفها «خرج للتوصيل») ولسه مستنية نتيجة التسليم.',
  follow: 'محتاجة متابعة: موقفها مغلق، أو لم يتم الرد، أو تدوير ليوم تالي.',
  unconfirmed: 'لسه متأكدتش في Stores Empire ومفيش لها أي موقف.',
};
function financeBox(f) {
  const card = (key, label, val, cls = '', sub = '') => `<div class="fin-card ${cls}"><button type="button" class="fin-help" data-help="${key}" title="الكارت ده بيعمل إيه؟" aria-label="شرح ${esc(label)}">!</button><span>${label}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `
    <div class="fin-row">
      ${card('ad_spend', '📣 صرف الإعلانات', smoney(f.ad_spend), '', f.spend_at ? 'اتحدّث ' + new Date(f.spend_at).toLocaleTimeString(HX_LOCALE, { timeStyle: 'short' }) : '')}
      ${card('collected', '💵 المحصّل', smoney(f.collected))}
      ${card('product_cost', '📦 تكلفة البضاعة', smoney(f.product_cost))}
      ${card('ship_cost', '🚚 الشحن', smoney(f.ship_cost), '', 'اللي اتدفع لشركة الشحن (استلام + رفض)')}
      ${card('gross', '💰 ربح قبل الإعلانات', smoney(f.gross), f.gross >= 0 ? 'pos' : 'neg')}
      ${card('net', f.net >= 0 ? '🟢 صافي الربح' : '🔴 صافي الخسارة', smoney(f.net), f.net >= 0 ? 'pos big' : 'neg big', 'بعد الإعلانات — من الأوردرات اللي خلصت بس')}
      ${card('pending_value', '⏳ لسه في الطريق', smoney(f.pending_value), '', 'قيمة قيد التسليم + المتابعة')}
    </div>
    <div class="fin-row counts">
      ${card('orders', 'أوردرات', num(f.orders))}
      ${card('delivered', '✅ اتسلّم', num(f.delivered), 'pos', f.delivery_rate != null ? `نسبة التسليم ${f.delivery_rate}%` : '')}
      ${card('refused', '⛔ رفض / تهرب', num(f.refused), 'neg')}
      ${card('cancelled_confirm', '📞🚫 اتلغى في التأكيد', num(f.cancelled_confirm), 'neg', f.orders ? `${Math.round((f.cancelled_confirm / f.orders) * 100)}% من الأوردرات · منطقة Cancelled` : '')}
      ${card('cancelled_delivery', '🚫 لاغي وقت التوصيل', num(f.cancelled_delivery))}
      ${card('in_delivery', '🚚 قيد التسليم', num(f.in_delivery), '', 'تم التأكيد ومفيش موقف')}
      ${card('follow', '🔁 متابعة', num(f.follow), '', 'مغلق / لم يرد / تدوير')}
      ${card('unconfirmed', '🕓 لم يتم التأكيد', num(f.unconfirmed))}
    </div>
    ${f.missing_cost ? `<div class="warn-txt">⚠️ ${f.missing_cost} أوردر متسلّم منتجه ملوش «تكلفة القطعة» — الربح متحسب من غير تكلفة. حطها في كارت المنتج.</div>` : ''}`;
}
function outcomeTag(o) {
  if (!o.outcome) return '';
  const d = tOutcomes[o.outcome.outcome] || {};
  const extra = o.outcome.outcome === 'postponed' && o.outcome.postponed_to ? ` (${o.outcome.postponed_to})` : o.outcome.outcome === 'partial' ? ` (${o.outcome.qty} قطعة)` : '';
  return tPill(`${d.icon || ''} ${d.label || o.outcome.outcome}${extra}`, d.color);
}
function outcomeForm(o) {
  const cur = o.outcome || {};
  return `<form class="oc-form hidden" data-ocform="${esc(o.id)}">
    <select name="outcome"><option value="">— من غير موقف —</option>${Object.entries(tOutcomes).map(([k, d]) => `<option value="${k}" ${cur.outcome === k ? 'selected' : ''}>${d.icon} ${d.label}</option>`).join('')}</select>
    <label data-for="partial">القطع المتسلّمة<input name="qty" type="number" min="1" value="${cur.qty ?? ''}"></label>
    <label data-for="partial delivered_less refused_paid delivered">المبلغ اللي اتدفع (شامل الشحن)<input name="collected" type="number" min="0" value="${cur.collected ?? ''}" placeholder="${num(o.amount)}"></label>
    <label data-for="postponed">لحد يوم<input name="postponed_to" type="date" value="${cur.postponed_to ?? ''}"></label>
    <label>ملاحظة<input name="note" value="${esc(cur.note || '')}"></label>
    <button class="btn small primary">حفظ</button>
  </form>`;
}
const ocToggle = (form) => { const v = form.outcome.value; form.querySelectorAll('[data-for]').forEach((l) => l.classList.toggle('hidden', !l.dataset.for.split(' ').includes(v))); };

// أزرار الصفحات (السابق / الأرقام / التالي)
function tPager(r) {
  const from = (r.page - 1) * r.per + 1, to = from + r.orders.length - 1;
  const info = `<span class="muted">${num(from)}–${num(to)} من ${num(r.matched)} أوردر</span>`;
  if (r.pages <= 1) return `<div class="t-pager">${info}</div>`;
  const nums = [...new Set([1, r.page - 2, r.page - 1, r.page, r.page + 1, r.page + 2, r.pages])].filter((n) => n >= 1 && n <= r.pages).sort((a, b) => a - b);
  let btns = '', prev = 0;
  for (const n of nums) { if (n - prev > 1) btns += '<span class="muted">…</span>'; btns += `<button type="button" class="btn small ${n === r.page ? 'primary' : 'ghost'}" data-tpage="${n}">${num(n)}</button>`; prev = n; }
  return `<div class="t-pager"><button type="button" class="btn small ghost" data-tpage="${r.page - 1}" ${r.page <= 1 ? 'disabled' : ''}>→ السابق</button>${btns}<button type="button" class="btn small ghost" data-tpage="${r.page + 1}" ${r.page >= r.pages ? 'disabled' : ''}>التالي ←</button>${info}</div>`;
}
const tGo = (page = 1) => { $('#tFilters').page.value = page; return loadTracking().catch((x) => toast(x.message, true)); };

async function loadTracking() {
  const r = await api('/tracking?' + tQuery());
  tOutcomes = r.outcomes || {};
  $('#tFinance').innerHTML = financeBox(r.finance);
  const osel = $('#tFilters').outcome, ocur = osel.value;
  osel.innerHTML = '<option value="">الكل</option><option value="none">من غير موقف</option>' + Object.entries(tOutcomes).map(([k, d]) => `<option value="${k}" ${k === ocur ? 'selected' : ''}>${d.icon} ${d.label}</option>`).join('');
  if (ocur === 'none') osel.value = 'none';
  $('#tLast').textContent = r.last_check ? 'آخر تحديث: ' + new Date(r.last_check.replace(' ', 'T') + 'Z').toLocaleTimeString(HX_LOCALE, { timeStyle: 'short' }) : '';
  const sel = $('#tFilters').se_status, cur = sel.value;
  sel.innerHTML = `<option value="">— اختار —</option><option value="*" ${cur === '*' ? 'selected' : ''}>📋 كل الأوردرات</option>` + Object.keys(r.counts).map((k) => `<option ${k === cur ? 'selected' : ''}>${esc(k)}</option>`).join('');
  $('#tSummary').innerHTML = `<div data-tstatus="*" style="cursor:pointer" title="اعرض كل الأوردرات"><b>${num(r.total)}</b><span>أوردر · اعرضهم كلهم</span></div>` + Object.entries(r.counts).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `<div data-tstatus="${esc(k)}" style="cursor:pointer;${r.colors[k] ? `border-color:${r.colors[k]}88` : ''}"><b style="${r.colors[k] ? `color:${r.colors[k]}` : ''}">${num(n)}</b><span>${esc(k)} · ${Math.round((n / (r.total || 1)) * 100)}%</span></div>`).join('');
  if (!r.filtered) { $('#tList').innerHTML = '<div class="empty">🔎 اختار <b>📋 كل الأوردرات</b> أو <b>حالة</b> أو <b>موقف</b> (أو دوس على أي رقم فوق)، أو اكتب <b>رقم الفاتورة</b> / رقم الأوردر / التليفون في البحث — علشان الأوردرات تظهر</div>'; return; }
  $('#tFilters').page.value = r.page;
  if (!r.orders.length) { $('#tList').innerHTML = '<div class="empty">مفيش أوردرات بالفلتر ده</div>'; return; }
  $('#tList').innerHTML = `${tPager(r)}<div class="o-table">${r.orders.map((o) => `
    <div class="o-row">
      <div class="o-main">
        <div class="o-top"><b>${esc(o.name)}</b> <span class="muted">${new Date(o.created_at).toLocaleString(HX_LOCALE, { dateStyle: 'medium', timeStyle: 'short' })}</span>
          ${o.se_status ? tPill(o.se_status, o.se_color) : '<span class="tag failed">مش لاقي فاتورة</span>'} ${outcomeTag(o)} ${o.serial ? `<span class="muted" dir="ltr">${esc(o.serial)}</span>` : ''}</div>
        <div class="o-items">${o.items.map((i) => `${esc(i.title)}${i.variant ? ` <span class="muted">(${esc(i.variant)})</span>` : ''} × ${i.qty}`).join('<br>')}</div>
        <div class="o-cust">${esc(o.customer) || '<span class="muted">من غير اسم</span>'}${o.phone ? ` · <a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a>` : ''} · ${esc(o.district || o.province || '')}</div>
        ${o.robot_error ? `<div class="warn-txt">🤖 الروبوت مسجلهوش: ${esc(o.robot_error)}</div>` : ''}
        ${o.confirmed_at ? `<div class="muted">✅ اتأكد ${new Date(o.confirmed_at).toLocaleString(HX_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}${o.confirmed_by ? ' — ' + esc(o.confirmed_by) : ''}</div>` : ''}
      </div>
      <div class="o-side"><b>${num(o.amount)} ج</b>${o.se_total && Math.round(o.se_total) !== Math.round(o.amount) ? `<span class="muted">الفاتورة ${num(o.se_total)} ج</span>` : ''}
        ${o.calc && tOutcomes[o.outcome.outcome]?.final && o.outcome.outcome !== 'cancelled' ? `<span class="${o.calc.profit >= 0 ? 'pos-txt' : 'warn-txt'}">${o.calc.profit >= 0 ? 'ربح' : 'خسارة'} ${smoney(Math.abs(o.calc.profit))}</span>` : ''}
        <button type="button" class="btn small ghost" data-oc="${esc(o.id)}">📝 الموقف</button></div>
      ${outcomeForm(o)}
    </div>`).join('')}</div>${tPager(r)}`;
  $$('#tList [data-ocform]').forEach(ocToggle);
}
$('#tFinance').addEventListener('click', (e) => {
  const b = e.target.closest('[data-help]'); if (!b) return;
  uiAlert(FIN_HELP[b.dataset.help] || '', b.parentElement.querySelector('span').textContent.trim());
});
$('#tFilters').addEventListener('submit', (e) => { e.preventDefault(); tGo(1); });
$('#tFilters').addEventListener('change', (e) => { if (['se_status', 'outcome', 'per'].includes(e.target.name)) tGo(1); });
$('#tFilters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b) return;
  const f = $('#tFilters'), now = new Date(), d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  let from = d0, to = now;
  if (b.dataset.range === 'yesterday') { from = new Date(d0.getTime() - 86400000); to = new Date(d0.getTime() - 60000); }
  else if (b.dataset.range !== 'today') from = new Date(d0.getTime() - (Number(b.dataset.range) - 1) * 86400000);
  f.from.value = iso(from); f.to.value = iso(to);
  tGo(1);
});
$('#tSummary').addEventListener('click', (e) => {
  const c = e.target.closest('[data-tstatus]'); if (!c) return;
  const sel = $('#tFilters').se_status; sel.value = sel.value === c.dataset.tstatus ? '' : c.dataset.tstatus;
  tGo(1);
});
$('#tList').addEventListener('click', (e) => {
  const pg = e.target.closest('[data-tpage]');
  if (pg) { tGo(Number(pg.dataset.tpage)).then(() => $('#tList').scrollIntoView({ behavior: 'smooth', block: 'start' })); return; }
  const b = e.target.closest('[data-oc]'); if (!b) return;
  const f = $$('#tList [data-ocform]').find((x) => x.dataset.ocform === b.dataset.oc);
  f.classList.toggle('hidden');
});
$('#tList').addEventListener('change', (e) => { const f = e.target.closest('[data-ocform]'); if (f && e.target.name === 'outcome') ocToggle(f); });
$('#tList').addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-ocform]'); if (!f) return;
  e.preventDefault();
  const body = Object.fromEntries(new FormData(f)); body.id = f.dataset.ocform;
  const r = await act(f.querySelector('button'), () => api('/tracking/outcome', { body }));
  if (r) { toast(r.reset ? `🔄 رجع «لم يتم التأكيد»${r.se ? ' هنا وفي Stores Empire (' + r.serial + ')' : ''}` : r.cleared ? 'اتشال الموقف' : (r.calc && r.calc.profit ? `اتحفظ — ${r.calc.profit >= 0 ? 'ربح' : 'خسارة'} ${smoney(Math.abs(r.calc.profit))}` : 'اتحفظ ✅')); loadTracking(); }
});
// ───── ♻️ رجوع الملغي والمغلق ─────
let rvTimer = null;
function rvPaint(s) {
  const box = $('#tReviveBox'), total = s.done + s.skip + s.fail + s.pending;
  box.classList.remove('hidden');
  const pct = total ? Math.round(((total - s.pending) / total) * 100) : 0;
  box.innerHTML = `
    ${s.running ? `<b>⏳ بيرجّع الأوردرات</b><progress max="100" value="${pct}"></progress>`
    : `<div class="rv-nums"><span>هيرجع: <b>${num(s.ready)}</b></span><span>ملغي: <b>${num(s.cancelled)}</b></span><span>أوردرات مغلقة: <b>${num(s.closed)}</b></span><span>مقفولة على التعديل: <b>${num(s.locked)}</b></span></div>`}
    ${total ? `<div class="rv-nums"><span>رجع خلاص: <b class="pos-txt">${num(s.done)}</b></span><span>اتساب: <b>${num(s.skip)}</b></span><span>فشل: <b class="${s.fail ? 'warn-txt' : ''}">${num(s.fail)}</b></span><span>فاضل: <b>${num(s.pending)}</b></span></div>` : ''}
    ${s.error ? `<div class="warn-txt">⚠️ ${esc(s.error)}</div>` : ''}
    <div class="rv-btns">${s.running ? `<button type="button" class="btn ghost" data-rv="stop" ${s.stopping ? 'disabled' : ''}>⏹ وقّف الرجوع</button>`
    : `<button type="button" class="btn ghost" data-rv="5" ${s.ready ? '' : 'disabled'}>جرّب على 5</button><button type="button" class="btn primary" data-rv="0" ${s.ready ? '' : 'disabled'}>رجّعهم كلهم</button><button type="button" class="btn ghost" data-rv="hide">إخفاء</button>`}</div>
    ${s.problems.length ? `<details><summary>أوردرات مرجعتش (${num(s.problems.length)})</summary><ul>${s.problems.map((p) => `<li><b dir="ltr">${esc(p.name)}</b> <span class="muted" dir="ltr">${esc(p.serial || '')}</span> <span>${esc(p.note || '')}</span></li>`).join('')}</ul></details>` : ''}`;
}
async function rvLoad() {
  clearTimeout(rvTimer);
  const open = $('#tReviveBox details')?.open;
  const s = await api('/tracking/revive');
  rvPaint(s);
  if (open && $('#tReviveBox details')) $('#tReviveBox details').open = true;
  if (s.running) rvTimer = setTimeout(() => rvLoad().catch(() => {}), 3000);
  else if (rvLoad.was) loadTracking().catch(() => {});
  rvLoad.was = s.running;
}
$('#tRevive').addEventListener('click', (e) => act(e.currentTarget, rvLoad));
$('#tReviveBox').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rv]'); if (!b) return;
  if (b.dataset.rv === 'hide') { $('#tReviveBox').classList.add('hidden'); return; }
  if (b.dataset.rv === 'stop') { await act(b, () => api('/tracking/revive/stop', { body: {} })); return rvLoad(); }
  const limit = Number(b.dataset.rv);
  if (!limit && !await uiConfirm('كل الأوردرات الملغية والمغلقة هترجع «لم يتم التأكيد» في Stores Empire، وكل أوردر هيروح محافظته. السعر مش هيتغير.', { title: 'ترجّعهم كلهم؟', ok: '♻️ رجّعهم' })) return;
  if (await act(b, () => api('/tracking/revive', { body: { limit } }))) rvLoad.was = true;
  rvLoad().catch((x) => toast(x.message, true));
});
$('#tSheet').addEventListener('click', () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.pdf,image/*';
  inp.onchange = async () => {
    if (!inp.files[0]) return;
    const fd = new FormData(); fd.append('file', inp.files[0]);
    $('#tSheet').disabled = true;
    try {
      const r = await fetch('/api/tracking/sheet', { method: 'POST', body: fd }); const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const box = $('#tSheetRes'); box.textContent = j.message; box.classList.remove('hidden');
      loadTracking();
    } catch (e) { toast(e.message, true); } finally { $('#tSheet').disabled = false; }
  };
  inp.click();
});
$('#tSync').addEventListener('click', async (e) => { const r = await act(e.target, () => api('/tracking/sync', { body: {} })); if (r) { toast(`اتربط ${r.linked ?? 0} · اتحدّث ${r.refreshed ?? 0}`); loadTracking(); } });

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
        <div class="o-top"><b>${esc(o.name)}</b> <span class="muted">${new Date(o.created_at).toLocaleString(HX_LOCALE, { dateStyle: 'medium', timeStyle: 'short' })}</span>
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
  oProductsLoaded = false; loadOrders().catch(() => {}); loadSyncAt();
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
$$('[data-run]').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.run === 'generate' && !await uiConfirm('هيتعمل كريتفات النهارده لكل المنتجات النشطة ويتنشروا. تكمل؟')) return;
  act(b, () => api('/run/' + b.dataset.run, { body: {} }));
}));

// ───── الإعلانات الحالية ─────
const LA = { show: 'live', view: 'product', q: '', data: null, sel: new Set() };
const GOAL = { website: { t: 'حملة الموقع', i: '🛒' }, messages: { t: 'حملة الرسايل', i: '💬' } };
const amLink = (acc, type, id) => acc && id ? `https://adsmanager.facebook.com/adsmanager/manage/${type}?act=${encodeURIComponent(acc)}&selected_${type === 'campaigns' ? 'campaign' : 'adset'}_ids=${encodeURIComponent(id)}` : '';
const hoursTxt = (h) => h == null ? '' : h < 48 ? `${num(h)} ساعة` : `${num(Math.round(h / 24))} يوم`;

async function loadLiveAds() {
  [LA.data] = await Promise.all([api('/live-ads?range=' + RANGE + (LA.show === 'all' ? '&all=1' : '') + branchQ()), loadBranchBar()]);
  // شيل من التحديد أي حاجة مبقتش شغالة
  const liveIds = new Set(LA.data.products.flatMap((p) => p.campaigns.flatMap((c) => c.adsets.filter((a) => a.status === 'live').map((a) => a.id))));
  for (const id of [...LA.sel]) if (!liveIds.has(id)) LA.sel.delete(id);
  renderLiveAds();
}

function laMatch(p, a) {
  const q = LA.q.trim().toLowerCase().replace(/^c/, '');
  if (!q) return true;
  return p.name.toLowerCase().includes(LA.q.trim().toLowerCase()) || String(a.id) === q || (a.angle || '').toLowerCase().includes(LA.q.trim().toLowerCase());
}

function laRow(p, c, a, flat) {
  const live = a.status === 'live';
  const web = c.goal === 'website';
  const res = (o) => { const n = web ? o.orders : o.msgs; return `<span class="m-chip m-res${!Number(n) && Number(o.spend) > 0 ? ' m-zero' : ''}"><b>${num(n || 0)}</b> <span>${web ? 'أوردر' : 'رسالة'}</span></span>`; };
  const cost = (o) => { const n = web ? o.orders : o.msgs; return n && o.spend ? ` <span class="m-chip m-cost"><b>${money(o.spend / n)}</b><span>/${web ? 'أوردر' : 'رسالة'}</span></span>` : ''; };
  const am = amLink(a.account || LA.data.account, 'adsets', a.adset_id);
  return `
    <div class="la-row ${live ? '' : 'off'}" data-id="${a.id}">
      <label class="la-check" title="${live ? 'اختار عشان توقفه مع غيره' : ''}">${live ? `<input type="checkbox" data-la-sel="${a.id}" ${LA.sel.has(a.id) ? 'checked' : ''}>` : ''}</label>
      <div class="ad-img la-img">${cImg(a.file)}${kBadge(a.kind)}</div>
      <div class="la-name">
        <div><b>C${a.id}</b>${flat ? ` · ${esc(p.name)} ${GOAL[c.goal].i}` : ''} <span class="tag ${a.status}">${STATUS[a.status] || a.status}</span> ${fbPill(a)}</div>
        <div class="muted la-angle">${esc(a.angle || a.headline || '')}</div>
        ${a.meta_review && ['DISAPPROVED', 'WITH_ISSUES'].includes(a.meta_status) ? `<div class="la-err">📝 ${esc(a.meta_review)}</div>` : ''}
      </div>
      <div class="la-num"><small>الميزانية</small><b>${money(a.budget)}</b><small>/يوم</small></div>
      <div class="la-num m-per"><small class="m-lbl">${esc(LA.data.range.label)}</small><b class="m-spend-t">${money(a.per.spend)}</b><small class="la-res">${res(a.per)}${cost(a.per)}</small></div>
      <div class="la-num m-tot"><small class="m-lbl"><span>من أول ما اشتغل</span>${a.hours != null ? ` <span>(${hoursTxt(a.hours)})</span>` : ''}</small><b class="m-spend-t">${money(a.life.spend)}</b><small class="la-res">${res(a.life)}${cost(a.life)}</small></div>
      <div class="la-num">${web && a.life.profit != null ? `<small>الربح لو اتسلّم ${LA.data.rate}%</small><b>${pl(a.life.profit)}</b>` : web ? '<small>الربح</small><b class="muted">—</b><small>مفيش تكلفة قطعة</small>' : ''}</div>
      <div class="la-act">
        ${live ? `<button class="btn small ghost" data-la-one="pause" data-id="${a.id}">⏸ وقّف</button>` : a.status === 'paused' ? `<button class="btn small ghost" data-la-one="activate" data-id="${a.id}">▶️ شغّل</button>` : ''}
        ${am ? `<a class="btn small ghost" href="${am}" target="_blank" rel="noopener" title="افتحها في Ads Manager">↗</a>` : ''}
      </div>
      ${qStrip(a.life.fb_spend, a.life.clicks, a.life.imp)}
    </div>`;
}

function renderLiveAds() {
  const d = LA.data; if (!d) return;
  const t = d.totals;
  $('#laStats').innerHTML = `<div class="stats">
    <div class="stat"><div class="k">المجموعات الشغالة</div><div class="v">${num(t.live)}</div><div class="s">في ${num(t.campaigns)} حملة · ${num(t.products)} منتج${t.paused ? ` · ${num(t.paused)} موقوفة` : ''}</div></div>
    <div class="stat"><div class="k">ميزانية الشغال في اليوم</div><div class="v">${money(t.budget)}</div><div class="s">مجموع ميزانيات المجموعات الشغالة</div></div>
    <div class="stat period"><div class="k">💸 الصرف — ${esc(d.range.label)}</div><div class="v">${money(t.spend)}</div><div class="s">${num(t.orders)} أوردر${t.orders ? ` · ${money(t.spend / t.orders)}/أوردر` : ''} · ${num(t.msgs)} رسالة${t.value ? ` · إيراد ${money(t.value)}` : ''}</div></div>
  </div>`;
  const prods = d.products.map((p) => ({ ...p, campaigns: p.campaigns.map((c) => ({ ...c, adsets: c.adsets.filter((a) => laMatch(p, a)) })).filter((c) => c.adsets.length) })).filter((p) => p.campaigns.length);
  const box = $('#liveAds');
  if (!prods.length) {
    box.innerHTML = `<div class="empty">${LA.q ? 'مفيش نتايج للبحث ده' : LA.show === 'live' ? 'مفيش إعلانات شغالة دلوقتي' : 'مفيش إعلانات'}</div>`;
  } else if (LA.view === 'flat') {
    const rows = prods.flatMap((p) => p.campaigns.flatMap((c) => c.adsets.map((a) => ({ p, c, a })))).sort((x, y) => (y.a.status === 'live') - (x.a.status === 'live') || y.a.per.spend - x.a.per.spend);
    box.innerHTML = `<div class="la-camp"><div class="la-list">${rows.map(({ p, c, a }) => laRow(p, c, a, true)).join('')}</div></div>`;
  } else {
    box.innerHTML = prods.map((p) => {
      const pLive = p.campaigns.reduce((n, c) => n + c.live, 0);
      return `
      <section class="la-prod">
        <div class="la-phead">
          <div class="la-pimg">${p.image ? `<img src="/media/products/${esc(p.image)}" loading="lazy">` : '📦'}</div>
          <div class="la-ptitle"><h3>${esc(p.name)}</h3><div class="muted">${num(pLive)} مجموعة شغالة · ${money(p.campaigns.reduce((n, c) => n + c.budget, 0))}/يوم · صرف ${esc(d.range.label)} ${money(p.campaigns.reduce((n, c) => n + c.per.spend, 0))}</div></div>
          ${pLive ? `<button class="btn small danger" data-la-pause-prod="${p.id}">⏸ وقّف كل إعلانات المنتج</button>` : ''}
        </div>
        ${p.campaigns.map((c) => {
          const am = amLink(c.account || d.account, 'campaigns', c.campaign_id);
          const web = c.goal === 'website';
          return `
          <div class="la-camp">
            <div class="la-chead">
              <div>
                <b>${GOAL[c.goal].i} ${GOAL[c.goal].t}</b>${web && c.kind ? ` <span class="muted">(${c.kind === 'sales' ? 'مبيعات' : 'زيارات'})</span>` : ''}
                <div class="muted la-csub">${num(c.live)} شغالة${c.paused ? ` · ${num(c.paused)} موقوفة` : ''}${c.publishing ? ` · ${num(c.publishing)} بتتنشر` : ''} · ميزانية ${money(c.budget)}/يوم ·
                  ${esc(d.range.label)} ${money(c.per.spend)} ← ${web ? `${num(c.per.orders)} أوردر` : `${num(c.per.msgs)} رسالة`}
                  ${web && c.life.hasCost ? ` · الربح من الأول لو اتسلّم ${d.rate}%: ${pl(c.life.profit)}` : ''}</div>
              </div>
              <div class="la-cact">
                ${am ? `<a class="btn small ghost" href="${am}" target="_blank" rel="noopener">Ads Manager ↗</a>` : ''}
                ${c.live ? `<button class="btn small danger" data-la-pause-camp="${p.id}" data-goal="${c.goal}">⏸ وقّف الحملة دي كلها (${num(c.live)})</button>` : ''}
              </div>
            </div>
            <div class="la-list">${c.adsets.map((a) => laRow(p, c, a, false)).join('')}</div>
          </div>`;
        }).join('')}
      </section>`;
    }).join('');
  }
  $('#laSel').classList.toggle('hidden', !LA.sel.size);
  $('#laSelN').textContent = `${num(LA.sel.size)} مجموعة مختارة`;
}

function laFind(pid) { return LA.data.products.find((p) => p.id === Number(pid)); }
$('#laShow').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; LA.show = b.dataset.v; $$('#laShow button').forEach((x) => x.classList.toggle('on', x === b)); loadLiveAds().catch((er) => toast(er.message, true)); });
$('#laView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; LA.view = b.dataset.v; $$('#laView button').forEach((x) => x.classList.toggle('on', x === b)); renderLiveAds(); });
$('#laSearch').addEventListener('input', (e) => { LA.q = e.target.value; renderLiveAds(); });
$('#laSync').addEventListener('click', async (e) => { if (await act(e.target, () => api('/live-ads/sync', { body: {} }))) { loadLiveAds(); loadSyncAt(); } });
$('#laSelClear').addEventListener('click', () => { LA.sel.clear(); renderLiveAds(); });
$('#laSelPause').addEventListener('click', async (e) => {
  const ids = [...LA.sel];
  if (!ids.length || !await uiConfirm(`توقف ${ids.length} مجموعة إعلانية على فيسبوك؟\n\nC${ids.join('، C')}`)) return;
  const r = await act(e.target, () => api('/live-ads/pause', { body: { ids } }));
  if (r) { LA.sel.clear(); loadLiveAds(); }
});
$('#liveAds').addEventListener('change', (e) => {
  const x = e.target.closest('[data-la-sel]'); if (!x) return;
  const id = Number(x.dataset.laSel);
  if (x.checked) LA.sel.add(id); else LA.sel.delete(id);
  $('#laSel').classList.toggle('hidden', !LA.sel.size);
  $('#laSelN').textContent = `${num(LA.sel.size)} مجموعة مختارة`;
});
$('#liveAds').addEventListener('click', async (e) => {
  const one = e.target.closest('[data-la-one]');
  if (one) {
    const id = one.dataset.id, a = one.dataset.laOne;
    if (a === 'pause' && !await uiConfirm(`توقف المجموعة الإعلانية C${id} على فيسبوك؟`)) return;
    if (a === 'activate' && !await uiConfirm(`تشغّل C${id} تاني؟ هتبدأ تصرف من ميزانيتها على طول.`)) return;
    if (await act(one, () => api(`/creatives/${id}/${a}`, { body: {} }), a === 'pause' ? `C${id} اتوقف ⏸` : `C${id} اشتغل ▶️`)) loadLiveAds();
    return;
  }
  const camp = e.target.closest('[data-la-pause-camp]');
  if (camp) {
    const p = laFind(camp.dataset.laPauseCamp); const c = p.campaigns.find((x) => x.goal === camp.dataset.goal);
    if (!await uiConfirm(`توقف ${GOAL[c.goal].t} لـ «${p.name}» كلها؟\n\nهيتوقف ${c.live} مجموعة إعلانية على فيسبوك (ميزانيتهم ${money(c.budget)}/يوم).\nتقدر تشغّل أي واحدة تاني من هنا بعدين.`)) return;
    if (await act(camp, () => api('/live-ads/pause', { body: { product_id: p.id, goal: c.goal } }))) loadLiveAds();
    return;
  }
  const prod = e.target.closest('[data-la-pause-prod]');
  if (prod) {
    const p = laFind(prod.dataset.laPauseProd); const n = p.campaigns.reduce((s, c) => s + c.live, 0);
    if (!await uiConfirm(`توقف كل إعلانات «${p.name}»؟\n\nهيتوقف ${n} مجموعة إعلانية في كل الحملات بتاعته.`)) return;
    if (await act(prod, () => api('/live-ads/pause', { body: { product_id: p.id } }))) loadLiveAds();
  }
});

// ───── تقرير الساعة ─────
const VERDICT = {
  winning: { t: '✅ ناجحة', c: 'win' }, losing: { t: '🔻 خسرانة', c: 'lose' }, early: { t: '⏳ لسه بدري', c: 'early' },
  nocost: { t: '💰 من غير تكلفة قطعة', c: 'early' }, msgs: { t: '💬 بتجيب رسايل', c: 'msg' },
};
const KIND = { hourly: 'كل ساعة', day_end: '🌙 آخر اليوم', manual: 'يدوي' };
const money = (n) => `${num(Math.round(n || 0))} ج`;
const pl = (n) => `<b class="${n > 0 ? 'pos' : n < 0 ? 'neg' : ''}">${n < 0 ? '−' : n > 0 ? '+' : ''}${num(Math.abs(Math.round(n)))} ج</b>`;
const timeOf = (iso) => new Date(iso.replace(' ', 'T') + 'Z').toLocaleTimeString(HX_LOCALE, { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(HX_LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });

async function loadHourly(q = {}) {
  const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString();
  const r = await api('/hourly' + (params ? '?' + params : ''));
  const dates = r.dates.some((d) => d.date === r.date) ? r.dates : [{ date: r.date, n: 0 }, ...r.dates];
  $('#hDate').innerHTML = dates.map((d) => `<option value="${d.date}" ${d.date === r.date ? 'selected' : ''}>${d.date === r.today ? 'النهارده' : esc(dayName(d.date))}</option>`).join('');
  $('#hTime').innerHTML = r.list.map((s) => `<option value="${s.id}" ${s.id === r.snapshot?.id ? 'selected' : ''}>${timeOf(s.created_at)} · ${KIND[s.kind] || s.kind}</option>`).join('') || '<option value="">—</option>';
  $('#hSub').innerHTML = `${r.every ? `بيتحدّث أوتوماتيك كل ${r.every === 1 ? 'ساعة' : r.every + ' ساعات'} من ٨ الصبح` : 'التحديث الأوتوماتيك مقفول من الإعدادات'} · تليجرام: ${r.telegram ? '🔔 بيتبعت' : '🔕 مش بيتبعت'} <a href="#settings" data-goto="settings">غيّر</a>`;
  $('#hRun').classList.toggle('hidden', r.date !== r.today);
  const box = $('#hourly');
  if (!r.snapshot) { box.innerHTML = '<div class="empty">لسه مفيش تقرير متحفظ لليوم ده — دوس «حدّث دلوقتي» يسحب الأرقام ويعمل واحد</div>'; return; }
  box.innerHTML = renderHourly(r.snapshot);
}

function renderHourly(snap) {
  const d = snap.data;
  const t = d.totals;
  const ri = Math.max(0, d.rates.indexOf(d.rate));
  const hasWeb = d.creatives.some((c) => c.goal === 'website');
  const stats = [
    ['إجمالي الصرف', money(t.spend), `${t.live} كريتف شغال · ميزانيتهم ${money(t.budget)}/يوم`],
    hasWeb && ['أوردرات من الإعلانات', num(t.orders), t.cpo ? `تكلفة الأوردر ${money(t.cpo)}${t.roas && d.endOfDay ? ` · ROAS ${t.roas}` : ''}` : 'لسه مفيش أوردرات'],
    hasWeb && [`الربح المتوقع لو اتسلّم ${d.rate}%`, pl(t.profit[ri]), 'بعد الإعلانات وتكلفة القطع', t.profit[ri] < 0 ? 'bad' : 'good'],
    t.msgs ? ['الرسايل', num(t.msgs), t.cpmsg ? `تكلفة الرسالة ${money(t.cpmsg)}` : ''] : null,
    ['كل أوردرات المتجر', num(t.storeOrders), t.storeOrders ? money(t.storeRevenue) : '—'],
    d.balance && d.balance.remaining != null ? [`رصيد الحساب الإعلاني${d.balance.others?.length ? ' 👕 الملابس' : ''}`, money(d.balance.remaining), esc(d.balance.line.replace(/^💳\s*/, '').replace(/^الرصيد المتبقي في الحساب الإعلاني: [^(]*/, ''))] : null,
    ...(d.balance?.others || []).filter((x) => x.remaining != null).map((x) => [`رصيد الحساب الإعلاني ${x.name}`, money(x.remaining), esc(x.line.replace(/^💳\s*/, '').replace(/^الرصيد المتبقي في الحساب الإعلاني: [^(]*/, ''))]),
  ].filter(Boolean);
  const groups = { winning: [], losing: [], early: [], nocost: [], msgs: [] };
  for (const c of d.creatives) (groups[c.verdict] || groups.early).push(c);
  groups.winning.sort((a, b) => b.at[ri] - a.at[ri]);
  groups.losing.sort((a, b) => (a.at?.[ri] ?? -a.spend) - (b.at?.[ri] ?? -b.spend));
  const scen = (at) => d.rates.map((r, i) => `<span class="${i === ri ? 'cur' : ''}">${r}%: ${pl(at[i])}</span>`).join('');
  const card = (c) => `
    <div class="h-card ${VERDICT[c.verdict]?.c || ''}">
      <div class="ad-img">${cImg(c.file)}${kBadge(c.kind)}</div>
      <div class="h-main">
        <div class="h-title"><b>C${c.id}</b> · ${esc(c.product)} ${c.goal === 'website' ? '🛒' : '💬'} <span class="tag ${c.status}">${STATUS[c.status] || c.status}</span></div>
        ${c.angle ? `<div class="muted h-angle">${esc(c.angle)}</div>` : ''}
        <div class="h-nums">
          <span>💸 <b>${money(c.spend)}</b>${c.budget ? ` <small>من ${money(c.budget)}</small>` : ''}</span>
          ${c.goal === 'website'
            ? `<span>🛒 <b>${num(c.orders)}</b> أوردر${c.pieces ? ` · ${num(c.pieces)} قطعة` : ''}</span>${c.cpo ? `<span>📦 <b>${money(c.cpo)}</b>/أوردر</span>` : ''}`
            : `<span>💬 <b>${num(c.msgs)}</b> رسالة</span>${c.cpm ? `<span><b>${money(c.cpm)}</b>/رسالة</span>` : ''}`}
        </div>
        ${c.goal === 'website' && c.hasCost && (c.orders || c.spend) ? `<div class="h-scen">${scen(c.at)}</div>` : ''}
      </div>
    </div>`;
  const sec = (key, title, note) => groups[key].length ? `
    <section class="h-sec ${VERDICT[key].c}">
      <h3>${title} <span class="count">${groups[key].length}</span></h3>
      ${note ? `<p class="muted">${note}</p>` : ''}
      <div class="h-grid">${groups[key].map(card).join('')}</div>
    </section>` : '';
  const camps = d.campaigns.length ? `
    <section class="h-sec">
      <h3>الحملات (المنتج × الهدف)</h3>
      <div class="h-table-wrap"><table class="h-table">
        <thead><tr><th>المنتج</th><th>الصرف</th><th>النتيجة</th><th>التكلفة</th>${d.endOfDay ? '<th>الإيراد · ROAS</th>' : ''}<th>شغال</th><th>الميزانية</th></tr></thead>
        <tbody>${d.campaigns.map((c) => `<tr>
          <td>${esc(c.product)} ${c.goal === 'website' ? '🛒' : '💬'}</td><td>${money(c.spend)}</td>
          <td>${c.goal === 'website' ? `${num(c.orders)} أوردر` : `${num(c.msgs)} رسالة`}</td>
          <td>${c.goal === 'website' ? (c.cpo ? money(c.cpo) + '/أوردر' : '—') : (c.cpmsg ? money(c.cpmsg) + '/رسالة' : '—')}</td>
          ${d.endOfDay ? `<td>${c.revenue ? `${money(c.revenue)} · ${c.roas}` : '—'}</td>` : ''}
          <td>${num(c.live)}</td><td>${money(c.budget)}/يوم</td></tr>`).join('')}</tbody>
      </table></div>
    </section>` : '';
  const L = d.lifetime;
  const chips = (arr, cls) => arr.map((x) => `<span class="chip ${cls}" title="صرف ${money(x.spend)} · ${x.orders} أوردر">C${x.id} · ${esc(x.product)} · ${pl(x.profit)}</span>`).join('');
  const life = L && (L.winners.length || L.losers.length || L.learning.length) ? `
    <section class="h-sec">
      <h3>حكم السيستم من أول ما كل إعلان اشتغل <small class="muted">(نفس قاعدة وقف الخسرانين — تسليم ${d.rate}%)</small></h3>
      ${L.winners.length ? `<div class="chips"><b>🟢 كسبانين:</b> ${chips(L.winners, 'win')}</div>` : ''}
      ${L.losers.length ? `<div class="chips"><b>🔴 هيتوقفوا في المراجعة الجاية:</b> ${chips(L.losers, 'lose')}</div>` : ''}
      ${L.learning.length ? `<div class="chips"><b>⏳ لسه بيتعلموا:</b> ${L.learning.map((x) => `<span class="chip">C${x.id} · ${esc(x.product)}</span>`).join('')}</div>` : ''}
      ${L.noCost.length ? `<p class="muted">💰 مش محكوم عليهم لأن مفيش تكلفة قطعة: ${L.noCost.map(esc).join('، ')}</p>` : ''}
    </section>` : '';
  const empty = !d.creatives.length ? '<div class="empty">مفيش إعلانات شغالة أو صرف في اليوم ده</div>' : '';
  return `
    <div class="h-when">${KIND[snap.kind] || ''} · ${esc(dayName(d.date))} الساعة ${timeOf(snap.created_at)}${snap.sent ? ' · اتبعت على تليجرام' : ''}</div>
    <div class="stats">${stats.map(([k, v, s, cls]) => `<div class="stat ${cls || ''}"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s || ''}</div></div>`).join('')}</div>
    ${hasWeb && t.profit.some(Boolean) ? `<div class="h-scen big">الربح المتوقع حسب نسبة التسليم: ${scen(t.profit)}</div>` : ''}
    ${empty}
    ${sec('winning', '✅ الناجحة النهارده', `الربح المتوقع موجب لو اتسلّم ${d.rate}%`)}
    ${sec('losing', '🔻 مش ناجحة', 'خسرانة عند نسبة التسليم دي، أو صرفت ميزانية يوم ومجابتش نتيجة')}
    ${sec('early', '⏳ لسه بدري', 'مصرفتش ميزانية يوم ومجابتش أوردرات لسه')}
    ${sec('nocost', '💰 جابت أوردرات بس مفيش تكلفة قطعة', 'حط تكلفة القطعة من «تعديل» في المنتج عشان يتحسب ربحها')}
    ${sec('msgs', '💬 حملات الرسايل', '')}
    ${camps}
    ${life}`;
}
$('#hDate').addEventListener('change', (e) => loadHourly({ date: e.target.value }).catch((er) => toast(er.message, true)));
$('#hTime').addEventListener('change', (e) => loadHourly({ date: $('#hDate').value, id: e.target.value }).catch((er) => toast(er.message, true)));
$('#hRun').addEventListener('click', async (e) => {
  const r = await act(e.target, () => api('/hourly/run', { body: {} }));
  if (r) loadHourly({ id: r.id });
});
$('#hSub').addEventListener('click', (e) => { const a = e.target.closest('[data-goto]'); if (a) { e.preventDefault(); openTab(a.dataset.goto); } });

// ───── settings ─────
let notifyCats = null;
async function loadSettings() {
  const [s, cats] = await Promise.all([api('/settings'), notifyCats ? notifyCats : api('/notify')]);
  if (!notifyCats) {
    notifyCats = cats;
    const groups = [...new Set(cats.map((c) => c.group))];
    $('#notifyList').innerHTML = groups.map((g) => `
      <div class="notify-group"><div class="notify-gtitle">${esc(g)}</div>
      ${cats.filter((c) => c.group === g).map((c) => `
        <label class="notify-item">
          <span class="switch"><input type="checkbox" name="${esc(c.name)}"><span class="slider"></span></span>
          <span class="notify-text"><b>${esc(c.label)}</b>${c.hint ? `<small>${esc(c.hint)}</small>` : ''}<small class="notify-ch"></small></span>
          <button type="button" class="notify-info" data-notify-info="${esc(c.key)}" title="شوف شكل الرسالة والشرح">!</button>
        </label>`).join('')}</div>`).join('');
  }
  if (!tgChannelsBuilt) await buildTgChannels();
  const f = $('#settingsForm');
  for (const el of f.elements) {
    if (!el.name || s[el.name] === undefined) continue;
    if (el.type === 'checkbox') el.checked = s[el.name] !== '0';
    else el.value = s[el.name];
  }
  // كل إشعار متضاف في أنهي قنوات (من الإعدادات، أو الافتراضي)
  for (const c of notifyCats) {
    const v = String(s[c.route] || '').trim();
    const list = v === 'none' ? [] : v.split(',').map((x) => x.trim()).filter((k) => tgChannelList.some((ch) => ch.key === k));
    // فاضي = الافتراضي اللي السيرفر حسبه (ممكن يكون ماشي ورا نوع تاني زي «الاستهداف» ورا «النشر»)
    tgRoutes[c.key] = new Set(v === 'none' ? [] : list.length ? list : (c.channels?.length ? c.channels : [c.defChannel || 'main']));
  }
  renderTg();
}

// ───── قنوات تليجرام: الإشعارات كأيقونات فوق، وتتشد جوه القنوات ─────
// الإشعار ممكن يبقى في كذا قناة. بيتحفظ في notify_ch_<نوع> = «orders,alerts» أو none (مش متضاف ← مبيتبعتش)
let tgChannelsBuilt = false, tgChannelList = [], tgRoutes = {}, tgPick = null;
const EN_UI = () => window.HX_LANG === 'en';
const catName = (c) => (EN_UI() ? c.short_en : c.short) || c.label;
const chName = (c) => (EN_UI() ? c.label_en : c.label) || c.label;
async function buildTgChannels() {
  const chans = await api('/notify/channels');
  tgChannelList = [{ key: 'main', label: '🏠 التشانل الرئيسي', label_en: '🏠 Main channel', name: null }, ...chans];
  $('#tgChannels').innerHTML = tgChannelList.map((c) => `
    <div class="tg-ch" data-ch="${esc(c.key)}">
      <div class="tg-ch-head">
        <b class="notranslate">${esc(chName(c))}</b>
        <button type="button" class="btn small ghost" data-ch-test="${esc(c.key)}">🧪 جرّب</button>
      </div>
      ${c.name ? `<input name="${esc(c.name)}" dir="ltr" placeholder="-100...">` : '<small class="tg-ch-note">الرقم بتاعه في خانة «Chat ID» اللي فوق</small>'}
      <div class="tg-ch-list"></div>
      <small class="tg-ch-empty">شد إشعار من فوق وحطه هنا</small>
      <small class="tg-ch-warn">⚠️ رقم القناة فاضي — الإشعارات دي بتروح للتشانل الرئيسي لحد ما تحط الرقم</small>
    </div>`).join('');
  $('#tgRouteInputs').innerHTML = notifyCats.map((c) => `<input type="hidden" name="${esc(c.route)}">`).join('');
  tgChannelsBuilt = true;
}
function chip(c, from) {
  const n = tgRoutes[c.key]?.size || 0;
  const picked = tgPick && tgPick.cat === c.key && tgPick.from === from ? ' picked' : '';
  if (from) return `<div class="tg-chip sm${picked}" draggable="true" data-cat="${esc(c.key)}" data-from="${esc(from)}" title="${esc(EN_UI() ? c.label_en : c.label)}">
      <span class="tg-chip-ic">${esc(c.icon || '🔔')}</span><span class="tg-chip-nm notranslate">${esc(catName(c))}</span>
      <button type="button" class="tg-chip-rm" data-rm="${esc(c.key)}" title="شيله من القناة دي">✕</button></div>`;
  return `<div class="tg-chip${picked}${n ? '' : ' off'}" draggable="true" data-cat="${esc(c.key)}" data-from="" title="${esc(EN_UI() ? c.label_en : c.label)}">
      <span class="tg-chip-ic">${esc(c.icon || '🔔')}</span>
      <span class="tg-chip-nm notranslate">${esc(catName(c))}</span>
      <span class="tg-chip-foot">
        <button type="button" class="notify-info" data-notify-info="${esc(c.key)}" title="الإشعار ده بيعمل إيه وشكله">!</button>
        <button type="button" class="tg-chip-count notranslate${n ? '' : ' none'}" data-count="${esc(c.key)}">${EN_UI() ? (n ? `In ${n} channel${n === 1 ? '' : 's'}` : 'Not added') : n ? `في ${n} ${n === 1 ? 'قناة' : 'قنوات'}` : 'مش متضاف'}</button>
      </span></div>`;
}
function renderTg() {
  $('#tgPalette').innerHTML = notifyCats.map((c) => chip(c, '')).join('');
  for (const ch of tgChannelList) {
    const box = $(`#tgChannels .tg-ch[data-ch="${ch.key}"]`);
    const cats = notifyCats.filter((c) => tgRoutes[c.key]?.has(ch.key));
    box.querySelector('.tg-ch-list').innerHTML = cats.map((c) => chip(c, ch.key)).join('');
    box.classList.toggle('empty', !cats.length);
    box.classList.toggle('noid', ch.key !== 'main' && !!cats.length && !String(box.querySelector('input')?.value || '').trim());
    box.classList.toggle('target', !!tgPick && !tgRoutes[tgPick.cat]?.has(ch.key));
  }
  $('#tgPalette').classList.toggle('target', !!tgPick?.from);
  for (const c of notifyCats) {
    const set = tgRoutes[c.key] || new Set();
    const inp = $(`#tgRouteInputs input[name="${c.route}"]`);
    if (inp) inp.value = set.size ? [...set].join(',') : 'none';
    const tag = $(`#notifyList input[name="${c.name}"]`)?.closest('.notify-item')?.querySelector('.notify-ch');
    if (tag) tag.textContent = set.size ? '← ' + [...set].map((k) => chName(tgChannelList.find((x) => x.key === k) || { label: k })).join(' · ') : '← مش متضاف في أي قناة (مبيتبعتش)';
  }
}
// نقل/إضافة/شيل: من فوق ← قناة = إضافة · من قناة ← قناة = نقل · من قناة ← فوق أو ✕ = شيل
function tgMove(cat, from, to) {
  const set = tgRoutes[cat] || (tgRoutes[cat] = new Set());
  if (to === '' && from) set.delete(from);
  else if (to) { if (from && from !== to) set.delete(from); set.add(to); }
  tgPick = null;
  closeTgPop();
  renderTg();
  toast('اتغيّر — متنساش تدوس «حفظ»');
}
function closeTgPop() { $('.tg-pop')?.remove(); }
const tgZone = $('#tgSection');
tgZone.addEventListener('dragstart', (e) => {
  const c = e.target.closest('.tg-chip');
  if (!c) return;
  e.dataTransfer.setData('text/plain', JSON.stringify({ cat: c.dataset.cat, from: c.dataset.from }));
  e.dataTransfer.effectAllowed = 'copyMove';
  c.classList.add('dragging');
});
tgZone.addEventListener('input', (e) => { if (e.target.closest('.tg-ch > input')) renderTg(); });
tgZone.addEventListener('dragend', (e) => { e.target.closest?.('.tg-chip')?.classList.remove('dragging'); $$('.tg-over').forEach((x) => x.classList.remove('tg-over')); });
tgZone.addEventListener('dragover', (e) => {
  const z = e.target.closest('.tg-ch, #tgPalette');
  if (!z) return;
  e.preventDefault();
  $$('.tg-over').forEach((x) => x !== z && x.classList.remove('tg-over'));
  z.classList.add('tg-over');
});
tgZone.addEventListener('drop', (e) => {
  const z = e.target.closest('.tg-ch, #tgPalette');
  if (!z) return;
  e.preventDefault();
  z.classList.remove('tg-over');
  let d; try { d = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }
  if (!d?.cat) return;
  const to = z.id === 'tgPalette' ? '' : z.dataset.ch;
  if (to === '' && !d.from) return;
  if (to && d.from === to) return;
  tgMove(d.cat, d.from, to);
});
tgZone.addEventListener('click', async (e) => {
  const test = e.target.closest('[data-ch-test]');
  if (test) {
    e.preventDefault();
    const ch = test.dataset.chTest;
    const box = test.closest('.tg-ch');
    const chat_id = ch === 'main' ? $('#settingsForm [name="telegram_chat_id"]').value : box.querySelector('input').value;
    const cats = notifyCats.filter((c) => tgRoutes[c.key]?.has(ch)).map((c) => c.key);
    const r = await act(test, () => api('/notify/channel-test', { body: { channel: ch, chat_id, cats } }));
    if (r?.ok) toast(`✅ اتبعت لـ «${r.title}» — ${r.sent} مثال`);
    return;
  }
  const rm = e.target.closest('[data-rm]');
  if (rm) { e.preventDefault(); tgMove(rm.dataset.rm, rm.closest('.tg-chip').dataset.from, ''); return; }
  const cnt = e.target.closest('[data-count]');
  if (cnt) {
    e.preventDefault();
    const open = $('.tg-pop');
    closeTgPop();
    if (open && open.dataset.cat === cnt.dataset.count) return;
    const set = tgRoutes[cnt.dataset.count] || new Set();
    const pop = document.createElement('div');
    pop.className = 'tg-pop';
    pop.dataset.cat = cnt.dataset.count;
    pop.innerHTML = set.size
      ? `<b>متضاف في:</b>${[...set].map((k) => `<span class="notranslate">${esc(chName(tgChannelList.find((x) => x.key === k) || { label: k }))}</span>`).join('')}`
      : '<b>مش متضاف في أي قناة</b><span>شده لقناة تحت علشان يتبعت</span>';
    cnt.closest('.tg-chip').appendChild(pop);
    return;
  }
  if (e.target.closest('.notify-info, input, .tg-pop')) return;
  // الموبايل: دوس على الأيقونة وبعدين على القناة
  const c = e.target.closest('.tg-chip');
  if (c) {
    closeTgPop();
    tgPick = tgPick && tgPick.cat === c.dataset.cat && tgPick.from === c.dataset.from ? null : { cat: c.dataset.cat, from: c.dataset.from };
    renderTg();
    if (tgPick) toast(tgPick.from ? 'دوس على قناة تانية تنقله، أو على «كل الإشعارات» تشيله' : 'دوس على القناة اللي عايزه يتضاف فيها');
    return;
  }
  const z = e.target.closest('.tg-ch, #tgPalette');
  if (z && tgPick) {
    const to = z.id === 'tgPalette' ? '' : z.dataset.ch;
    const has = to && tgRoutes[tgPick.cat]?.has(to);
    if ((to === '' && !tgPick.from) || to === tgPick.from || (has && !tgPick.from)) { tgPick = null; renderTg(); return; }
    tgMove(tgPick.cat, tgPick.from, to);
  }
});
document.addEventListener('click', (e) => { if (!e.target.closest('.tg-pop, [data-count]')) closeTgPop(); });
// بوب أب الشرح + مثال الرسالة بشكل تليجرام
// النصوص في الأمثلة جاية من السيرفر (src/notifyExamples.js) — about وifOff ممكن يبقى فيهم <b> بس
const safeB = (t) => esc(t).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/(^|[\s(«])(\/[a-z]+(?: \d+)?)/g, '$1<bdi dir="ltr" class="cmd">$2</bdi>');
function tgBubble(m) {
  const media = m.photo ? `<div class="tg-photo">🖼 ${esc(m.photo)}</div>` : '';
  const file = m.file ? `<div class="tg-file"><span class="tg-file-ic">📄</span><div><b>${esc(m.file)}</b><small>ملف Excel</small></div></div>` : '';
  const btns = (m.buttons || []).map((row) => `<div class="tg-btns">${row.map((b) => `<span>${esc(b)}</span>`).join('')}</div>`).join('');
  return `<div class="tg-msg"><div class="tg-bubble">${media}${file}<div class="tg-text">${esc(m.text || '')}</div><div class="tg-time">٤:٠٠ م</div></div>${btns}</div>`;
}
function openNotifyInfo(key) {
  const c = (notifyCats || []).find((x) => x.key === key);
  if (!c) return;
  const on = $(`#notifyList input[name="${c.name}"]`)?.checked;
  $('#ndTitle').textContent = (window.HX_LANG === 'en' && c.label_en) || c.label;
  $('#ndBody').innerHTML = `
    <div class="nd-state ${on ? 'on' : 'off'}">${on ? '🔔 شغال — بيوصلك على التليجرام' : '🔕 مقفول — مش بيوصلك على التليجرام'}</div>
    <div class="nd-sec">
      <div class="nd-label">بيوصل إمتى؟</div>
      <p>⏰ ${esc(c.when)}</p>
    </div>
    <div class="nd-sec">
      <div class="nd-label">الرسالة دي فيها إيه؟</div>
      ${c.about.map((p) => `<p>${safeB(p)}</p>`).join('')}
    </div>
    <div class="nd-sec">
      <div class="nd-label">لو قفلته؟</div>
      <p>${safeB(c.ifOff)}</p>
    </div>
    <div class="nd-label">شكل الرسالة على التليجرام ${c.messages.length > 1 ? `<small>(${c.messages.length} رسايل)</small>` : ''}</div>
    <div class="tg-chat">
      <div class="tg-bar"><span class="tg-ava">H</span><div><b>التشانل بتاعك</b><small>مثال — الأرقام تجريبية</small></div></div>
      <div class="tg-list">${c.messages.map(tgBubble).join('')}</div>
    </div>`;
  const d = $('#notifyDialog');
  d.showModal();
  d.scrollTop = 0;
}

$('#settingsForm').addEventListener('click', (e) => {
  const info = e.target.closest('[data-notify-info]');
  if (info) { e.preventDefault(); e.stopPropagation(); openNotifyInfo(info.dataset.notifyInfo); return; }
  const b = e.target.closest('[data-notify-all]');
  if (b) $$('#notifyList input[type=checkbox]').forEach((x) => { x.checked = b.dataset.notifyAll === '1'; });
});
$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  $$('#settingsForm input[type=checkbox][name]').forEach((x) => { body[x.name] = x.checked ? '1' : '0'; });
  await act(e.submitter, () => api('/settings', { body }), 'الإعدادات اتحفظت ✅');
  loadSettings();
});
$('#testBtn').addEventListener('click', async (e) => {
  const r = await act(e.target, () => api('/settings/test', { body: {} }));
  if (!r) return;
  const names = { meta: 'فيسبوك', meta_2: 'فيسبوك — حساب المنتجات', meta_3: 'فيسبوك — حساب الأثاث', pixel: 'البيكسل', pixel_2: 'بيكسل المنتجات', pixel_3: 'بيكسل الأثاث', claude: 'Claude', gemini: 'Gemini', shopify: 'Shopify', telegram: 'تليجرام (الرئيسي)', tg_orders: 'قناة الأوردرات', tg_ads: 'قناة الإعلانات', tg_reports: 'قناة التقارير', tg_alerts: 'قناة التنبيهات', tg_ops: 'قناة المخزون' };
  $('#testResult').innerHTML = Object.entries(r).map(([k, v]) => `<div class="test-row ${v.ok ? 'ok' : 'bad'}"><b>${names[k]}</b> — ${v.ok ? '✅' : '❌'} ${esc(v.info)}</div>`).join('');
});
// ───── Stores Empire ─────
const seShow = (r) => { $('#seResult').textContent = typeof r === 'string' ? r : r?.plan ? r.plan.join('\n') : JSON.stringify(r, null, 2); };
$('#seCheck').addEventListener('click', async (e) => { const r = await act(e.target, () => api('/empire/check', { body: {} })); if (r) seShow(r); });
$('#sePreview').addEventListener('click', async (e) => {
  const name = $('#seOrder').value.trim(); if (!name) return seShow('اكتب رقم الأوردر الأول');
  const r = await act(e.target, () => api('/empire/preview', { body: { name } })); if (r) seShow(r.error ? '❌ ' + r.error : r);
});
$('#sePush').addEventListener('click', async (e) => {
  const name = $('#seOrder').value.trim(); if (!name) return seShow('اكتب رقم الأوردر الأول');
  if (!await uiConfirm(`أسجّل الأوردر ${name} فاتورة في Stores Empire فعلًا؟`, { ok: 'سجّل' })) return;
  const r = await act(e.target, () => api('/empire/push', { body: { name } })); if (r) seShow(r.ok ? '✅ اتسجل — التفاصيل على تليجرام' : '❌ متسجلش — السبب على تليجرام وفي السجل');
});

$$('.js-logout').forEach((b) => b.addEventListener('click', async () => {
  if (!await uiConfirm('تخرج من اللوحة؟', { ok: 'خروج', danger: true })) return;
  $('#moreSheet').close();
  await api('/logout', { body: {} }).catch(() => {});
  hxKeep.forget();
  showLogin();
}));

// ───── logs ─────
// السجل مكتوب عربي: في الإنجليزي بيتترجم لو السطر كله معروف، غير كده بيفضل زي ما هو بدل ما يبقى نص ونص
const logText = (m) => { const t = window.HX_T ? HX_T(m) : m; return /[\u0600-\u06ff]/.test(String(t).replace(/“[^”]*”/g, '')) ? m : t; };
async function loadLogs() {
  const list = await api('/logs');
  $('#logs').innerHTML = list.map((l) => `<div class="log ${l.level}"><time>${esc(l.created_at)}</time><span translate="no">${esc(logText(l.msg))}</span></div>`).join('') || '<div class="empty">فاضي</div>';
}

// ───── boot ─────
async function boot() {
  try {
    await api('/overview');
    $('#app').classList.remove('hidden');
    hxKeep.start('admin', { live: { bars: ['laShow', 'laView'], fields: ['laSearch'] }, store: { bars: ['spShow'], fields: ['spSearch'] }, creatives: { fields: ['creativeFilter', 'statusFilter'] } });
    openTab(location.hash.slice(1) || 'home');
  } catch { showLogin(); }
}
boot();

// ───── منتجات الموقع: إظهار/إخفاء من Shopify ─────
let spData = [], spShow = '';
async function loadStoreProducts(force) {
  const box = $('#storeProducts');
  if (!spData.length || force) box.innerHTML = '<div class="empty">⏳ بنجيب المنتجات من Shopify…</div>';
  try { spData = (await api('/store-products')).products; }
  catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; throw e; }
  renderStoreProducts();
}
function renderStoreProducts() {
  const q = $('#spSearch').value.trim().toLowerCase();
  const vis = spData.filter((p) => p.visible).length;
  $('#spSub').textContent = `${spData.length} منتج · ${vis} ظاهر · ${spData.length - vis} مخفي — المنتج المخفي مبيتمسحش وأوردراته زي ما هي`;
  const list = spData.filter((p) => (spShow === '' || String(+p.visible) === spShow) && (!q || p.title.toLowerCase().includes(q)));
  const box = $('#storeProducts');
  if (!list.length) { box.innerHTML = '<div class="empty">مفيش منتجات هنا</div>'; return; }
  box.innerHTML = list.map((p) => `<div class="sp-row${p.visible ? '' : ' off'}" data-id="${esc(p.id)}">
    ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : '<div class="sp-noimg">📦</div>'}
    <div class="sp-info">
      <div class="sp-title">${p.url && p.visible ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</div>
      <div class="sp-meta">
        <span class="pill ${p.visible ? 'executed' : ''}">${p.visible ? '👁 ظاهر' : p.status === 'DRAFT' ? '📝 مسودة' : p.status === 'ARCHIVED' ? '🗄 متأرشف' : '🙈 مخفي'}</span>
        ${p.price ? `<span>${Math.round(p.price).toLocaleString('en')} ج</span>` : ''}
        ${p.inventory != null ? `<span>المخزون: ${p.inventory}</span>` : ''}
        ${p.live_ads ? `<span class="sp-warn">📣 ${p.live_ads} إعلان شغال</span>` : ''}
      </div>
    </div>
    <button class="btn small ${p.visible ? 'danger' : 'primary'} js-sp-toggle">${p.visible ? '🙈 اخفي' : '👁 اظهر'}</button>
  </div>`).join('');
}
$('#spSearch').addEventListener('input', renderStoreProducts);
$('#spShow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  spShow = b.dataset.v;
  $$('#spShow button').forEach((x) => x.classList.toggle('on', x === b));
  renderStoreProducts();
});
$('#spReload').addEventListener('click', (e) => act(e.target, () => loadStoreProducts(true)));
$('#storeProducts').addEventListener('click', async (e) => {
  const btn = e.target.closest('.js-sp-toggle'); if (!btn) return;
  const p = spData.find((x) => x.id === btn.closest('.sp-row').dataset.id); if (!p) return;
  const visible = !p.visible;
  if (!visible && p.live_ads && !confirm(`«${p.title}» عليه ${p.live_ads} إعلان شغال — لو اخفيته الناس اللي هتدوس على الإعلان مش هتلاقي المنتج والفلوس هتتصرف على الفاضي.\n\nتخفيه برضه؟`)) return;
  const r = await act(btn, () => api('/store-products/visibility', { body: { id: p.id, visible, title: p.title } }));
  if (r) { p.visible = visible; if (visible) p.status = 'ACTIVE'; renderStoreProducts(); }
});

// اللوحة بتتحفظ على الجهاز (public/sw.js) — الأرقام بس اللي بتيجي من السيرفر كل مرة
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
