// ───── بنك المنتجات: كتالوج المورد — رفع وفرز وبيانات ونقل لمنتجات الإعلانات (السيرفر: src/jobs/bank.js) ─────
// مشترك: لوحة الإعلانات (الأدمن: كل حاجة) والأوبريشن (الموظف: يشوف ويكمّل البيانات ويفرز بس — data-staff)
(() => {
  const page = $('[data-page=bank]'), STAFF = 'staff' in page.dataset;
  const num = (n) => (n == null ? '—' : Number(n).toLocaleString(HX_LOCALE, { maximumFractionDigits: 2 }));
  page.innerHTML = `
    <div class="row-head">
      <div><h2>بنك المنتجات</h2><div class="muted" id="bkSub"></div></div>
      ${STAFF ? '' : `<div class="actions"><button class="btn" id="mgOpen">🤖 مونتاج كلود</button><button class="btn primary" id="bkPick">📁 ارفع فولدر الكتالوج</button><input type="file" id="bkFolder" class="hidden" webkitdirectory multiple></div>`}
    </div>
    <div id="bkUp" class="bk-up hidden" role="status"><div class="bk-up-row"><b id="bkUpT"></b><button class="btn small ghost" id="bkStop">وقّف</button></div><div class="bk-track"><i id="bkBar"></i></div><small class="muted" id="bkUpS"></small></div>
    <div class="seg bk-tabs" id="bkTabs">
      <button data-v="new" class="on">لسه <small></small></button><button data-v="yes">✅ هنجربه <small></small></button><button data-v="later">⏳ بعدين <small></small></button><button data-v="no">❌ لأ <small></small></button><button data-v="wrong">⚠️ غلط <small></small></button><button data-v="moved">🚀 اتنقل <small></small></button>${STAFF ? '' : '<button data-v="dups">🔗 اقتراحات الدمج <small></small></button>'}
    </div>
    <form id="bkFilters" class="bk-filters">
      <input name="q" type="search" placeholder="دوّر بالاسم أو الكود أو رقم السجل…" aria-label="بحث">
      <input name="min" type="number" min="0" inputmode="numeric" placeholder="التكلفة من" aria-label="التكلفة من">
      <input name="max" type="number" min="0" inputmode="numeric" placeholder="التكلفة لحد" aria-label="التكلفة لحد">
      <select name="since" aria-label="آخر ظهور"><option value="">آخر ظهور: أي وقت</option><option value="7">آخر 7 أيام</option><option value="14">آخر 14 يوم</option><option value="30">آخر 30 يوم</option></select>
      <select name="cat" aria-label="التصنيف" hidden><option value="">كل التصنيفات</option></select>
      <select name="gap" aria-label="البيانات"><option value="">كل البيانات</option><option value="todo">✍️ لسه بياناته مكملتش</option><option value="done">✔️ بياناته كملت</option><option value="ready">الكامل من المورد (اسم وسعر وصورة)</option><option value="noname">ناقصه اسم</option><option value="noprice">ناقصه سعر</option><option value="noimg">ناقصه صورة</option><option value="cmt">💬 عليه كومنت مفتوح</option>${STAFF ? '' : '<option value="montage">🎬 مونتاج مستني موافقتك</option>'}</select>
      <select name="vn" aria-label="عدد الفيديوهات"><option value="">🎬 كل الفيديوهات</option><option value="0">0 فيديو</option><option value="1">1 فيديو</option><option value="2">2 فيديو</option><option value="3">3 فيديو</option><option value="4">4 فيديو أو أكتر</option></select>
      <select name="sort" aria-label="الترتيب"><option value="recent">الأحدث ظهورًا</option><option value="vids">🎬 اللي اترفعلهم فيديوهات الأول</option><option value="cmt">💬 اللي عليهم كومنت الأول</option><option value="repeat">الأكتر تكرارًا عند المورد</option><option value="cheap">الأرخص</option><option value="dear">الأغلى</option></select>
    </form>
    <div id="bkChips" class="bk-chips" role="group" aria-label="الأقسام"></div>
    <div id="bkList" class="bk-grid"></div>
    <div id="bkDups" class="hidden"></div>
    <input type="file" id="bkCardF" class="hidden" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov,.mp4">
    <div class="bk-foot hidden" id="bkFoot"><button class="btn" id="bkPrev">السابق</button><span class="muted" id="bkPos"></span><button class="btn" id="bkNext">التالي</button><button class="btn danger" id="bkRest"></button></div>`;
  document.body.insertAdjacentHTML('beforeend', `<dialog id="bankDialog" class="dlg bk-dlg"><form method="dialog" class="dlg-form" id="bankForm">
    <div class="dlg-head"><h3 id="bkTitle" translate="no"></h3><button type="button" class="icon-btn" data-close aria-label="قفل"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="dlg-body">
      <div id="bkInfo"></div>
      <div id="bkData">
        <label>اسم المنتج<input name="name"></label>
        <div class="two">
          <label>التصنيف<input name="category" list="bkCats" placeholder="مثلًا: مطبخ، أطفال، إضاءة"><datalist id="bkCats"></datalist></label>
          <label>سعر البيع المقترح<input name="sell_price" type="number" min="0" step="0.01" inputmode="decimal"></label>
        </div>
        ${STAFF ? '<p class="bk-final" id="bkFinal"></p>' : '<label>💵 السعر النهائي — بيظهر للموظف، وبيتنقل بيه المنتج<input name="final_price" type="number" min="0" step="0.01" inputmode="decimal"></label>'}
        <p class="bk-profit" id="bkProfit"></p>
        <div class="two"><label>المقاسات<input name="sizes" placeholder="14 سم - 16 سم - 18 سم"></label><label>الألوان<input name="colors" placeholder="أسود - رمادي - بيج"></label></div>
        <label>الوصف — الخامة والمميزات<textarea name="description" rows="4"></textarea></label>
        <label>بيتستخدم إزاي ولمين — بيساعد في عمل الإعلان<textarea name="creative_notes" rows="2"></textarea></label>
        <label>ملاحظة داخلية — مبتظهرش للعميل<input name="note"></label>
      </div>
      ${STAFF ? '' : `<fieldset id="bkMove" class="bk-move"><legend>للنقل لمنتجات الإعلانات</legend>
        <div class="two"><label>تكلفة القطعة<input name="unit_cost" type="number" min="0" step="0.01" inputmode="decimal"></label><label>السعر قبل الخصم<input name="old_price" type="number" min="0" step="0.01" inputmode="decimal"></label></div>
        <div class="two">
          <label>🧾 أوردراته تتسجل في سيستم<select name="order_system"><option value="" selected disabled hidden>— اختار السيستم —</option><option value="empire">Stores Empire</option><option value="hotan">HOTAN OPERATION</option></select></label>
          <label>🏬 فرع HOTAN OPERATION<select name="hotan_branch"><option value="" selected disabled hidden>— اختار الفرع —</option><option value="products">📦 المنتجات</option><option value="furniture">🛋 الأثاث</option><option value="clothes">👕 الملابس</option></select></label>
          <label>🧾 فرع Stores Empire<select name="se_branch"><option value="" selected disabled hidden>— اختار الفرع —</option><option value="0">الفرع الافتراضي (من الإعدادات)</option></select></label>
          <label>الإعلان يودّي على<select name="ad_goal"><option value="website">🛒 موقع Shopify</option><option value="messages">💬 رسايل (ماسنجر/واتساب)</option></select></label>
        </div>
        <button type="button" class="btn primary" id="bkGo">🚀 انقله للمنتجات</button></fieldset>`}
    </div>
    <div class="dlg-foot"><p id="bkErr" class="form-err"></p><div class="actions" id="bkActs">
      <button type="button" class="btn primary" id="bkDone">✔️ خلصت — اللي بعده</button>
      <button type="button" class="btn" id="bkSave">💾 حفظ</button>
      <button type="button" class="btn" data-mark="yes">✅ هنجربه</button><button type="button" class="btn" data-mark="later">⏳ بعدين</button><button type="button" class="btn" data-mark="no">❌ لأ</button><button type="button" class="btn" data-mark="wrong">⚠️ غلط</button>
    </div></div>
  </form></dialog>`);

  const BK = { tab: 'new', offset: 0, total: 0, rows: [], up: null, cur: null, seq: 0 };
  const src = (f) => `${STAFF ? '' : '/'}media/bank/${esc(f)}`;
  const egp = (n) => `${num(n)} ج`;
  const fail = (e) => toast(e.message, true);
  const VERDICT = {
    untested: '⚪ لسه متجربش', good: '🟢 شغال', orders: '🟢 بيجيب أوردرات', costly: '🔴 الإعلان أغلى من المكسب',
    none: '🔴 صرف من غير أوردرات', messages: '🟡 رسايل — راجع المبيعات بنفسك',
  };

  // ═════ القايمة ═════
  function query() {
    const f = $('#bkFilters'), q = new URLSearchParams({ tab: BK.tab, offset: BK.offset });
    for (const k of ['q', 'min', 'max', 'cat', 'gap', 'vn', 'sort']) if (f[k].value.trim()) q.set(k, f[k].value.trim());
    if (f.since.value) q.set('since', new Date(Date.now() - Number(f.since.value) * 864e5).toISOString().slice(0, 10));
    return q;
  }
  async function load() {
    const D = BK.tab === 'dups';
    for (const x of ['#bkFilters', '#bkChips', '#bkList', '#bkFoot']) $(x).classList.toggle('hidden', D || (x === '#bkFoot' && !BK.rows.length));
    $('#bkDups').classList.toggle('hidden', !D);
    if (D) return loadDups();
    const n = ++BK.seq, list = $('#bkList');
    BK.loading = true; stopPoster(); // النت كله للقايمة الأول
    list.classList.add('busy'); list.setAttribute('aria-busy', 'true');
    let r;
    try { r = await api('/bank?' + query()); }
    finally { if (n === BK.seq) { BK.loading = false; list.classList.remove('busy'); list.removeAttribute('aria-busy'); pump(); } }
    if (n !== BK.seq) return; // فلتر أحدث سبق الرد ده
    if (!r.rows.length && r.offset && r.total) { BK.offset = Math.max(0, r.offset - r.page); return load(); }
    Object.assign(BK, { rows: r.rows, total: r.total, tabs: { ...r.tabs, dups: r.dups }, page: r.page, bank: r.bank, done: r.done, cats: r.cats, catN: r.catN || {}, nocost: r.nocost });
    const f = $('#bkFilters');
    for (const x of [f.min, f.max, f.sort.querySelector('[value=cheap]'), f.sort.querySelector('[value=dear]')]) x.hidden = r.nocost;
    render(); remember();
  }
  // الريفريش: نفس التاب والفلاتر والبحث ورقم الصفحة (keep.js)
  const FK = ['q', 'min', 'max', 'cat', 'gap', 'vn', 'since', 'sort'], FD = { gap: STAFF ? 'todo' : '', sort: 'recent' };
  let back = false;
  function remember() {
    const f = $('#bkFilters');
    hxKeep.set('bank', { tab: BK.tab, offset: BK.offset, f: Object.fromEntries(FK.map((k) => [k, f[k].value])) });
    hxKeep.bar($('#bkFilters').closest('[data-page]'), BK.tab !== 'dups' && FK.some((k) => k !== 'sort' && f[k].value !== (FD[k] || '')), () => { for (const k of FK) f[k].value = FD[k] || ''; BK.offset = 0; load().catch(fail); });
  }
  function recall() {
    back = true;
    const s = hxKeep.get('bank'), f = $('#bkFilters'); if (!s) return;
    if ($(`#bkTabs [data-v="${CSS.escape(s.tab || '')}"]`)) BK.tab = s.tab;
    BK.offset = Math.max(0, Number(s.offset) || 0);
    if (s.f?.cat && ![...f.cat.options].some((o) => o.value === s.f.cat)) f.cat.add(new Option(s.f.cat, s.f.cat)); // القايمة بتتملي مع أول رد
    for (const k of FK) if (s.f?.[k] != null) { f[k].value = s.f[k]; if (f[k].tagName === 'SELECT' && f[k].selectedIndex < 0) f[k].value = FD[k] || ''; }
  }
  window.loadBank = () => { if (!back) recall(); return load(); };

  function resultHtml(r) {
    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    return `<div class="bk-res"><span class="bk-v ${r.verdict}">${VERDICT[r.verdict]}</span>${r.trashed ? ' <span>🗑 في السلة</span>' : ''}<dl>
      ${row('الصرف', egp(r.spend))}${row('الأوردرات', num(r.orders))}${r.messages ? row('الرسايل', num(r.messages)) : ''}
      ${row('تكلفة الأوردر', r.cpo == null ? '—' : egp(r.cpo))}${row('مكسب القطعة', r.margin == null ? '—' : egp(r.margin))}${row('إعلانات شغالة', num(r.live))}${r.before ? row('المرة اللي فاتت', `${egp(r.before.spend)} · ${num(r.before.orders)} أوردر`) : ''}</dl></div>${r.trashed ? '<button type="button" class="btn primary bk-draft" data-draft>📝 اعمله إعلان جديد — درافت في الرئيسية</button>' : ''}`;
  }
  // الترتيب في كل حتة: صورة الغلاف ← الفيديوهات ← باقي الصور (علشان الفيديو ميستخباش ورا «+»)
  function sorted(media) {
    const cover = media.find((m) => m.kind === 'image' && (m.thumb || m.file)), rest = media.filter((m) => m !== cover);
    return [...(cover ? [cover] : []), ...rest.filter((m) => m.kind === 'video'), ...rest.filter((m) => m.kind !== 'video')];
  }
  // صور المورد الأول وبعدها اللي اتضاف من اللوحة (مفصولين)
  const split = (media) => { const sup = sorted(media.filter((m) => !m.added_by)), mine = media.filter((m) => m.added_by && !m.ai), ai = media.filter((m) => m.ai).sort((a, b) => b.review - a.review || b.id - a.id); return { sup, mine, ai, all: [...sup, ...mine, ...ai] }; };
  // كل قسم لوحده: اللي تدوس عليه بيفتح ملفات القسم بتاعه بس
  function openPart(p, i) {
    const m = p.media[i]; if (!m) return;
    const { sup, mine, ai } = split(p.media), part = [sup, mine, ai].find((l) => l.includes(m)), name = p.no_name ? '' : p.name;
    openBox(part, part.indexOf(m), `${name ? name + ' — ' : ''}${part === ai ? '🤖 مونتاج كلود' : part === mine ? '📸 إضافاتنا' : '📦 صور وفيديوهات المنتج'}`, p.moved);
  }
  const small = (m) => m && (m.thumb || (m.kind === 'image' && m.file)); // المعاينة الصغيرة
  const label = (m, i) => `${m.kind === 'video' ? 'فيديو' : 'صورة'} ${num(i + 1)}`;
  const thumb = (m, i) => `${small(m) ? `<img src="${src(small(m))}" alt="" loading="lazy">` : m.kind === 'video' && m.file ? `<span data-poster="${m.id}" data-file="${esc(m.file)}">فيديو</span>` : `<span>${m.kind === 'video' ? 'فيديو' : 'صورة'}</span>`}${m.kind === 'video' ? '<i class="bk-play" aria-hidden="true"></i>' : ''}${m.review ? '<i class="bk-rev" title="مستني موافقتك"></i>' : ''}`;
  // ═════ غلاف الفيديوهات اللي من غير صورة: لقطة واحدة بتتاخد من الفيديو وتتحفظ على السيرفر ═════
  // فيديو واحد بس في المرة، واللي ظاهر على الشاشة بس — فتح كل الفيديوهات مع بعض كان بيعلّق البحث والفلاتر
  const PS = { seen: new Set(), bad: new Set(), stop: null };
  const eye = new IntersectionObserver((list) => {
    for (const x of list) if (x.isIntersecting) PS.seen.add(x.target); else PS.seen.delete(x.target);
    pump();
  }, { rootMargin: '100px' });
  const watch = (root) => $$('[data-poster]', root).forEach((x) => eye.observe(x));
  // الفيديو اللي بيتشال من الصفحة بيفضل يحمّل لو متفصلش بإيدينا
  const freeVideo = (v) => { v.pause(); v.removeAttribute('src'); v.load(); };
  const freeIn = (root) => $$('video', root).forEach(freeVideo);
  function stopPoster() { PS.stop?.(); }
  function snap(file) {
    return new Promise((ok, no) => {
      const v = document.createElement('video');
      let t;
      const end = (fn, x) => { clearTimeout(t); PS.stop = null; v.onloadedmetadata = v.onseeked = v.onerror = null; freeVideo(v); fn(x); };
      PS.stop = () => end(no, new Error('stop'));
      t = setTimeout(() => end(no, new Error('timeout')), 30000);
      v.muted = true; v.playsInline = true; v.preload = 'metadata';
      v.onerror = () => end(no, new Error('video'));
      v.onloadedmetadata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
      v.onseeked = () => {
        const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        if (!c.width || !c.height) return end(no, new Error('video'));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => (b ? end(ok, b) : end(no, new Error('video'))), 'image/jpeg', 0.8);
      };
      v.src = src(file);
    });
  }
  async function pump() {
    if (PS.on || BK.loading) return;
    for (const x of PS.seen) if (!x.isConnected || PS.bad.has(x.dataset.poster)) { PS.seen.delete(x); eye.unobserve(x); }
    const [el] = PS.seen;
    if (!el) return;
    const id = el.dataset.poster;
    PS.on = true;
    try {
      const fd = new FormData(); fd.append('thumb', await snap(el.dataset.file), 'thumb.jpg');
      const { thumb: t } = await api(`/bank/media/${id}/thumb`, { body: fd });
      if (!t) throw new Error('gone');
      for (const m of [...BK.rows.flatMap((r) => r.media), ...DP.groups.flatMap((g) => g.items.flatMap((x) => x.media)), ...(BK.cur?.media || []), ...BX.media]) if (String(m.id) === id) m.thumb = t;
      $$(`[data-poster="${id}"]`).forEach((x) => { const im = new Image(); im.alt = ''; im.src = src(t); x.replaceWith(im); });
    } catch (e) { if (e.message !== 'stop') PS.bad.add(id); } // فيديو المتصفح مش بيقراه: يفضل مكتوب «فيديو»
    finally { PS.on = false; }
    pump();
  }
  // صف واحد بعدد ثابت في الكارت (عشان كل الكروت نفس الحجم) — الباقي ورا «+»
  const NARROW = matchMedia('(max-width: 640px)');
  const slots = () => (NARROW.matches ? 4 : 5);
  function strip(media, off = 0) {
    const S = slots(), n = media.length > S ? S - 1 : media.length;
    const cells = media.slice(0, n).map((m, i) => `<button type="button" data-i="${i + off}" aria-label="${label(m, i)}">${thumb(m, i)}</button>`);
    if (n < media.length) cells.push(`<button type="button" data-i="${n + off}" data-more class="bk-more" aria-label="كل الصور والفيديوهات">+${num(media.length - n)}</button>`);
    while (cells.length < S) cells.push('<span class="bk-slot" aria-hidden="true"></span>');
    return `<div class="bk-strip">${cells.join('')}</div>`;
  }
  const since = (t) => { const m = t ? Math.floor((Date.now() - new Date(t.replace(' ', 'T') + 'Z')) / 60000) : 0; return m > 0 ? ` <small>· ${num(m)} د</small>` : ''; };
  // متابعة لوحدها: كل 4 ثواني نسأل على الكروت اللي ليها شغل ماشي ونغيّر سطر الحالة بس، ولما يخلص القايمة بتتحدث والفيديوهات تظهر
  let asking = false;
  async function follow() {
    if (STAFF || asking || document.hidden || curTab !== 'bank' || BK.loading) return;
    if ($('#mgDialog')?.open) loadMontage().catch(() => {});
    const live = (BK.rows || []).filter((r) => ['queued', 'working'].includes(r.montage?.status));
    if (!live.length) return;
    asking = true;
    try {
      const st = await api('/montage/states?ids=' + live.map((r) => r.id).join(','));
      let ended = false;
      for (const p of live) {
        const g = st[p.id];
        if (!BK.rows.includes(p)) continue;
        if (!g || !['queued', 'working'].includes(g.status)) { ended = true; continue; } // بيتحدث مع القايمة تحت
        p.montage = g; const el = $(`.bk-card[data-id="${p.id}"] [data-mg]`), h = montageRow(p);
        if (el && el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
        if (dlg.open && BK.cur?.id === p.id && $('#bkMg')) { BK.cur.montage = g; $('#bkMg').innerHTML = montageRow(BK.cur, true); }
      }
      if (ended && !$('dialog[open]')) await load(); // نافذة مفتوحة: نستنى لما تتقفل
    } catch { /* النت أو السيرفر بيتحدث: المرة الجاية */ } finally { asking = false; }
  }
  setInterval(follow, 4000);
  // حالة المونتاج على الكارت (الأدمن بس)
  // inside: جوه التفاصيل الزرار بيظهر في أي حالة
  function montageRow(p, inside) {
    if (STAFF) return '';
    const g = p.montage, n = p.media.filter((m) => m.review).length;
    const busy = ['queued', 'working'].includes(g?.status) ? `<div class="bk-mg live" data-live><span>${g.status === 'queued' ? `⏳ ${g.before ? `<span>في الدور — قبله</span> ${num(g.before)}` : '<span>في الدور — هيبدأ حالًا</span>'}` : `<i class="bk-spin" aria-hidden="true"></i><span>${esc(g.step || 'بيتمنتج دلوقتي')}</span>${since(g.started)}`}</span></div>` : '';
    if (n) return `<div class="bk-mg on"><span>🎬 <b>${num(n)}</b> <span>مستني موافقتك</span></span><button type="button" class="btn small primary" data-review>راجعهم</button></div>${busy}`;
    if (busy) return busy;
    if (!g && (inside ? p.moved || !p.media.some((m) => m.file) : p.status !== 'yes')) return '';
    return `<div class="bk-mg${g?.status === 'failed' ? ' bad' : ''}"><span${g?.error ? ` title="${esc(g.error)}"` : ''}>${g?.status === 'failed' ? `⚠️ <span>المونتاج فشل</span>: ${esc(g.error || '')}` : g ? '✅ اتمنتج' : ''}</span><button type="button" class="btn small" data-montage="${g?.status === 'done' ? 'again' : ''}">${g?.status === 'done' ? '🔁 مونتاج تاني' : g ? '🔁 جرّب تاني' : '🎬 منتجه بكلود'}</button></div>`;
  }
  // قسم الصور والفيديوهات اللي الفريق ضافها — في الكارت نفسه
  function mineBox(p, mine, off) {
    return `<div class="bk-mine"><div class="bk-mine-h"><span>📸 إضافاتنا${mine.length ? ` <small>${num(mine.length)}</small>` : ''}</span>${p.moved && !p.result?.trashed ? '' : '<button type="button" class="btn small" data-add aria-label="ضيف صور / فيديو">＋<span class="bk-add-t"> ضيف صور / فيديو</span></button>'}</div>${strip(mine, off)}</div>`;
  }
  // الصورة أو الفيديو بحجم الكارت. play = فيديو شغال من غير صوت (الماوس عليه)
  function stage(m, play) {
    if (!m) return '<span class="bk-pic">من غير صورة</span>';
    if (m.kind === 'video' && m.file && play) return `<video class="bk-pic" src="${src(m.file)}"${m.thumb ? ` poster="${src(m.thumb)}"` : ''} muted autoplay loop playsinline></video>`;
    const f = play && m.kind === 'image' && m.file ? m.file : small(m);
    return (f ? `<img class="bk-pic" src="${src(f)}" alt="" loading="lazy">` : '<span class="bk-pic">الصورة لسه مترفعتش</span>') + (m.kind === 'video' ? '<i class="bk-play big" aria-hidden="true"></i>' : '');
  }
  function card(p) {
    const { sup, mine, ai, all } = split(p.media); p.media = all;
    const cost = BK.nocost ? '' : p.cost == null ? '<span class="neg">من غير سعر</span>' : `التكلفة <b>${p.cost_min < p.cost ? num(p.cost_min) + ' – ' : ''}${egp(p.cost)}</b>`;
    const name = [p.name, p.name_edited ? '' : p.variant].filter(Boolean).join(' — ');
    const mark = (s, t) => `<button type="button" data-mark="${s}" class="${p.status === s ? 'on' : ''}" aria-pressed="${p.status === s}">${t}</button>`;
    const cm = p.comments || [];
    const flag = cm.length ? `<button type="button" class="bk-flag-b" data-cmt title="${esc(cm.map((c) => `${c.by_name || ''}: ${c.text}`).join('\n'))}">💬 ${cm.length > 1 ? `<b>${num(cm.length)}</b> ` : ''}<span translate="no">${esc(cm[0].text)}</span></button>`
      : '<button type="button" class="bk-cmt-add" data-cmt aria-label="ضيف كومنت" title="ضيف كومنت">💬</button>';
    return `<article class="bk-card${cm.length ? ' bk-flag' : ''}" data-id="${p.id}">${flag}
      <button type="button" class="bk-stage" data-i="0"${p.media.length ? ' aria-label="كبّر"' : ' disabled'}>${stage(p.media[0])}</button>
      <div class="bk-part">📦 صور وفيديوهات المنتج <small>${num(sup.length)}</small></div>${strip(sup)}
      ${mineBox(p, mine, sup.length)}
      ${ai.length ? `<div class="bk-mine bk-ai"><div class="bk-mine-h"><span>🤖 مونتاج كلود <small>${num(ai.length)}</small></span></div>${strip(ai, sup.length + mine.length)}</div>` : ''}
      <div data-mg>${montageRow(p)}</div>
      <button type="button" class="bk-open">
        <span class="bk-body">
          <span class="bk-name${p.no_name ? ' off' : ''}"${p.no_name ? '' : ' translate="no"'}>${p.no_name ? 'محتاج اسم' : esc(name)}</span>
          <span class="bk-cost">${cost}</span>${p.final_price ? `<span class="bk-cost">💵 السعر <b>${egp(p.final_price)}</b></span>` : ''}${p.sell_price ? `<span class="bk-cost muted">المقترح ${egp(p.sell_price)}</span>` : ''}
          ${p.done_at ? `<span class="bk-meta pos">✔️ <span translate="no">${esc(p.done_by)}</span>${p.category ? ` · <span translate="no">${esc(p.category)}</span>` : ''}</span>` : ''}
          <span class="bk-meta">${p.carton ? `الكرتونة ${num(p.carton)} · ` : ''}${num(p.images)} صورة${p.videos ? ` · ${num(p.videos)} فيديو` : ''}</span>
          <span class="bk-meta">${esc((p.last_seen || '').slice(0, 10))} · رقم ${p.ref}${p.posts_n > 1 ? ` · اتكرر ${num(p.posts_n)} مرات` : ''}</span>
        </span>
      </button>
      ${p.result ? resultHtml(p.result) : p.moved ? '<div class="bk-res">🚀 اتنقل لمنتجات الإعلانات</div>' : `${!STAFF && p.status === 'yes' ? '<button type="button" class="btn primary bk-draft" data-draft>📝 ابعته درافت للرئيسية</button>' : ''}<div class="bk-acts">${mark('yes', '✅ هنجربه')}${mark('later', '⏳ بعدين')}${mark('no', '❌ لأ')}${mark('wrong', '⚠️ غلط')}</div>`}
    </article>`;
  }
  function render() {
    $$('#bkTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.v === BK.tab); $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    $('#bkSub').textContent = BK.bank ? `${num(BK.bank)} منتج · ${num(BK.done)} بياناته كملت` : 'كتالوج المورد للفرز — مفيش حاجة هنا بتتنشر غير لما تنقلها بنفسك';
    const cat = $('#bkFilters').cat, was = cat.value;
    cat.innerHTML = '<option value="">كل التصنيفات</option>' + BK.cats.map((c) => `<option value="${esc(c)}" translate="no">${esc(c)}</option>`).join('');
    cat.value = BK.cats.includes(was) ? was : '';
    $('#bkCats').innerHTML = BK.cats.map((c) => `<option value="${esc(c)}"></option>`).join('');
    const shown = BK.cats.filter((c) => BK.catN[c] || c === cat.value), all = Object.values(BK.catN).reduce((x, y) => x + y, 0);
    $('#bkChips').innerHTML = shown.length ? `<button type="button" data-cat="" class="${cat.value ? '' : 'on'}">الكل <small>${num(all)}</small></button>` + shown.map((c) => `<button type="button" data-cat="${esc(c)}" class="${c === cat.value ? 'on' : ''}"><span translate="no">${esc(c)}</span> <small>${num(BK.catN[c] || 0)}</small></button>`).join('') : '';
    const filtered = [...query().keys()].some((k) => !['tab', 'offset', 'sort'].includes(k));
    freeIn($('#bkList')); hov = null;
    $('#bkList').innerHTML = BK.rows.map(card).join('') || `<div class="empty">${!BK.bank ? (STAFF ? 'البنك فاضي' : 'البنك فاضي — دوس «ارفع فولدر الكتالوج» واختار الفولدر من جهازك') : filtered ? 'مفيش منتجات بالفلتر ده' : 'مفيش منتجات هنا'}</div>`;
    watch($('#bkList'));
    foot();
  }
  // ═════ 🔗 اقتراحات الدمج: نفس المنتج نازل أكتر من مرة بنفس الصور أو الفيديوهات (السيرفر: src/jobs/dups.js) ═════
  const DP = { v: 'sure', offset: 0, groups: [], at: 0 };
  const WHY = { names: 'نفس الصور بس ليهم اسمين مختلفين', part: 'جزء بس من الصور مشترك — ممكن يبقوا لونين أو مقاسين', near: 'الصور شبه بعض مش نفسها — ممكن لون تاني', wide: 'الصورة المشتركة نازلة مع منتجات كتير' };
  const DF = [['name', 'الاسم'], ['cost', 'التكلفة'], ['sell_price', 'سعر البيع المقترح'], ['final_price', 'السعر النهائي']];
  async function loadDups() {
    const n = ++BK.seq; stopPoster();
    const r = await api('/bank/dups?' + new URLSearchParams({ v: DP.v, offset: DP.offset }));
    if (n !== BK.seq) return;
    const all = r.n.sure + r.n.maybe;
    if (r.offset && r.offset >= r.total) { DP.offset = Math.max(0, r.offset - r.page); return loadDups(); }
    Object.assign(DP, { groups: r.groups || [], total: r.total, page: r.page, at: Date.now() });
    if (!BK.tabs) BK.tabs = {}; BK.tabs.dups = all;
    $$('#bkTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.v === 'dups'); if (BK.tabs[b.dataset.v] != null) $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    { const bar = $('#bkTabs'), on = $('.on', bar); if (on && bar.scrollWidth > bar.clientWidth) on.scrollIntoView({ inline: 'center', block: 'nearest' }); } // الموبايل: التاب المفتوح يبقى باين
    const g = r.progress, left = g.total - g.done, shown = r.log || r.groups;
    $('#bkDups').innerHTML = `<div class="dp-top"><p class="muted">منتجات نازلة أكتر من مرة بنفس الصور أو الفيديوهات. مفيش حاجة بتتدمج غير لما تدوس، وأي دمج يرجع من «اللي قررته».</p>
        <div id="dpProg">${progHtml(g, left)}</div>
        <div class="seg" id="dpTabs">${[['sure', '✅ متطابق'], ['maybe', '👀 محتاج عينك'], ['done', '🗂 اللي قررته']].map(([v, t]) => `<button type="button" data-dv="${v}" class="${v === r.v ? 'on' : ''}">${t} <small>${num(r.n[v])}</small></button>`).join('')}</div></div>
      ${r.log ? r.log.map(logHtml).join('') : r.groups.map(groupHtml).join('')}
      ${shown.length ? `<div class="bk-foot"><button type="button" class="btn" data-dgo="-1"${r.offset ? '' : ' disabled'}>السابق</button><span class="muted">${num(r.offset + 1)} – ${num(r.offset + shown.length)} من ${num(r.total)}</span><button type="button" class="btn" data-dgo="1"${r.offset + shown.length < r.total ? '' : ' disabled'}>التالي</button></div>`
        : `<div class="empty">${r.v === 'done' ? 'لسه مقررتش حاجة' : left ? 'لسه بيراجع الصور والفيديوهات — الاقتراحات هتظهر هنا أول بأول' : 'مفيش اقتراحات هنا'}</div>`}`;
    watch($('#bkDups')); remember();
  }
  const progHtml = (g, left) => (left > 0 ? `<div class="bk-up"><div class="bk-up-row"><b>${g.online ? '🔍 بيراجع الصور والفيديوهات' : '⚠️ سيرفر المونتاج مش بيرد — المراجعة بالشكل واقفة'}</b><span class="muted">${num(g.done)} من ${num(g.total)}</span></div><div class="bk-track"><i style="width:${100 * g.done / g.total}%"></i></div><small class="muted">${g.online ? 'بيشتغل لوحده في وقت فراغ سيرفر المونتاج — تقدر تقفل الصفحة' : 'اللي ظاهر دلوقتي الملفات المتطابقة بالحرف بس، والباقي هيكمّل لوحده لما السيرفر يرجع'}</small></div>`
    : g.total ? `<p class="muted">✔️ اتراجع ${num(g.total)} صورة وفيديو${g.bad ? ` · ${num(g.bad)} ملف متقراش` : ''}</p>` : '');
  function logHtml(l) {
    const one = (x) => `<b translate="no">${esc(x.name || 'من غير اسم')}</b> <small class="muted">رقم ${x.ref}</small>`;
    return `<div class="dp-log" data-log="${l.id}"><div>${l.kind === 'merge' ? `🔗 ${l.keep ? one(l.keep) : ''} <span>اتدمج فيه</span> ` : '❌ <span>مش نفس المنتج</span>: '}${l.items.map(one).join(' · ')}<small class="muted"> · ${when(l.at)}</small></div><button type="button" class="btn small" data-dundo>↩️ رجّع</button></div>`;
  }
  const dval = (x, f) => (f === 'name' ? x.name : x[f]);
  function choices(g, on) { // الخانات اللي فيها أكتر من قيمة بين المتعلّم عليهم
    return DF.map(([f, t]) => { const l = []; for (const x of g.items) if (on.has(x.id) && dval(x, f) != null && dval(x, f) !== '' && !l.some((y) => String(dval(y, f)).trim() === String(dval(x, f)).trim())) l.push(x); return { f, t, l }; }).filter((c) => c.l.length > 1);
  }
  const picksHtml = (g, on, was = {}) => choices(g, on).map(({ f, t, l }) => `<label>${t} — اختار<select data-pick="${f}"><option value="">— اختار —</option>${l.map((x) => `<option value="${x.id}" translate="no"${String(was[f]) === String(x.id) ? ' selected' : ''}>${f === 'name' ? esc(x.name) : egp(x[f])}</option>`).join('')}</select></label>`).join('');
  function groupHtml(g, i) {
    const h = [g.hits.image && `${num(g.hits.image)} صورة`, g.hits.video && `${num(g.hits.video)} فيديو`].filter(Boolean).join(' و');
    return `<section class="dp-g" data-g="${i}"><div class="dp-h"><b>${g.sure ? '✅ متطابق' : '👀 محتاج عينك'}</b> <span class="muted">${h ? `${h} مشتركين (بإطار أخضر)` : ''}${g.why.map((w) => ` · ${WHY[w]}`).join('')}</span></div>
      <div class="dp-items">${g.items.map((x, k) => `<article class="dp-i" data-item="${x.id}">
        <label class="dp-in"><input type="checkbox" data-in checked> رقم ${x.ref}</label>
        <button type="button" class="bk-stage" data-dm="0"${x.media.length ? '' : ' disabled'} aria-label="كبّر">${stage(x.media[0])}</button>
        <div class="bk-strip">${x.media.slice(0, 5).map((m, j) => `<button type="button" data-dm="${j}" class="${m.hit ? 'hit' : ''}" aria-label="${label(m, j)}">${thumb(m, j)}</button>`).join('')}</div>
        <div class="dp-b"><span class="bk-name${x.name ? '' : ' off'}"${x.name ? ' translate="no"' : ''}>${x.name ? esc(x.name) : 'من غير اسم'}</span>
          <span class="bk-cost">${x.cost == null ? '<span class="neg">من غير سعر</span>' : `التكلفة <b>${egp(x.cost)}</b>`}</span>
          <span class="bk-meta">${x.moved ? '🚀 اتنقل' : NAMES[x.status]} · ${num(x.media.length)} ملف · <span class="dp-d">${esc((x.last_seen || '').slice(0, 10))}</span></span></div>
        <label class="dp-keep"><input type="radio" name="dpk${i}" data-keep${k ? '' : ' checked'}> الأساسي</label></article>`).join('')}</div>
      <div class="dp-f"><div class="dp-picks">${picksHtml(g, new Set(g.items.map((x) => x.id)))}</div><div class="actions"><button type="button" class="btn primary" data-dmerge>✅ ادمج</button><button type="button" class="btn" data-dno>❌ مش نفس المنتج</button></div></div></section>`;
  }
  $('#bkDups').addEventListener('change', (e) => {
    const s = e.target.closest('.dp-g'); if (!s || e.target.matches('select')) return;
    const on = $$('[data-in]:checked', s).map((x) => x.closest('[data-item]'));
    $$('[data-item]', s).forEach((x) => { const y = on.includes(x), k = $('[data-keep]', x); x.classList.toggle('off', !y); k.disabled = !y; if (!y) k.checked = false; });
    if (!$('[data-keep]:checked', s) && on[0]) $('[data-keep]', on[0]).checked = true;
    if (e.target.matches('[data-in]')) $('.dp-picks', s).innerHTML = picksHtml(DP.groups[s.dataset.g], new Set(on.map((x) => Number(x.dataset.item))), Object.fromEntries($$('[data-pick]', s).map((x) => [x.dataset.pick, x.value])));
    $('[data-dmerge]', s).disabled = on.length < 2;
  });
  $('#bkDups').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dv) { DP.v = b.dataset.dv; DP.offset = 0; loadDups().catch(fail); return; }
    if (b.dataset.dgo) { DP.offset = Math.max(0, DP.offset + Number(b.dataset.dgo) * DP.page); loadDups().then(() => window.scrollTo({ top: 0 })).catch(fail); return; }
    if ('dundo' in b.dataset) { act(b, async () => { const r = await api(`/bank/dups/${b.closest('[data-log]').dataset.log}/undo`, { body: {} }); await loadDups(); return r; }); return; }
    const s = b.closest('.dp-g'), g = s && DP.groups[s.dataset.g]; if (!g) return;
    if (b.dataset.dm) { const x = g.items.find((y) => y.id === Number(b.closest('[data-item]').dataset.item)); openBox(x.media, Number(b.dataset.dm), x.name || `رقم ${x.ref}`, true); return; }
    if ('dno' in b.dataset) { act(b, async () => { const r = await api('/bank/dups/no', { body: { ids: g.items.map((x) => x.id) } }); await loadDups(); return r; }); return; }
    if ('dmerge' in b.dataset) {
      const ids = [], not = []; $$('[data-item]', s).forEach((x) => ($('[data-in]', x).checked ? ids : not).push(Number(x.dataset.item)));
      const empty = $$('[data-pick]', s).find((x) => !x.value);
      if (empty) { toast(`اختار ${DF.find(([f]) => f === empty.dataset.pick)[1]} الأول`, true); empty.focus(); return; }
      act(b, async () => { const r = await api('/bank/dups/merge', { body: { ids, not, keep: Number($('[data-keep]:checked', s).closest('[data-item]').dataset.item), pick: Object.fromEntries($$('[data-pick]', s).map((x) => [x.dataset.pick, Number(x.value)])) } }); await loadDups(); return r; });
    }
  });
  // التقدم بيتحدث لوحده، والقايمة بتتحدث بس لو لسه فاضية (علشان الاختيارات متضيعش)
  setInterval(async () => {
    if (STAFF || document.hidden || curTab !== 'bank' || BK.tab !== 'dups' || DP.v === 'done' || Date.now() - DP.at < 14000) return;
    DP.at = Date.now();
    try { if (!DP.groups.length) return await loadDups(); const { progress: g } = await api('/bank/dups?v=done'); if ($('#dpProg')) $('#dpProg').innerHTML = progHtml(g, g.total - g.done); } catch { /* المرة الجاية */ }
  }, 5000);
  function foot() {
    const n = BK.rows.length;
    $('#bkFoot').classList.toggle('hidden', !n);
    $('#bkPos').textContent = `${num(BK.offset + 1)} – ${num(BK.offset + n)} من ${num(BK.total)}`;
    $('#bkPrev').disabled = !BK.offset;
    $('#bkNext').disabled = BK.offset + n >= BK.total;
    $('#bkRest').classList.toggle('hidden', STAFF || BK.tab !== 'new');
    $('#bkRest').textContent = `❌ الباقي في الصفحة لأ (${num(n)})`;
  }
  // اللي اتفرز بيخرج من الصفحة من غير إعادة تحميل (علشان الكروت متتنططش)
  // ═════ تراجع: بعد أي فرز بيظهر شريط «↩️ تراجع» كام ثانية يرجّع العلامة اللي كانت ═════
  const NAMES = { new: 'لسه', yes: '✅ هنجربه', later: '⏳ بعدين', no: '❌ لأ', wrong: '⚠️ غلط' };
  document.body.insertAdjacentHTML('beforeend', '<div id="bkUndo" class="bk-undo" role="status" hidden><span id="bkUndoT"></span><button type="button" class="btn small" id="bkUndoB">↩️ تراجع</button><button type="button" class="icon-btn" id="bkUndoX" aria-label="قفل">✕</button></div>');
  let undo = null, undoT;
  const hideUndo = () => { clearTimeout(undoT); $('#bkUndo').hidden = true; undo = null; };
  function offerUndo(before, status) {
    const ids = Object.keys(before);
    if (!ids.length) return;
    undo = before;
    $('#bkUndoT').textContent = ids.length === 1 ? `اتنقل لـ «${NAMES[status]}»` : `${num(ids.length)} منتج اتنقلوا لـ «${NAMES[status]}»`;
    $('#bkUndo').hidden = false;
    clearTimeout(undoT); undoT = setTimeout(hideUndo, 10000);
  }
  $('#bkUndoX').addEventListener('click', hideUndo);
  $('#bkUndoB').addEventListener('click', (e) => act(e.currentTarget, async () => {
    const before = undo; if (!before) return;
    const by = {};
    for (const [id, st] of Object.entries(before)) (by[st] ||= []).push(Number(id));
    for (const [st, ids] of Object.entries(by)) await api('/bank/status', { body: { ids, status: st } });
    hideUndo(); await load(); toast('↩️ رجع زي ما كان');
  }));

  async function mark(ids, status) {
    const before = {};
    for (const id of ids.map(Number)) {
      const r = BK.rows.find((x) => x.id === id) || (BK.cur?.id === id ? BK.cur : null);
      if (r && r.status !== status) before[id] = r.status;
    }
    await api('/bank/status', { body: { ids, status } });
    offerUndo(before, status);
    if (BK.cur && before[BK.cur.id]) BK.cur.status = status;
    const set = new Set(ids.map(Number));
    const gone = BK.rows.filter((r) => set.has(r.id) && r.status !== status);
    BK.rows = BK.rows.filter((r) => !gone.includes(r));
    BK.total -= gone.length; BK.tabs[BK.tab] -= gone.length; BK.tabs[status] += gone.length;
    if (!BK.rows.length) { await load(); window.scrollTo({ top: 0 }); return; }
    for (const r of gone) $(`.bk-card[data-id="${r.id}"]`)?.remove();
    $$('#bkTabs button').forEach((b) => { $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    foot();
  }
  // المونتاج بيبدأ من زراره بس (الكارت أو جوه التفاصيل) — «هنجربه» بتعلّم المنتج من غير ما تسأل
  async function startMontage(p, again) {
    const pick = await askMontage(p, await api('/montage'), again);
    return pick ? api(`/bank/${p.id}/montage`, { body: pick }) : null;
  }
  function reviewAi(p) { // الفيديوهات الجديدة اللي كلود منتجها ومستنية رأيك بس
    const l = split(p.media).ai.filter((m) => m.review);
    if (l.length) openBox(l, 0, `${p.no_name ? '' : p.name + ' — '}🤖 مونتاج كلود`, p.moved);
  }
  const go = (o) => { BK.offset = Math.max(0, o); load().then(() => window.scrollTo({ top: 0 })).catch(fail); };
  const reset = () => { BK.offset = 0; load().catch(fail); };
  $('#bkChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('#bkFilters').cat.value = b.dataset.cat; reset(); });
  NARROW.addEventListener('change', () => { if (BK.rows && BK.tabs) render(); });
  $('#bkTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { BK.tab = b.dataset.v; DP.offset = 0; reset(); } });
  let typing;
  $('#bkFilters').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(reset, 300); });
  $('#bkFilters').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(typing); reset(); });
  $('#bkPrev').addEventListener('click', () => go(BK.offset - BK.page));
  $('#bkNext').addEventListener('click', () => go(BK.offset + BK.rows.length));
  $('#bkRest').addEventListener('click', async (e) => {
    const btn = e.currentTarget, ids = BK.rows.map((r) => r.id);
    if (await uiConfirm(`${num(ids.length)} منتج هيتنقلوا لتاب «لأ» — تقدر ترجّع أي واحد من هناك.`, { title: 'الباقي كله لأ؟', ok: 'أيوه، كلهم لأ' })) act(btn, () => mark(ids, 'no'));
  });
  $('#bkList').addEventListener('click', (e) => {
    const c = e.target.closest('.bk-card'); if (!c) return;
    const m = e.target.closest('[data-mark]');
    if (e.target.closest('[data-add]')) { BK.addFor = Number(c.dataset.id); $('#bkCardF').click(); return; }
    if (e.target.closest('[data-review]')) { reviewAi(BK.rows.find((r) => r.id === Number(c.dataset.id))); return; }
    const mg = e.target.closest('[data-montage]');
    if (mg) {
      act(mg, async () => {
        const r = await startMontage(BK.rows.find((x) => x.id === Number(c.dataset.id)), !!mg.dataset.montage);
        if (r) await load();
        return r;
      });
      return;
    }
    const dr = e.target.closest('[data-draft]');
    if (dr) { act(dr, async () => { await askDraft(BK.rows.find((r) => r.id === Number(c.dataset.id)), await api('/montage')); }); return; }
    if (m) act(m, () => mark([Number(c.dataset.id)], m.dataset.mark));
    else if (e.target.closest('[data-cmt]')) openItem(Number(c.dataset.id), true).catch(fail);
    else if (e.target.closest('.bk-open')) openItem(Number(c.dataset.id)).catch(fail);
    else {
      const t = e.target.closest('[data-i]'), p = BK.rows.find((r) => r.id === Number(c.dataset.id));
      if (t && p) { const i = Number(t.dataset.i); rest(c); openPart(p, i); }
    }
  });
  // الماوس على صورة صغيرة ← تظهر في الكارت، وعلى فيديو ← يشتغل من غير صوت. لما الماوس يخرج من الكارت يرجع الغلاف
  let hov = null, hovT;
  function rest(c) {
    clearTimeout(hovT);
    const p = BK.rows.find((r) => r.id === Number(c.dataset.id)), st = $('.bk-stage', c);
    if (p && st && (st.dataset.i !== '0' || $('video', st))) { freeIn(st); st.innerHTML = stage(p.media[0]); st.dataset.i = 0; }
    $$('.bk-strip .on', c).forEach((x) => x.classList.remove('on'));
    if (hov?.c === c) hov = null;
  }
  $('#bkList').addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest('.bk-card');
    if (hov && hov.c !== c) rest(hov.c);
    const t = c && e.target.closest('[data-i]:not([data-more])');
    if (!t) return;
    const i = Number(t.dataset.i);
    if (hov && hov.c === c && hov.i === i) return;
    clearTimeout(hovT);
    hovT = setTimeout(() => {
      const p = BK.rows.find((r) => r.id === Number(c.dataset.id)), st = $('.bk-stage', c);
      if (!p?.media[i]) return;
      hov = { c, i };
      freeIn(st); st.innerHTML = stage(p.media[i], true); st.dataset.i = i;
      $$('.bk-strip button', c).forEach((x) => x.classList.toggle('on', x.dataset.i === String(i)));
    }, 90);
  });
  $('#bkList').addEventListener('pointerleave', () => { clearTimeout(hovT); if (hov) rest(hov.c); });

  // ═════ العرض الكبير: الفيديو بيشتغل على طول بالصوت، والتنقل بالأسهم ═════
  document.body.insertAdjacentHTML('beforeend', `<dialog id="bkBox" class="bk-box"><div class="bk-box-top"><b id="bkBoxT" translate="no"></b><span id="bkBoxN"></span><button type="button" class="btn small primary" id="bkBoxOk" hidden>✅ موافق</button><button type="button" class="btn small danger" id="bkBoxNo" hidden>❌ ارفض</button><button type="button" class="btn small danger" id="bkBoxD" hidden>🗑 امسح</button><button type="button" class="icon-btn" id="bkBoxX" aria-label="قفل">✕</button></div>
    <div class="bk-box-main"><button type="button" class="bk-arrow" id="bkBoxP" aria-label="السابق">›</button><div id="bkBoxM"></div><button type="button" class="bk-arrow" id="bkBoxF" aria-label="التالي">‹</button></div>
    <div class="bk-box-strip" id="bkBoxS"></div></dialog>`);
  const box = $('#bkBox'), BX = { media: [], i: 0 };
  function showBox(i) {
    const n = BX.media.length, m = BX.media[BX.i = (i + n) % n], out = $('#bkBoxM');
    $('#bkBoxN').textContent = `${num(BX.i + 1)} من ${num(n)}`;
    $('#bkBoxOk').hidden = $('#bkBoxNo').hidden = STAFF || !m.review;
    $('#bkBoxD').hidden = m.review || !(m.own && !BX.moved); // الموظف بيمسح اللي هو ضافه بس
    for (const b of [$('#bkBoxP'), $('#bkBoxF')]) b.classList.toggle('hidden', n < 2);
    $$('button', $('#bkBoxS')).forEach((b, k) => { b.classList.toggle('on', k === BX.i); if (k === BX.i) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
    if (m.kind === 'video' && m.file) {
      out.innerHTML = `<video src="${src(m.file)}"${m.thumb ? ` poster="${src(m.thumb)}"` : ''} controls autoplay playsinline></video>`;
      const v = $('video', out);
      v.addEventListener('error', () => { if (v.isConnected) out.innerHTML = `<p>المتصفح مش قادر يشغّل الفيديو ده — <a href="${src(m.file)}" download>نزّله</a></p>`; });
      v.play().catch((e) => { if (e.name === 'NotAllowedError') { v.muted = true; v.play().catch(() => {}); } }); // المتصفح منع الصوت
    } else {
      const f = m.kind === 'image' && m.file ? m.file : m.thumb;
      out.innerHTML = (f ? `<img src="${src(f)}" alt="">` : '') + (m.file ? '' : `<p>${m.kind === 'video' ? 'الفيديو لسه مترفعش' : 'الصورة لسه مترفعتش'}</p>`);
    }
  }
  function openBox(media, i, title, moved) {
    if (!media.length) return;
    BX.media = media; BX.moved = !!moved; BX.title = title;
    $('#bkBoxT').textContent = title || '';
    $('#bkBoxS').innerHTML = media.length > 1 ? media.map((m, k) => `<button type="button" data-i="${k}" aria-label="${label(m, k)}">${thumb(m, k)}</button>`).join('') : '';
    watch($('#bkBoxS'));
    if (!box.open) box.showModal();
    showBox(i);
  }
  box.addEventListener('close', () => { $('#bkBoxM').innerHTML = ''; $('#bkBoxS').innerHTML = ''; });
  // مسح صورة/فيديو من العرض الكبير (من الكارت أو من التفاصيل)
  async function delMine(id) {
    const sure = typeof uiConfirm === 'function' ? uiConfirm('الصورة أو الفيديو ده هيتمسح من المنتج.', { title: 'تمسحه؟', ok: 'امسح' }) : confirm('الصورة أو الفيديو ده هيتمسح من المنتج. تمسحه؟');
    if (!await sure) return false;
    await api('/bank/media/' + id, { method: 'DELETE' });
    toast('اتمسح 🗑');
    load().catch(() => {});
    if (dlg.open && BK.cur) await refresh();
    return true;
  }
  $('#bkBoxD').addEventListener('click', (e) => act(e.currentTarget, async () => {
    const m = BX.media[BX.i];
    if (!m || !await delMine(m.id)) return;
    const rest = BX.media.filter((x) => x.id !== m.id);
    if (!rest.length) return box.close();
    openBox(rest, Math.min(BX.i, rest.length - 1), BX.title, BX.moved);
  }));
  // موافقة المونتاج: بعد كل قرار يروح للفيديو اللي بعده المستني
  const judge = (ok) => (e) => act(e.currentTarget, async () => {
    const m = BX.media[BX.i];
    const r = await api(`/bank/media/${m.id}/${ok ? 'approve' : 'reject'}`, { body: {} });
    m.review = 0;
    const left = ok ? BX.media : BX.media.filter((x) => x.id !== m.id), nx = left.findIndex((x) => x.review);
    await load();
    if (dlg.open && BK.cur) await refresh();
    if (nx < 0) box.close(); else openBox(left, nx, BX.title, BX.moved);
    return r;
  });
  $('#bkBoxOk').addEventListener('click', judge(true));
  $('#bkBoxNo').addEventListener('click', judge(false));
  // السحب بالصباع يقلب (زي نافذة الكريتف). من غير شريط التحكم في الفيديو تحت، ومن غير لمستين (زوم)
  let sw = null;
  const main = $('.bk-box-main', box);
  main.addEventListener('touchstart', (e) => {
    const t = e.touches[0], v = e.target.closest('video');
    sw = e.touches.length > 1 || (v && t.clientY > v.getBoundingClientRect().bottom - 70) ? null : { x: t.clientX, y: t.clientY };
  }, { passive: true });
  main.addEventListener('touchend', (e) => {
    if (!sw || BX.media.length < 2) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y; sw = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) showBox(BX.i + ((dx > 0) === (document.documentElement.dir === 'rtl') ? 1 : -1));
  });
  main.addEventListener('touchcancel', () => { sw = null; });
  box.addEventListener('click', (e) => {
    if (e.target.closest('#bkBoxD, #bkBoxOk, #bkBoxNo')) return;
    const t = e.target.closest('[data-i]');
    if (t) showBox(Number(t.dataset.i));
    else if (e.target.closest('#bkBoxP')) showBox(BX.i - 1);
    else if (e.target.closest('#bkBoxF')) showBox(BX.i + 1);
    else if (!onMedia(e)) box.close(); // أي حتة سودة بره الصورة بتقفل
  });
  // الصورة بتتكبّر بـ object-fit: contain، فالحتة السودة حواليها جزء من <img> — نحسب مكان الصورة نفسها
  function onMedia(e) {
    const t = e.target;
    if (t.matches('video, p, a') || t.closest('p')) return true;
    if (!t.matches('img') || !t.naturalWidth) return false;
    const r = t.getBoundingClientRect(), k = Math.min(r.width / t.naturalWidth, r.height / t.naturalHeight);
    const w = t.naturalWidth * k, h = t.naturalHeight * k, x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2;
    return e.clientX >= x && e.clientX <= x + w && e.clientY >= y && e.clientY <= y + h;
  }
  // الأسهم شغالة من الكيبورد حتى لو الفوكس راح بره (بعد الضغط على الصورة مثلًا)
  document.addEventListener('keydown', (e) => {
    if (!box.open || e.altKey || e.ctrlKey || e.metaKey) return;
    const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    if (!step || BX.media.length < 2) return;
    e.preventDefault(); e.stopPropagation();
    showBox(BX.i + (document.documentElement.dir === 'ltr' ? -step : step));
  }, true);

  // ═════ تفاصيل المنتج: الصور والبيانات والنقل ═════
  const dlg = $('#bankDialog'), form = $('#bankForm'), el = form.elements;
  const DATA = ['name', 'category', 'sell_price', ...(STAFF ? [] : ['final_price']), 'sizes', 'colors', 'description', 'creative_notes', 'note'];
  let dirty = false;
  const big = (m, play) => `<button type="button" class="bk-stage" aria-label="كبّر">${stage(m, play || m.kind === 'image')}</button>`;
  // الكومنتات: المفتوح فوق بزرار «✅ اتحل»، والمحلول مطوي تحت
  const when = (t) => (t ? new Date(t.includes('T') ? t : t.replace(' ', 'T') + 'Z').toLocaleString(HX_LOCALE, { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  function cmtsHtml(list) {
    const open = list.filter((c) => !c.resolved_at), done = list.filter((c) => c.resolved_at);
    const one = (c) => `<li class="${c.resolved_at ? 'done' : ''}"><p translate="no">${esc(c.text)}</p><small class="muted"><span translate="no">${esc(c.by_name || '')}</span> · ${when(c.created_at)}${c.resolved_at ? ` · ✅ حلّه <span translate="no">${esc(c.resolved_by || '')}</span>` : ''}</small>${c.resolved_at ? '' : `<button type="button" class="btn small" data-resolve="${c.id}">✅ اتحل</button>`}</li>`;
    return `<div class="bk-cmts${open.length ? ' on' : ''}" id="bkCmts"><b class="bk-sec">💬 الكومنتات${open.length ? ` <small>${num(open.length)} مفتوح</small>` : ''}</b>
      ${open.length ? `<ul>${open.map(one).join('')}</ul>` : ''}
      <div class="bk-cmt-new"><textarea id="bkCmtT" rows="2" placeholder="مثلًا: ناقص تفاصيل عن الخامة والمقاسات"></textarea><button type="button" class="btn small" id="bkCmtGo">💬 ضيف كومنت</button></div>
      ${done.length ? `<details><summary class="muted">اتحل (${num(done.length)})</summary><ul>${done.map(one).join('')}</ul></details>` : ''}</div>`;
  }
  async function openItem(id, toCmt) {
    const p = await api('/bank/' + id);
    const { sup, mine, ai, all } = split(p.media); p.media = all;
    BK.cur = p; BK.big = 0; dirty = false;
    $('#bkTitle').textContent = p.name; $('#bkErr').textContent = '';
    $('#bkInfo').innerHTML = `<div id="bkBig">${p.media.length ? big(p.media[0]) : ''}</div>
      ${p.media.length ? `<b class="bk-sec">📦 صور وفيديوهات المنتج (${num(sup.length)})</b><div class="bk-thumbs">${p.media.map((m, i) => `${i === sup.length && mine.length ? `</div><b class="bk-sec">📸 إضافاتنا (${num(mine.length)})</b><div class="bk-thumbs">` : ''}${i === sup.length + mine.length && ai.length ? `</div><b class="bk-sec">🤖 مونتاج كلود (${num(ai.length)})</b><div class="bk-thumbs">` : ''}<div class="bk-th">
        <button type="button" data-big="${i}" aria-label="${label(m, i)}">${thumb(m, i)}</button>
        ${m.file && !p.moved && !STAFF ? `<label title="يتنقل مع المنتج"><input type="checkbox" data-media="${m.id}" checked></label>` : ''}${m.own && !p.moved ? `<button type="button" class="bk-del" data-del="${m.id}" aria-label="امسح" title="ضافه: ${esc(m.added_by)}">✕</button>` : ''}</div>`).join('')}</div>` : ''}
      ${p.moved ? '' : '<button type="button" class="btn small" id="bkAddM">＋ ضيف صور أو فيديوهات</button><input type="file" id="bkAddF" class="hidden" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov,.mp4"><span class="muted" id="bkAddS"></span>'}
      <div id="bkMg">${montageRow(p, true)}</div>
      ${cmtsHtml(p.comments || [])}
      ${p.nocost ? '' : `<div class="bk-prices">${p.prices.length ? `<b>أسعار المورد</b>${p.prices.map((x) => `<div><span translate="no">${esc(x.line || x.basis)}</span><b>${egp(x.price)}</b></div>`).join('')}` : 'المورد مكتبش سعر في البوست'}</div>`}
      ${p.posts.some((x) => x.text) ? `<details class="bk-posts"><summary>بوستات المورد (${num(p.posts_n)})</summary><div translate="no">${p.posts.map((x) => `<b>${esc(x.date.slice(0, 10))}</b><pre>${esc(x.text || '—')}</pre>`).join('')}</div></details>` : ''}
      ${p.done_at ? `<p class="muted">✔️ بياناته كملت — <span translate="no">${esc(p.done_by)}</span></p>` : ''}
      ${p.result ? resultHtml(p.result) : p.moved ? '<p class="muted">🚀 اتنقل لمنتجات الإعلانات</p>' : ''}`;
    watch($('#bkInfo'));
    form.reset();
    for (const k of DATA) el[k].value = p[k] ?? '';
    el.name.value = p.no_name ? '' : [p.name, p.name_edited ? '' : p.variant].filter(Boolean).join(' — ');
    for (const s of ['#bkData', '#bkMove', '#bkActs']) $(s)?.classList.toggle('hidden', p.moved);
    if (!STAFF) el.unit_cost.value = p.cost ?? '';
    else $('#bkFinal').innerHTML = p.final_price ? `💵 السعر النهائي: <b>${egp(p.final_price)}</b>` : '💵 السعر النهائي: لسه متحددش';
    profit();
    if (!dlg.open) dlg.showModal();
    $('.dlg-body', dlg).scrollTop = 0;
    if (toCmt) { $('#bkCmts').scrollIntoView({ block: 'center' }); $('#bkCmtT').focus({ preventScroll: true }); }
    if (STAFF) return;
    // السيستم والفرع والهدف من «افتراضيات المنتج». فرع Stores Empire لو مالوش افتراضي: آخر واحد اخترته
    const def = await api('/product-defaults').catch(() => ({}));
    if (BK.cur !== p) return; // اتفتح منتج تاني في النص
    for (const k of ['ad_goal', 'order_system', 'hotan_branch']) if (def[k]) el[k].value = def[k];
    let last = {}; try { last = JSON.parse(localStorage.getItem('bank_last') || '{}'); } catch {}
    const sys = () => { for (const [n, k] of [['se_branch', 'empire'], ['hotan_branch', 'hotan']]) { const on = el.order_system.value === k; el[n].closest('label').classList.toggle('hidden', !on); el[n].disabled = !on; } };
    el.order_system.onchange = sys; sys();
    if (!seBranches) seBranches = await api('/empire/branches').catch(() => null);
    if (el.se_branch.options.length <= 2) for (const b of seBranches || []) el.se_branch.add(new Option(`${b.name} (${b.id})`, String(b.id)));
    if (BK.cur === p && !el.se_branch.value) el.se_branch.value = def.se_branch || last.branch || '';
  }
  function profit() {
    const s = Number(el.final_price?.value || BK.cur?.final_price || el.sell_price.value), raw = STAFF ? BK.cur?.cost : el.unit_cost.value, c = raw === '' || raw == null ? null : Number(raw);
    const out = $('#bkProfit'); out.className = 'bk-profit'; out.hidden = !!BK.cur?.nocost;
    if (!s || c == null) { out.textContent = s ? 'مفيش تكلفة من المورد علشان المكسب يتحسب' : 'اكتب سعر البيع علشان تشوف مكسب القطعة'; return; }
    out.textContent = `مكسب القطعة ${egp(+(s - c).toFixed(2))} — قبل الإعلان والشحن والمرتجع`;
    out.classList.add(s > c ? 'pos' : 'neg');
  }
  const err = (t, x) => { $('#bkErr').textContent = '⚠️ ' + t; x?.focus(); };
  form.addEventListener('input', (e) => {
    $('#bkErr').textContent = '';
    if (DATA.includes(e.target.name)) dirty = true;
    if (['sell_price', 'final_price', 'unit_cost'].includes(e.target.name)) profit();
  });
  async function save(extra = {}) {
    const body = { ...Object.fromEntries(DATA.map((k) => [k, el[k].value])), ...extra };
    if (!body.name.trim()) delete body.name; // منتج من غير اسم: يتحفظ الباقي
    dirty = false;
    try { return await api('/bank/' + BK.cur.id, { method: 'PUT', body }); } catch (e) { dirty = true; throw e; }
  }
  $('#bkSave').addEventListener('click', (e) => act(e.currentTarget, async () => { const r = await save(); await load(); return r; }));
  $('#bkDone').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!el.name.value.trim()) return err('اكتب اسم المنتج', el.name);
    b.disabled = true;
    try {
      const id = BK.cur.id, at = Math.max(0, BK.rows.findIndex((r) => r.id === id));
      await save({ done: true }); await load();
      const next = BK.rows[BK.rows[at]?.id === id ? at + 1 : at]; // لو الفلتر شاله من القايمة، اللي بعده أخد مكانه
      if (next && !next.moved) await openItem(next.id);
      else { dlg.close(); toast('✔️ اتحفظ — خلصت منتجات الصفحة دي'); }
    } catch (x) { err(x.message); } finally { b.disabled = false; }
  });
  // اتقفلت النافذة وفيه كلام متحفظش ← يتحفظ لوحده
  dlg.addEventListener('close', () => { $('#bkBig').innerHTML = ''; if (dirty && BK.cur && !BK.cur.moved) save().then(() => { toast('اتحفظ ✅'); return load(); }).catch(fail); });
  // صور وفيديوهات زيادة (من النت مثلًا)
  async function refresh() { // نحدّث الصور بس — اللي اتكتب في الخانات يفضل زي ما هو
    const keep = Object.fromEntries(new FormData(form)), was = dirty, off = new Set($$('[data-media]:not(:checked)', dlg).map((x) => x.dataset.media));
    const top = $('.dlg-body', dlg).scrollTop;
    await openItem(BK.cur.id);
    $('.dlg-body', dlg).scrollTop = top;
    for (const [k, v] of Object.entries(keep)) if (form.elements[k] && !(form.elements[k] instanceof RadioNodeList)) form.elements[k].value = v;
    $$('[data-media]', dlg).forEach((x) => { if (off.has(x.dataset.media)) x.checked = false; });
    dirty = was; profit(); load().catch(() => {});
  }
  // رفع من الكارت نفسه
  $('#bkCardF').addEventListener('change', async (e) => {
    const files = [...e.target.files], id = BK.addFor; e.target.value = '';
    if (!files.length || !id) return;
    const big200 = files.find((f) => f.size > 200 * 1048576);
    if (big200) return fail(new Error(`«${big200.name}» أكبر من 200 ميجا`));
    const b = $(`.bk-card[data-id="${id}"] [data-add]`);
    if (b) { b.disabled = true; b.textContent = `بيرفع ${num(files.length)}…`; }
    const fd = new FormData(); files.forEach((f) => fd.append('file', f));
    try { const r = await api(`/bank/${id}/media`, { body: fd, files }); toast(r.message); }
    catch (x) { fail(x); }
    finally { load().catch(() => {}); }
  });
  $('#bkInfo').addEventListener('change', async (e) => {
    if (e.target.id !== 'bkAddF') return;
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    const big200 = files.find((f) => f.size > 200 * 1048576);
    if (big200) return err(`«${big200.name}» أكبر من 200 ميجا`);
    const fd = new FormData(); files.forEach((f) => fd.append('file', f));
    const b = $('#bkAddM'); b.disabled = true; $('#bkAddS').textContent = `بيرفع ${num(files.length)}…`;
    try { const r = await api(`/bank/${BK.cur.id}/media`, { body: fd, files }); toast(r.message); await refresh(); }
    catch (x) { err(x.message); $('#bkAddS').textContent = ''; b.disabled = false; }
  });
  $('#bkInfo').addEventListener('click', async (e) => {
    if (e.target.closest('#bkAddM')) { $('#bkAddF').click(); return; }
    if (e.target.closest('#bkCmtGo')) {
      const t = $('#bkCmtT').value.trim();
      if (!t) { $('#bkCmtT').focus(); return; }
      await act(e.target.closest('button'), async () => { const r = await api(`/bank/${BK.cur.id}/comments`, { body: { text: t } }); await refresh(); return r; });
      return;
    }
    if (e.target.closest('[data-review]')) { reviewAi(BK.cur); return; }
    const mg = e.target.closest('[data-montage]');
    if (mg) { await act(mg, async () => { const r = await startMontage(BK.cur, !!mg.dataset.montage); if (r) await refresh(); return r; }); return; }
    const rs = e.target.closest('[data-resolve]');
    if (rs) { await act(rs, async () => { const r = await api(`/bank/comments/${rs.dataset.resolve}/resolve`, { body: {} }); await refresh(); return r; }); return; }
    const d = e.target.closest('[data-del]');
    if (d) { try { await delMine(d.dataset.del); } catch (x) { err(x.message); } return; }
    const b = e.target.closest('[data-big]'), i = b ? Number(b.dataset.big) : e.target.closest('#bkBig') ? BK.big : -1;
    if (i < 0 || !BK.cur.media[i]) return;
    $('#bkBig video')?.pause();
    openPart(BK.cur, i);
  });
  $('#bkInfo').addEventListener('pointerover', (e) => {
    const b = e.pointerType === 'mouse' && e.target.closest('[data-big], #bkBig');
    if (!b) return;
    const i = 'big' in b.dataset ? Number(b.dataset.big) : BK.big, m = BK.cur.media[i];
    if (!m || (i === BK.big && (m.kind === 'image' || $('#bkBig video')))) return;
    BK.big = i; $('#bkBig').innerHTML = big(m, true);
  });
  $('#bkActs').addEventListener('click', (e) => { const b = e.target.closest('[data-mark]'); if (b) act(b, async () => { await mark([BK.cur.id], b.dataset.mark); dlg.close(); }); });
  form.addEventListener('submit', (e) => { e.preventDefault(); if (!BK.cur.moved) $('#bkSave').click(); }); // Enter = حفظ
  $('#bkGo')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget, body = Object.fromEntries(new FormData(form));
    body.price = body.final_price || body.sell_price;
    body.media = $$('[data-media]:checked', dlg).map((x) => Number(x.dataset.media));
    if (!body.name.trim()) return err('اكتب اسم المنتج', el.name);
    if (!(Number(body.price) > 0)) return err('اكتب السعر النهائي', el.final_price);
    if (!body.order_system) return err('اختار السيستم اللي أوردراته هتتسجل فيه', el.order_system);
    if (body.order_system === 'hotan' && !body.hotan_branch) return err('اختار فرع HOTAN OPERATION', el.hotan_branch);
    if (body.order_system !== 'hotan' && !body.se_branch) return err('اختار فرع Stores Empire', el.se_branch);
    if (body.unit_cost !== '' && Number(body.price) <= Number(body.unit_cost) && !await uiConfirm('سعر البيع مش أعلى من التكلفة — كل قطعة هتتباع بخسارة.', { title: 'تنقله برضه؟', ok: 'أيوه، انقله' })) return;
    btn.disabled = true;
    try {
      if (dirty) await save();
      const r = await api(`/bank/${BK.cur.id}/move`, { body });
      try { localStorage.setItem('bank_last', JSON.stringify({ branch: body.se_branch || el.se_branch.value })); } catch {}
      dlg.close(); toast(r.message); await load();
    } catch (x) { err(x.message); } finally { btn.disabled = false; }
  });
  if (STAFF) $('#bkFilters').gap.value = 'todo';
  // لو الصفحة اتفتحت على البنك قبل ما الملف ده يحمّل
  if (curTab === 'bank') load().catch(fail);
  if (STAFF) return;

  // ═════ نافذة بداية المونتاج: أنهي فيديوهات، مين يتكلم، والصور ═════
  document.body.insertAdjacentHTML('beforeend', `<dialog id="msDialog" class="dlg bk-dlg"><form method="dialog" class="dlg-form" id="msForm">
    <div class="dlg-head"><h3>🎬 <span id="msName" translate="no"></span></h3><button type="button" class="icon-btn" data-close aria-label="قفل"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="dlg-body">
      <div id="msVidBox"><div class="ms-h"><b>🎬 أنهي فيديوهات يشتغل عليها؟</b><button type="button" class="btn small" data-all="video">الكل / ولا واحد</button></div><div class="ms-grid" id="msVids"></div></div>
      <div class="two"><label>🎙 مين يتكلم؟<select name="voice"><option value="off">من غير تعليق صوتي</option><option value="female">👩 بنت</option><option value="male">👨 ولد</option><option value="mix">👩👨 الاتنين — فيديو وفيديو</option><option value="auto">🤖 كلود يختار</option></select></label><label>كام فيديو يطلع؟<input name="count" type="number" min="1" max="5"></label></div>
      <p class="muted" id="msVoiceN"></p>
      <div class="two"><label>🖼 الصور في الفيديو<select name="pics"><option value="use">صور المنتج</option><option value="gen">✨ ولّد صور جديدة (بيخصم من رصيد Gemini)</option><option value="none">فيديوهات بس</option></select></label><label id="msGenL">كام صورة تتولد؟<input name="gen_n" type="number" min="1" max="4"></label></div>
      <div id="msImgBox"><div class="ms-h"><b id="msImgT"></b><button type="button" class="btn small" data-all="image">الكل / ولا واحدة</button></div><div class="ms-grid" id="msImgs"></div></div>
      <label>ملاحظة لكلود (اختياري)<textarea name="note" rows="2" placeholder="مثلًا: ابدأ بلقطة المنتج وهو شغال، وخلي الكلام أقل"></textarea></label>
      <label class="check"><input type="checkbox" name="def"> خلي الاختيارات دي (الصوت والصور والعدد) هي الافتراضي</label>
    </div>
    <div class="dlg-foot"><p id="msErr" class="form-err"></p><div class="actions"><button type="button" class="btn primary" id="msGo">🎬 ابدأ المونتاج</button></div></div></form></dialog>`);
  const ms = $('#msDialog'), sf = $('#msForm').elements;
  // بترجع { note, opts } أو null (قفل)
  function askMontage(p, s, again) {
    const src2 = p.media.filter((m) => m.file && !m.review && !m.ai), vids = src2.filter((m) => m.kind === 'video'), imgs = src2.filter((m) => m.kind === 'image');
    if (!src2.length) throw new Error('مفيش صور ولا فيديوهات مرفوعة للمنتج ده');
    $('#msForm').reset(); $('#msErr').textContent = ''; $('#msName').textContent = p.name;
    const cell = (m, i, max) => `<label class="ms-c"><input type="checkbox" value="${m.id}" data-kind="${m.kind}"${i < max ? ' checked' : ''}><span class="ms-t">${thumb(m, i)}</span><button type="button" class="ms-see" data-see="${m.id}" aria-label="شوفه">${m.kind === 'video' ? '▶' : '🔍'}</button></label>`;
    $('#msVids').innerHTML = vids.map((m, i) => cell(m, i, 8)).join(''); $('#msImgs').innerHTML = imgs.map((m, i) => cell(m, i, 10)).join('');
    $('#msVidBox').classList.toggle('hidden', !vids.length);
    watch(ms);
    for (const o of sf.voice.options) o.disabled = o.value !== 'off' && !s.voices.includes(o.value);
    sf.voice.value = s.voice_on; $('#msVoiceN').textContent = s.voices.length ? '' : 'علشان تختار صوت، سجّل مفتاح ElevenLabs وأكواد الأصوات من «🤖 مونتاج كلود».';
    sf.pics.querySelector('[value=gen]').disabled = !s.can_gen || !imgs.length; sf.pics.querySelector('[value=none]').disabled = !vids.length; sf.pics.querySelector('[value=use]').disabled = !imgs.length;
    sf.pics.value = !imgs.length ? 'none' : sf.pics.querySelector(`[value=${s.pics}]`).disabled ? 'use' : s.pics;
    sf.count.value = s.count; sf.gen_n.value = s.gen_n;
    const sync = () => { const v = sf.pics.value; $('#msGenL').classList.toggle('hidden', v !== 'gen'); $('#msImgBox').classList.toggle('hidden', v === 'none' || !imgs.length); $('#msImgT').textContent = v === 'gen' ? '📷 صور المنتج اللي يولّد منها (أول 3 متعلّم عليهم)' : '🖼 أنهي صور يستخدمها؟'; };
    sf.pics.onchange = sync; sync();
    ms.showModal(); $('.dlg-body', ms).scrollTop = 0;
    if (again) sf.note.focus();
    return new Promise((done) => {
      const end = (x) => { ms.onclose = null; if (ms.open) ms.close(); done(x); };
      ms.onclose = () => done(null);
      $('#msForm').onclick = (e) => {
        const see = e.target.closest('[data-see]'), all = e.target.closest('[data-all]');
        if (see) { e.preventDefault(); const l = src2.filter((m) => m.kind === (vids.some((v) => String(v.id) === see.dataset.see) ? 'video' : 'image')); openBox(l, l.findIndex((m) => String(m.id) === see.dataset.see), p.name, true); }
        if (all) { const b = $$(`input[data-kind=${all.dataset.all}]`, ms), on = b.some((x) => !x.checked); b.forEach((x) => { x.checked = on; }); }
      };
      $('#msForm').onchange = () => { $('#msErr').textContent = ''; };
      $('#msForm').onsubmit = (e) => { e.preventDefault(); $('#msGo').click(); };
      $('#msGo').onclick = async () => {
        const got = (k) => $$(`input[data-kind=${k}]:checked`, ms).map((x) => Number(x.value)), pics = sf.pics.value, V = got('video'), I = got('image');
        const bad = (t) => { $('#msErr').textContent = '⚠️ ' + t; };
        if (!V.length && (pics === 'none' || !I.length)) return bad('اختار فيديو واحد أو صورة على الأقل');
        if (pics === 'gen' && !I.length) return bad('اختار صورة للمنتج علشان يولّد منها');
        if (pics === 'use' && !I.length) return bad('اختار صورة واحدة على الأقل، أو اختار «فيديوهات بس»');
        const base = { voice: sf.voice.value, pics, count: Number(sf.count.value) || 1, gen_n: Number(sf.gen_n.value) || 2 };
        if (sf.def.checked) { try { await api('/montage', { body: { voice_mode: base.voice, pics, count: base.count, gen_n: base.gen_n } }); } catch (x) { return bad(x.message); } }
        end({ note: sf.note.value.trim(), opts: { ...base, videos: V, images: I } });
      };
    });
  }

  // ═════ نافذة الدرافت: فيديوهات وصور الإعلان، وصور صفحة Shopify ═════
  document.body.insertAdjacentHTML('beforeend', `<dialog id="dfDialog" class="dlg bk-dlg"><form method="dialog" class="dlg-form" id="dfForm">
    <div class="dlg-head"><h3>📝 <span id="dfName" translate="no"></span></h3><button type="button" class="icon-btn" data-close aria-label="قفل"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="dlg-body">
      <p class="muted" id="dfNote"></p>
      <div id="dfVidBox"><div class="ms-h"><b>🎬 فيديوهات الإعلان</b><button type="button" class="btn small" data-all="video">الكل / ولا واحد</button></div><div id="dfVids"></div></div>
      <label>🖼 صور الإعلان<select name="ad"><option value="none">من غير صور — فيديوهات بس</option><option value="own">📸 صوري اللي هختارها (كل صورة إعلان)</option><option value="gemini">✨ Gemini يعمل صور إعلانات جديدة مع النشر</option></select></label>
      <div id="dfImgBox"><div class="ms-h"><b id="dfImgT"></b><button type="button" class="btn small" data-all="image">الكل / ولا واحدة</button></div><div class="ms-grid" id="dfImgs"></div></div>
      <label>🛒 صور صفحة Shopify<select name="shop"><option value="own">📸 صور من عندي</option><option value="gemini">✨ ولّدها بـ Gemini (بيخصم من رصيده)</option><option value="later">بعدين — من كارت المنتج</option></select></label>
      <label id="dfGenL">كام صورة تتولد؟<input name="gen_n" type="number" min="1" max="6" value="3"></label>
      <div id="dfShopBox"><div class="ms-h"><b>أنهي صور تنزل على الصفحة؟</b><button type="button" class="btn small" id="dfUp">⬆️ ارفع صور من جهازك</button></div><input type="file" id="dfFiles" class="hidden" multiple accept="image/jpeg,image/png,image/webp"><p class="muted" id="dfFilesT"></p><div class="ms-grid" id="dfShop"></div></div>
    </div>
    <div class="dlg-foot"><p id="dfErr" class="form-err"></p><div class="actions"><button type="button" class="btn primary" id="dfGo">📝 نزّله درافت في الرئيسية</button></div></div></form></dialog>`);
  const df = $('#dfDialog'), dff = $('#dfForm').elements;
  let dfRun = false;
  df.addEventListener('cancel', (e) => { if (dfRun) e.preventDefault(); });
  function askDraft(p, s) {
    const { sup, mine, ai } = split(p.media), ok = (l) => l.filter((m) => m.file && !m.review), redo = !!p.result?.trashed;
    const parts = [['🤖 مونتاج كلود', ok(ai)], ['📸 إضافاتنا', ok(mine)], ['📦 فيديوهات المنتج', ok(sup)]].map(([t, l]) => [t, l.filter((m) => m.kind === 'video')]).filter(([, l]) => l.length);
    const vids = parts.flatMap(([, l]) => l), imgs = ok([...mine, ...sup]).filter((m) => m.kind === 'image'), files = [];
    if (!vids.length && !imgs.length) throw new Error('مفيش صور ولا فيديوهات مرفوعة للمنتج ده');
    $('#dfForm').reset(); $('#dfErr').textContent = ''; $('#dfFilesT').textContent = ''; $('#dfName').textContent = p.name || '';
    const wait = p.media.filter((m) => m.review).length;
    $('#dfNote').textContent = [redo && 'هينزل درافت جديد بنفس السعر والسيستم والاستهداف بتوع المرة اللي فاتت، وبصفحة Shopify جديدة. القديم يفضل في السلة.', wait && `فيه ${num(wait)} فيديو مونتاج مستني موافقتك — وافق عليه الأول علشان يظهر هنا.`].filter(Boolean).join(' ');
    const cell = (m, k, on) => `<label class="ms-c"><input type="checkbox" value="${m.id}" data-kind="${k}"${on ? ' checked' : ''}><span class="ms-t">${thumb(m, 0)}</span><button type="button" class="ms-see" data-see="${m.id}" aria-label="شوفه">${m.kind === 'video' ? '▶' : '🔍'}</button></label>`;
    // إعلان جديد لمنتج قديم: مونتاج كلود هو الجديد، والباقي اتعمل بيه إعلانات غالبًا
    const fresh = redo && ok(ai).length;
    $('#dfVids').innerHTML = parts.map(([t, l]) => `<div class="bk-part">${t}</div><div class="ms-grid">${l.map((m) => cell(m, 'video', fresh ? !!m.ai : true)).join('')}</div>`).join('');
    $('#dfVidBox').classList.toggle('hidden', !vids.length);
    $('#dfImgs').innerHTML = imgs.map((m) => cell(m, 'image', true)).join(''); $('#dfShop').innerHTML = imgs.map((m) => cell(m, 'shop', true)).join('');
    dff.ad.querySelector('[value=none]').disabled = !vids.length; dff.ad.querySelector('[value=own]').disabled = !imgs.length; dff.ad.querySelector('[value=gemini]').disabled = !imgs.length || !s.can_gen;
    dff.ad.value = vids.length ? 'none' : 'own';
    dff.shop.querySelector('[value=gemini]').disabled = !imgs.length || !s.can_gen; dff.shop.value = 'own';
    const sync = () => {
      $('#dfImgBox').classList.toggle('hidden', dff.ad.value === 'none'); $('#dfImgT').textContent = dff.ad.value === 'gemini' ? '📷 الصور اللي Gemini يشتغل منها' : '🖼 أنهي صور تنزل إعلانات؟';
      $('#dfShopBox').classList.toggle('hidden', dff.shop.value !== 'own'); $('#dfGenL').classList.toggle('hidden', dff.shop.value !== 'gemini'); $('#dfErr').textContent = '';
    };
    $('#dfForm').onchange = sync; sync(); watch(df);
    $('#dfUp').onclick = () => $('#dfFiles').click();
    $('#dfFiles').onchange = (e) => { files.push(...e.target.files); e.target.value = ''; $('#dfFilesT').textContent = files.length ? `⬆️ ${num(files.length)} صورة هتترفع من جهازك` : ''; };
    $('#dfForm').onsubmit = (e) => { e.preventDefault(); $('#dfGo').click(); };
    $('#dfForm').onclick = (e) => {
      const see = e.target.closest('[data-see]'), all = e.target.closest('[data-all]');
      if (see) { e.preventDefault(); const l = vids.some((v) => String(v.id) === see.dataset.see) ? vids : imgs; openBox(l, l.findIndex((m) => String(m.id) === see.dataset.see), p.name, true); }
      if (all) { const b = $$(`input[data-kind=${all.dataset.all}]`, df), on = b.some((x) => !x.checked); b.forEach((x) => { x.checked = on; }); }
    };
    df.showModal(); $('.dlg-body', df).scrollTop = 0;
    $('#dfGo').onclick = async () => {
      const got = (k) => $$(`input[data-kind=${k}]:checked`, df).map((x) => Number(x.value)), bad = (t) => { $('#dfErr').textContent = '⚠️ ' + t; };
      const ad = dff.ad.value, shop = dff.shop.value, V = got('video'), I = ad === 'none' ? [] : got('image'), S = shop === 'own' ? got('shop') : [], n = Math.min(6, Math.max(1, Number(dff.gen_n.value) || 1));
      if (!V.length && ad === 'none') return bad('اختار فيديو واحد على الأقل، أو غيّر «صور الإعلان»');
      if (ad !== 'none' && !I.length) return bad('اختار صورة واحدة على الأقل');
      if (shop === 'own' && !S.length && !files.length) return bad('اختار صورة لصفحة Shopify أو ارفع من جهازك — أو اختار «بعدين»');
      if (S.length + files.length > 15) return bad('15 صورة بالكتير لصفحة Shopify');
      const btn = $('#dfGo'), text = btn.textContent, warn = [];
      btn.disabled = dfRun = true;
      try {
        btn.textContent = '⏳ بينزّله في الرئيسية…';
        const r = await api(`/bank/${p.id}/draft`, { body: { media: [...V, ...I], ad_images: ad, shop_media: S } });
        // من هنا الدرافت اتعمل: أي مشكلة في الصور تتقال من غير ما توقفه
        if (shop === 'own' && files.length) { btn.textContent = '⏳ بيرفع صورك…'; const fd = new FormData(); files.forEach((f) => fd.append('images', f)); await api(`/products/${r.id}/shop-images`, { body: fd, files }).catch((e) => warn.push('صورك مترفعتش: ' + e.message)); }
        if (shop === 'gemini') for (let i = 1; i <= n; i++) { btn.textContent = `✨ بيولّد صورة ${num(i)} من ${num(n)}…`; try { await api(`/products/${r.id}/shop-images/generate`, { body: {} }); } catch (e) { warn.push(`صورة ${i} متولدتش: ${e.message}`); break; } }
        dfRun = false; df.close(); toast(r.message);
        if (warn.length) toast(warn.join('\n'), true);
        openTab('home');
      } catch (e) { bad(e.message); } finally { dfRun = false; btn.disabled = false; btn.textContent = text; }
    };
  }

  // ═════ إعدادات مونتاج كلود ═════
  document.body.insertAdjacentHTML('beforeend', `<dialog id="mgDialog" class="dlg bk-dlg"><form method="dialog" class="dlg-form" id="mgForm">
    <div class="dlg-head"><h3>🤖 مونتاج كلود</h3><button type="button" class="icon-btn" data-close aria-label="قفل"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="dlg-body">
      <p id="mgState" class="bk-mg"></p>
      <div class="two"><label>فيديوهات لكل منتج<input name="count" type="number" min="1" max="5"></label><label>أقصى منتجات في اليوم<input name="daily" type="number" min="1" max="50"></label></div>
      <div class="two"><label>المدة من (ثانية)<input name="sec_min" type="number" min="8" max="60"></label><label>لحد (ثانية)<input name="sec_max" type="number" min="8" max="60"></label></div>
      <fieldset class="bk-move"><legend>💾 حدود المساحة</legend>
        <div class="two"><label>أقصى مساحة لفيديوهات المونتاج على سيرفر اللوحة (جيجا)<input name="store_gb" type="number" min="1" max="1000"></label><label>امسح اللي متوافقش عليه بعد (يوم) — 0 = متمسحش<input name="review_days" type="number" min="0" max="365"></label></div>
        <div class="two"><label>امسح ملفات سيرفر المونتاج بعد (ساعة)<input name="keep_hours" type="number" min="1" max="720"></label><label>وقّف الشغل عليه لو الفاضي أقل من (جيجا)<input name="min_free_gb" type="number" min="2" max="500"></label></div>
        <p class="muted" id="mgDisk"></p></fieldset>
      <label>ستايل المونتاج اللي عايزه<textarea name="brief" rows="4" placeholder="مثلًا: ابدأ بالمشكلة، قطعات سريعة، كلام قليل وكبير، وآخر لقطة السعر و«اطلبه دلوقتي»"></textarea></label>
      <div class="two"><label>🖼 الصور في الفيديو (الافتراضي)<select name="pics"><option value="use">صور المنتج</option><option value="gen">✨ ولّد صور جديدة (Gemini — بيخصم من رصيده)</option><option value="none">فيديوهات بس</option></select></label><label>كام صورة تتولد<input name="gen_n" type="number" min="1" max="4"></label></div>
      <fieldset class="bk-move"><legend>🎙 التعليق الصوتي (ElevenLabs)</legend>
        <label>مين يتكلم (الافتراضي)<select name="voice_mode"><option value="off">من غير تعليق صوتي</option><option value="female">👩 بنت بس</option><option value="male">👨 ولد بس</option><option value="mix">👩👨 الاتنين — فيديو بنت وفيديو ولد</option><option value="auto">🤖 كلود يختار حسب المنتج</option></select></label>
        <label>مفتاح ElevenLabs (API Key)<input name="el_key" type="password" autocomplete="new-password" dir="ltr" spellcheck="false"></label>
        <div class="two"><label>كود صوت البنت (Voice ID)<input name="voice_f" dir="ltr" autocomplete="off" spellcheck="false"></label><label>كود صوت الولد (Voice ID)<input name="voice_m" dir="ltr" autocomplete="off" spellcheck="false"></label></div>
        <label>الموديل<select name="el_model"><option value="eleven_v4">Eleven v4</option><option value="eleven_v4_turbo">Eleven v4 Turbo</option><option value="eleven_v3">Eleven v3</option><option value="eleven_multilingual_v2">Multilingual v2</option><option value="eleven_flash_v2_5">Flash v2.5</option></select></label>
        <div class="actions"><button type="button" class="btn small" data-vtest="female">▶️ جرّب صوت البنت</button><button type="button" class="btn small" data-vtest="male">▶️ جرّب صوت الولد</button></div>
        <p class="muted" id="mgVoice"></p></fieldset>
      <div><b class="bk-sec">🎵 الموسيقى</b> <span class="muted">— فيه 4 مقطوعات هادية جاهزة ومن غير حقوق، وكلود بيختار منهم. تقدر تمسح أو تضيف موسيقى مسموح بيها في الإعلانات</span><div id="mgMusic"></div><button type="button" class="btn small" id="mgAdd">＋ ضيف موسيقى</button><input type="file" id="mgFile" class="hidden" multiple accept=".mp3,.m4a,.wav,.aac"></div>
      <fieldset class="bk-move"><legend>🖥 سيرفر المونتاج (Linux)</legend>
        <div class="two"><label>اسم السيرفر<input name="server_name" placeholder="hotan-montage" dir="ltr"></label><label>عنوان السيرفر (IP)<input name="server_ip" placeholder="203.0.113.10" dir="ltr" autocomplete="off"></label></div>
        <p class="muted">الباسورد متكتبوش هنا — الربط بالمفتاح بس.</p><div id="mgLink"><button type="button" class="btn" id="mgToken">🔑 مفتاح جديد للسيرفر</button></div></fieldset>
    </div>
    <div class="dlg-foot"><p id="mgErr" class="form-err"></p><div class="actions"><button type="button" class="btn primary" id="mgSave">💾 حفظ</button></div></div></form></dialog>`);
  const mg = $('#mgDialog'), mf = $('#mgForm').elements;
  const MGX = ['store_gb', 'review_days', 'keep_hours', 'min_free_gb', 'server_name', 'server_ip', 'voice_mode', 'voice_f', 'voice_m', 'el_model', 'pics', 'gen_n'];
  async function loadMontage(fill) {
    const s = await api('/montage'), c = s.counts;
    $('#mgState').textContent = !s.linked ? '⚪ السيرفر لسه متربطش' : `${s.full ? '🟠 مساحة المونتاج على اللوحة اتملت — زوّد الحد أو امسح فيديوهات' : s.problem ? '🟠 ' + s.problem : s.online ? '🟢 السيرفر شغال' : s.seen ? '🔴 السيرفر مش بيرد' : '⚪ المفتاح اتعمل ومستنيين السيرفر'} · في الدور ${num(c.queued || 0)} · بيتمنتج ${num(c.working || 0)} · مستني موافقتك ${num(s.review)}`;
    const g = (b) => `${num(+(b / 1073741824).toFixed(1))} جيجا`;
    $('#mgDisk').textContent = `المونتاج واخد ${g(s.used)} على اللوحة · الفاضي على اللوحة ${s.panel_free == null ? '—' : g(s.panel_free)}${s.server?.total ? ` · الفاضي على سيرفر المونتاج ${g(s.server.free)} من ${g(s.server.total)}` : ''}`;
    $('#mgMusic').innerHTML = s.music.map((m) => `<div class="mg-m"><span translate="no">${esc(m.name)}</span><span class="actions"><button type="button" class="btn small" data-mplay="${m.id}" aria-label="اسمع">▶️</button><button type="button" class="btn small danger" data-mdel="${m.id}" aria-label="امسح">✕</button></span></div>`).join('');
    $('#mgVoice').textContent = s.voice_problem ? '⚠️ ' + s.voice_problem + ' — المونتاج واقف لحد ما تصلّحها وتدوس «جرّب»' : s.voice_on !== 'off' ? '🟢 الصوت شغال' : s.voices.length ? '⚠️ الأصوات متسجلة بس الافتراضي «من غير تعليق صوتي» — غيّره من فوق لو عايز كل الفيديوهات بصوت' : '';
    mf.el_key.placeholder = s.el_key ? `متسجل (${s.el_key}) — سيبه فاضي لو مش هتغيّره` : 'sk_…';
    if (!fill) return;
    mf.el_key.value = '';
    for (const k of ['count', 'daily', 'sec_min', 'sec_max', 'brief', ...MGX]) mf[k].value = s[k];
    mg.dataset.linked = s.linked ? '1' : ''; $('#mgErr').textContent = '';
    $$('#mgLink pre, #mgLink p').forEach((x) => x.remove());
  }
  let sample = null; // الصوت اللي شغال في النافذة
  const mgBad = (e) => { $('#mgErr').textContent = '⚠️ ' + e.message; };
  $('#mgOpen').addEventListener('click', (e) => act(e.currentTarget, async () => { await loadMontage(true); mg.showModal(); }));
  const mgBody = () => ({ count: mf.count.value, daily: mf.daily.value, sec_min: mf.sec_min.value, sec_max: mf.sec_max.value, brief: mf.brief.value, ...Object.fromEntries(MGX.map((k) => [k, mf[k].value])), ...(mf.el_key.value.trim() ? { el_key: mf.el_key.value.trim() } : {}) });
  $('#mgSave').addEventListener('click', async () => {
    try { const r = await api('/montage', { body: mgBody() }); mg.close(); toast(r.message); } catch (e) { mgBad(e); }
  });
  $('#mgMusic').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mplay]'); if (!b) return;
    const same = sample?.dataset.m === b.dataset.mplay && !sample.paused;
    sample?.pause(); if (same) return;
    sample = new Audio('/api/montage/music/' + b.dataset.mplay); sample.dataset.m = b.dataset.mplay; sample.play().catch(mgBad);
  });
  // التجربة بتحفظ اللي مكتوب الأول، وبعدها تشغّل جملة بالصوت
  $('#mgForm').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-vtest]'); if (!b) return;
    b.disabled = true; $('#mgErr').textContent = '';
    try {
      await api('/montage', { body: mgBody() }); mf.el_key.value = '';
      const r = await api('/montage/voice-test', { body: { who: b.dataset.vtest } });
      sample?.pause(); sample = new Audio('data:audio/mpeg;base64,' + r.audio); await sample.play();
      await loadMontage();
    } catch (x) { mgBad(x); } finally { b.disabled = false; }
  });
  mg.addEventListener('close', () => sample?.pause());
  $('#mgForm').addEventListener('submit', (e) => { e.preventDefault(); $('#mgSave').click(); });
  $('#mgAdd').addEventListener('click', () => $('#mgFile').click());
  $('#mgFile').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
    const fd = new FormData(); files.forEach((f) => fd.append('music', f));
    try { await api('/montage/music', { body: fd }); await loadMontage(); } catch (x) { mgBad(x); }
  });
  $('#mgMusic').addEventListener('click', async (e) => { const b = e.target.closest('[data-mdel]'); if (b) try { await api('/montage/music/' + b.dataset.mdel, { method: 'DELETE' }); await loadMontage(); } catch (x) { mgBad(x); } });
  $('#mgToken').addEventListener('click', async () => {
    if (mg.dataset.linked && !await uiConfirm('المفتاح القديم هيقف، ولازم تحط الجديد على السيرفر بأمر montage relink.', { title: 'تعمل مفتاح جديد؟', ok: 'أيوه' })) return;
    try {
      const r = await api('/montage/token', { body: {} });
      await loadMontage(); mg.dataset.linked = '1';
      $$('#mgLink pre, #mgLink p').forEach((x) => x.remove());
      $('#mgLink').insertAdjacentHTML('beforeend', `<p>1. شغّل ده على السيرفر الجديد:</p><pre dir="ltr" translate="no">curl -fsSL https://raw.githubusercontent.com/hotanexpress1-web/HotanOperation/main/worker/install.sh -o install.sh && bash install.sh</pre><p>2. هيسألك على لينك اللوحة والمفتاح (المفتاح بيظهر هنا مرة واحدة بس، ومتبعتوش لحد):</p><pre dir="ltr" translate="no">${esc(r.url || location.origin)}</pre><pre dir="ltr" translate="no">${esc(r.token)}</pre>`);
      $('#mgLink').lastElementChild.scrollIntoView({ block: 'end' });
    } catch (x) { mgBad(x); }
  });

  // ═════ رفع الفولدر ═════
  // بعد ما تختار الفولدر: البيانات ← المعاينات الصغيرة ← الصور ← الفيديوهات. اللي اترفع قبل كده مبيترفعش تاني.
  const nfc = (s) => s.normalize('NFC');
  const base = (p) => p.split('/').pop();
  async function readFolder(files) {
    const map = new Map(files.map((f) => [nfc(f.webkitRelativePath).split('/').slice(1).join('/'), f]));
    let cat = null;
    for (const [p, f] of map) if (!p.includes('/') && /\.js$/i.test(p)) {
      const t = await f.text();
      if (t.includes('productCatalog')) { try { cat = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { throw new Error('ملف «بيانات الكتالوج.js» مش سليم'); } break; }
    }
    if (!Array.isArray(cat?.rows)) throw new Error('ده مش فولدر الكتالوج — اختار الفولدر اللي جواه «بيانات الكتالوج.js»');
    const at = (u) => { try { return u ? map.get(nfc(decodeURIComponent(u))) : undefined; } catch { return undefined; } };
    const KIND = { 'صورة': 'image', 'فيديو': 'video', 'وسائط متحركة': 'video' };
    const byKey = new Map();
    // aliases: رقم السجل القديم ← السجل اللي اتدمج فيه. رقم ليه سجل لوحده أو اتدمج في سجل تاني مينفعش السجل ده ياخده
    const refs = new Set(cat.rows.map((r) => r.id)), alias = new Map(Object.entries(cat.aliases || {}).map(([k, v]) => [Number(k), Number(v)])), into = new Map();
    for (const [k, v] of alias) into.set(v, [...(into.get(v) || []), k]);
    const mine = (r) => [...new Set([r.id, ...(r.ids || []), ...(r.post_ids || []), ...(r.anchors || []), ...(into.get(r.id) || [])])].filter((i) => (refs.has(i) ? i : alias.get(i) ?? r.id) === r.id);
    const rows = cat.rows.map((r) => ({
      ref: r.id, ids: mine(r), name: r.name, variant: r.variant, code: r.code,
      date: r.date, price_date: r.price_date, posts_n: (r.posts || []).length,
      prices: (r.price?.all || []).map((p) => ({ price: p.price, qty: p.qty, basis: p.basis, line: p.line, main: (r.price.main || []).some((m) => m.price === p.price && m.basis === p.basis && m.line === p.line) })),
      posts: (r.posts || []).slice(0, 6).map((p) => ({ id: p.id, date: p.date, text: p.text })),
      media: (r.assets || []).filter((a) => KIND[a.kind]).map((a) => {
        const key = `${a.mid}/${nfc(base(decodeURIComponent(a.asset)))}`;
        byKey.set(key, { file: at(a.asset), thumb: at(a.thumb) });
        return { key, kind: KIND[a.kind] };
      }),
    }));
    const root = nfc(files[0].webkitRelativePath).split('/')[0];
    return { rows, byKey, source: root.replace(/\s*\d{4}-\d{2}-\d{2}.*$/, '').trim() || root };
  }

  const mb = (b) => `${num(Math.round(b / 1048576))} ميجا`;
  function progress(title, done = 0, total = 1, sub = '') {
    $('#bkUp').classList.remove('hidden');
    $('#bkUpT').textContent = title; $('#bkUpS').textContent = sub;
    $('#bkBar').style.width = `${total ? Math.min(100, 100 * done / total) : 100}%`;
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // لو السيرفر بيعمل تحديث في نص الرفع بنستنى ونكمّل
  async function retry(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        if (BK.up?.stop || i >= 12 || /المساحة|سجّل دخول|مترفعش/.test(e.message)) throw e;
        await wait(Math.min(15000, 2000 * (i + 1)));
      }
    }
  }
  async function send(title, items) { // items: [{ field, file }]
    const total = items.reduce((n, x) => n + x.file.size, 0);
    let bytes = 0, files = 0, at = 0;
    const paint = () => progress(title, bytes, total, `${num(files)} من ${num(items.length)} ملف · ${mb(bytes)} من ${mb(total)}`);
    paint();
    const worker = async () => {
      while (at < items.length && !BK.up.stop) {
        const part = []; let size = 0;
        while (at < items.length && part.length < 12 && (!part.length || size + items[at].file.size < 12e6)) { size += items[at].file.size; part.push(items[at++]); }
        const n = await retry(() => { const fd = new FormData(); part.forEach((x) => fd.append(x.field, x.file)); return api('/bank/files', { body: fd }); });
        BK.up.lost += part.length - n.saved;
        bytes += size; files += part.length; paint();
      }
    };
    try { await Promise.all([worker(), worker(), worker()]); } catch (e) { BK.up.stop = true; throw e; }
  }
  async function busy(fn) {
    if (BK.up) return toast('فيه رفع شغال دلوقتي — استنى لما يخلص', true);
    BK.up = { stop: false, lost: 0 };
    $('#bkStop').classList.remove('hidden');
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch {} // الجهاز مينامش في نص الرفع
    try {
      const msg = await fn();
      const stopped = BK.up.stop;
      progress(stopped ? 'الرفع وقف' : '✅ الرفع خلص', 1, 1, stopped ? 'اختار نفس الفولدر تاني وهيكمّل من مكانه' : msg + (BK.up.lost ? ` · ${num(BK.up.lost)} ملف مترفعش` : ''));
    } catch (e) {
      progress('⚠️ الرفع وقف', 0, 1, `${e.message} — اختار نفس الفولدر تاني وهيكمّل من مكانه`);
    } finally { lock?.release().catch(() => {}); BK.up = null; $('#bkStop').classList.add('hidden'); load().catch(() => {}); }
  }
  const size = (items) => items.reduce((n, x) => n + x.file.size, 0);
  const gb = (b) => `${num(+(b / 1073741824).toFixed(1))} جيجا`;
  const importFolder = (files) => busy(async () => {
    progress('بيقرا الفولدر…', 0, 1);
    const { rows, source, byKey } = await readFolder(files);
    const media = []; let added = 0, updated = 0;
    for (let i = 0; i < rows.length; i += 50) {
      if (BK.up.stop) return '';
      const r = await retry(() => api('/bank/import', { body: { source, rows: rows.slice(i, i + 50) } }));
      added += r.added; updated += r.updated; media.push(...r.media.map((m) => ({ ...m, ...byKey.get(m.key), hasFile: m.file, hasThumb: m.thumb })));
      progress('بيرفع البيانات', i + 50, rows.length, `${num(Math.min(i + 50, rows.length))} من ${num(rows.length)} منتج`);
    }
    const cut = await retry(() => api('/bank/finish', { body: { source, refs: rows.map((r) => r.ref), keys: rows.flatMap((r) => r.media.map((m) => m.key)) } }));
    await load();
    const isImg = new Set(rows.flatMap((r) => r.media.filter((m) => m.kind === 'image').map((m) => m.key)));
    const thumbs = media.filter((m) => m.thumb && !m.hasThumb).map((m) => ({ field: 't' + m.id, file: m.thumb }));
    const left = (img) => media.filter((m) => m.file && !m.hasFile && isImg.has(m.key) === img).map((m) => ({ field: 'f' + m.id, file: m.file }));
    const imgs = left(true), vids = left(false);
    const lost = media.filter((m) => !m.hasFile && !m.file).length;
    const { free } = await api('/bank/space');
    const base = size(thumbs) + size(imgs), room = free == null || free >= base + size(vids);
    if (free != null && free < base) throw new Error(`المساحة على السيرفر مش كفاية للصور: محتاجين ${gb(base)} والمتاح ${gb(free)}`);
    await send('1 من 3 — بيرفع المعاينات', thumbs);
    await load();
    if (!BK.up.stop) await send('2 من 3 — بيرفع الصور. الفرز شغال عادي، بس متقفلش الصفحة', imgs);
    if (!BK.up.stop && room) await send('3 من 3 — بيرفع الفيديوهات. الفرز شغال عادي، بس متقفلش الصفحة', vids);
    return `${num(added)} منتج جديد · ${num(updated)} اتحدّث${cut.hidden ? ` · ${num(cut.hidden)} ملف مكرر اتشال` : ''} · ${num(thumbs.length + imgs.length + (room ? vids.length : 0))} ملف${lost ? ` · ${num(lost)} ملف مش موجود في الفولدر` : ''}${room ? '' : ` · ⚠️ الفيديوهات مترفعتش: محتاجة ${gb(size(vids))} والمتاح ${gb(Math.max(0, free - base))}`}`;
  });
  $('#bkPick').addEventListener('click', () => { if (BK.up) return toast('فيه رفع شغال دلوقتي — استنى لما يخلص', true); $('#bkFolder').click(); });
  $('#bkStop').addEventListener('click', () => { if (BK.up) { BK.up.stop = true; $('#bkUpT').textContent = 'بيوقف…'; } });
  $('#bkFolder').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) importFolder(files); });
  window.addEventListener('beforeunload', (e) => { if (BK.up) e.preventDefault(); });
})();
