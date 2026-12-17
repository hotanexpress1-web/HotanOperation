// ───── بنك المنتجات: كتالوج المورد — رفع وفرز وبيانات ونقل لمنتجات الإعلانات (السيرفر: src/jobs/bank.js) ─────
// مشترك: لوحة الإعلانات (الأدمن: كل حاجة) والأوبريشن (الموظف: يشوف ويكمّل البيانات ويفرز بس — data-staff)
(() => {
  const page = $('[data-page=bank]'), STAFF = 'staff' in page.dataset;
  const num = (n) => (n == null ? '—' : Number(n).toLocaleString(HX_LOCALE, { maximumFractionDigits: 2 }));
  page.innerHTML = `
    <div class="row-head">
      <div><h2>بنك المنتجات</h2><div class="muted" id="bkSub"></div></div>
      ${STAFF ? '' : `<div class="actions"><button class="btn primary" id="bkPick">📁 ارفع فولدر الكتالوج</button><input type="file" id="bkFolder" class="hidden" webkitdirectory multiple></div>`}
    </div>
    <div id="bkUp" class="bk-up hidden" role="status"><div class="bk-up-row"><b id="bkUpT"></b><button class="btn small ghost" id="bkStop">وقّف</button></div><div class="bk-track"><i id="bkBar"></i></div><small class="muted" id="bkUpS"></small></div>
    <div class="seg bk-tabs" id="bkTabs">
      <button data-v="new" class="on">لسه <small></small></button><button data-v="yes">✅ هنجربه <small></small></button><button data-v="later">⏳ بعدين <small></small></button><button data-v="no">❌ لأ <small></small></button><button data-v="moved">🚀 اتنقل <small></small></button>
    </div>
    <form id="bkFilters" class="bk-filters">
      <input name="q" type="search" placeholder="دوّر بالاسم أو الكود أو رقم السجل…" aria-label="بحث">
      <input name="min" type="number" min="0" inputmode="numeric" placeholder="التكلفة من" aria-label="التكلفة من">
      <input name="max" type="number" min="0" inputmode="numeric" placeholder="التكلفة لحد" aria-label="التكلفة لحد">
      <select name="since" aria-label="آخر ظهور"><option value="">آخر ظهور: أي وقت</option><option value="7">آخر 7 أيام</option><option value="14">آخر 14 يوم</option><option value="30">آخر 30 يوم</option></select>
      <select name="cat" aria-label="التصنيف"><option value="">كل التصنيفات</option></select>
      <select name="gap" aria-label="البيانات"><option value="">كل البيانات</option><option value="todo">✍️ لسه بياناته مكملتش</option><option value="done">✔️ بياناته كملت</option><option value="ready">الكامل من المورد (اسم وسعر وصورة)</option><option value="noname">ناقصه اسم</option><option value="noprice">ناقصه سعر</option><option value="noimg">ناقصه صورة</option></select>
      <select name="sort" aria-label="الترتيب"><option value="recent">الأحدث ظهورًا</option><option value="repeat">الأكتر تكرارًا عند المورد</option><option value="cheap">الأرخص</option><option value="dear">الأغلى</option></select>
    </form>
    <div id="bkList" class="bk-grid"></div>
    <div class="bk-foot hidden" id="bkFoot"><button class="btn" id="bkPrev">السابق</button><span class="muted" id="bkPos"></span><button class="btn" id="bkNext">التالي</button><button class="btn danger" id="bkRest"></button></div>`;
  document.body.insertAdjacentHTML('beforeend', `<dialog id="bankDialog" class="dlg bk-dlg"><form method="dialog" class="dlg-form" id="bankForm">
    <div class="dlg-head"><h3 id="bkTitle" translate="no"></h3><button type="button" class="icon-btn" data-close aria-label="قفل"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="dlg-body">
      <div id="bkInfo"></div>
      <div id="bkData">
        <label>اسم المنتج<input name="name"></label>
        <div class="two">
          <label>التصنيف<input name="category" list="bkCats" placeholder="مثلًا: مطبخ، أطفال، إضاءة"><datalist id="bkCats"></datalist></label>
          <label>سعر البيع${STAFF ? ' المقترح' : ''}<input name="sell_price" type="number" min="0" step="0.01" inputmode="decimal"></label>
        </div>
        <p class="bk-profit" id="bkProfit"></p>
        <div class="two"><label>المقاسات<input name="sizes" placeholder="14 سم - 16 سم - 18 سم"></label><label>الألوان<input name="colors" placeholder="أسود - رمادي - بيج"></label></div>
        <label>الوصف — الخامة والمميزات<textarea name="description" rows="4"></textarea></label>
        <label>بيتستخدم إزاي ولمين — بيساعد في عمل الإعلان<textarea name="creative_notes" rows="2"></textarea></label>
        <label>ملاحظة داخلية — مبتظهرش للعميل<input name="note"></label>
      </div>
      ${STAFF ? '' : `<fieldset id="bkMove" class="bk-move"><legend>للنقل لمنتجات الإعلانات</legend>
        <div class="two"><label>تكلفة القطعة<input name="unit_cost" type="number" min="0" step="0.01" inputmode="decimal"></label><label>السعر قبل الخصم<input name="old_price" type="number" min="0" step="0.01" inputmode="decimal"></label></div>
        <div class="two">
          <label>🧾 فرع Stores Empire<select name="se_branch"><option value="" selected disabled hidden>— اختار الفرع —</option><option value="0">الفرع الافتراضي (من الإعدادات)</option></select></label>
          <label>الإعلان يودّي على<select name="ad_goal"><option value="website">🛒 موقع Shopify</option><option value="messages">💬 رسايل (ماسنجر/واتساب)</option></select></label>
        </div>
        <button type="button" class="btn primary" id="bkGo">🚀 انقله للمنتجات</button></fieldset>`}
    </div>
    <div class="dlg-foot"><p id="bkErr" class="form-err"></p><div class="actions" id="bkActs">
      <button type="button" class="btn primary" id="bkDone">✔️ خلصت — اللي بعده</button>
      <button type="button" class="btn" id="bkSave">💾 حفظ</button>
      <button type="button" class="btn" data-mark="yes">✅ هنجربه</button><button type="button" class="btn" data-mark="later">⏳ بعدين</button><button type="button" class="btn" data-mark="no">❌ لأ</button>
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
    for (const k of ['q', 'min', 'max', 'cat', 'gap', 'sort']) if (f[k].value.trim()) q.set(k, f[k].value.trim());
    if (f.since.value) q.set('since', new Date(Date.now() - Number(f.since.value) * 864e5).toISOString().slice(0, 10));
    return q;
  }
  async function load() {
    const n = ++BK.seq;
    const r = await api('/bank?' + query());
    if (n !== BK.seq) return; // فلتر أحدث سبق الرد ده
    if (!r.rows.length && r.offset && r.total) { BK.offset = Math.max(0, r.offset - r.page); return load(); }
    Object.assign(BK, { rows: r.rows, total: r.total, tabs: r.tabs, page: r.page, bank: r.bank, done: r.done, cats: r.cats });
    render();
  }
  window.loadBank = load;

  function resultHtml(r) {
    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    return `<div class="bk-res"><span class="bk-v ${r.verdict}">${VERDICT[r.verdict]}</span>${r.trashed ? ' <span>🗑 في السلة</span>' : ''}<dl>
      ${row('الصرف', egp(r.spend))}${row('الأوردرات', num(r.orders))}${r.messages ? row('الرسايل', num(r.messages)) : ''}
      ${row('تكلفة الأوردر', r.cpo == null ? '—' : egp(r.cpo))}${row('مكسب القطعة', r.margin == null ? '—' : egp(r.margin))}${row('إعلانات شغالة', num(r.live))}</dl></div>`;
  }
  function card(p) {
    const cost = p.cost == null ? '<span class="neg">من غير سعر</span>' : `التكلفة <b>${p.cost_min < p.cost ? num(p.cost_min) + ' – ' : ''}${egp(p.cost)}</b>`;
    const name = [p.name, p.name_edited ? '' : p.variant].filter(Boolean).join(' — ');
    const mark = (s, t) => `<button type="button" data-mark="${s}" class="${p.status === s ? 'on' : ''}" aria-pressed="${p.status === s}">${t}</button>`;
    return `<article class="bk-card" data-id="${p.id}">
      <button type="button" class="bk-open">
        ${p.cover ? `<img class="bk-pic" src="${src(p.cover)}" alt="" loading="lazy">` : `<span class="bk-pic">${p.images || p.videos ? 'الصورة لسه مترفعتش' : 'من غير صورة'}</span>`}
        <span class="bk-body">
          <span class="bk-name${p.no_name ? ' off' : ''}"${p.no_name ? '' : ' translate="no"'}>${p.no_name ? 'محتاج اسم' : esc(name)}</span>
          <span class="bk-cost">${cost}</span>${p.sell_price ? `<span class="bk-cost">البيع <b>${egp(p.sell_price)}</b></span>` : ''}
          ${p.done_at ? `<span class="bk-meta pos">✔️ <span translate="no">${esc(p.done_by)}</span>${p.category ? ` · <span translate="no">${esc(p.category)}</span>` : ''}</span>` : ''}
          <span class="bk-meta">${p.carton ? `الكرتونة ${num(p.carton)} · ` : ''}${num(p.images)} صورة${p.videos ? ` · ${num(p.videos)} فيديو` : ''}</span>
          <span class="bk-meta">${esc((p.last_seen || '').slice(0, 10))} · رقم ${p.ref}${p.posts_n > 1 ? ` · اتكرر ${num(p.posts_n)} مرات` : ''}</span>
        </span>
      </button>
      ${p.result ? resultHtml(p.result) : p.moved ? '<div class="bk-res">🚀 اتنقل لمنتجات الإعلانات</div>' : `<div class="bk-acts">${mark('yes', '✅ هنجربه')}${mark('later', '⏳ بعدين')}${mark('no', '❌ لأ')}</div>`}
    </article>`;
  }
  function render() {
    $$('#bkTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.v === BK.tab); $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    $('#bkSub').textContent = BK.bank ? `${num(BK.bank)} منتج · ${num(BK.done)} بياناته كملت` : 'كتالوج المورد للفرز — مفيش حاجة هنا بتتنشر غير لما تنقلها بنفسك';
    const cat = $('#bkFilters').cat, was = cat.value;
    cat.innerHTML = '<option value="">كل التصنيفات</option>' + BK.cats.map((c) => `<option value="${esc(c)}" translate="no">${esc(c)}</option>`).join('');
    cat.value = BK.cats.includes(was) ? was : '';
    $('#bkCats').innerHTML = BK.cats.map((c) => `<option value="${esc(c)}"></option>`).join('');
    const filtered = [...query().keys()].some((k) => !['tab', 'offset', 'sort'].includes(k));
    $('#bkList').innerHTML = BK.rows.map(card).join('') || `<div class="empty">${!BK.bank ? (STAFF ? 'البنك فاضي' : 'البنك فاضي — دوس «ارفع فولدر الكتالوج» واختار الفولدر من جهازك') : filtered ? 'مفيش منتجات بالفلتر ده' : 'مفيش منتجات هنا'}</div>`;
    foot();
  }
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
  async function mark(ids, status) {
    await api('/bank/status', { body: { ids, status } });
    const set = new Set(ids.map(Number));
    const gone = BK.rows.filter((r) => set.has(r.id) && r.status !== status);
    BK.rows = BK.rows.filter((r) => !gone.includes(r));
    BK.total -= gone.length; BK.tabs[BK.tab] -= gone.length; BK.tabs[status] += gone.length;
    if (!BK.rows.length) { await load(); window.scrollTo({ top: 0 }); return; }
    for (const r of gone) $(`.bk-card[data-id="${r.id}"]`)?.remove();
    $$('#bkTabs button').forEach((b) => { $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    foot();
  }
  const go = (o) => { BK.offset = Math.max(0, o); load().then(() => window.scrollTo({ top: 0 })).catch(fail); };
  const reset = () => { BK.offset = 0; load().catch(fail); };
  $('#bkTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { BK.tab = b.dataset.v; reset(); } });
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
    if (m) act(m, () => mark([Number(c.dataset.id)], m.dataset.mark));
    else if (e.target.closest('.bk-open')) openItem(Number(c.dataset.id)).catch(fail);
  });

  // ═════ تفاصيل المنتج: الصور والبيانات والنقل ═════
  const dlg = $('#bankDialog'), form = $('#bankForm'), el = form.elements;
  const DATA = ['name', 'category', 'sell_price', 'sizes', 'colors', 'description', 'creative_notes', 'note'];
  let dirty = false;
  const big = (m) => (m.file ? (m.kind === 'video' ? `<video class="bk-big" src="${src(m.file)}" controls playsinline></video>` : `<img class="bk-big" src="${src(m.file)}" alt="">`)
    : m.thumb ? `<img class="bk-big" src="${src(m.thumb)}" alt="">` : '<div class="bk-big">الملف لسه مترفعش</div>');
  async function openItem(id) {
    const p = await api('/bank/' + id);
    BK.cur = p; dirty = false;
    $('#bkTitle').textContent = p.name; $('#bkErr').textContent = '';
    $('#bkInfo').innerHTML = `<div id="bkBig">${p.media.length ? big(p.media[0]) : ''}</div>
      ${p.media.length ? `<div class="bk-thumbs">${p.media.map((m, i) => `<div class="bk-th">
        <button type="button" data-big="${i}" aria-label="${m.kind === 'video' ? 'فيديو' : 'صورة'} ${i + 1}">${m.thumb || (m.kind === 'image' && m.file) ? `<img src="${src(m.thumb || m.file)}" alt="" loading="lazy">` : m.kind === 'video' ? 'فيديو' : 'صورة'}</button>
        ${m.file && !p.moved && !STAFF ? `<label title="يتنقل مع المنتج"><input type="checkbox" data-media="${m.id}" checked></label>` : ''}${m.kind === 'video' ? `<span class="vb">🎬${m.file ? '' : ' لسه'}</span>` : ''}</div>`).join('')}</div>` : ''}
      <div class="bk-prices">${p.prices.length ? `<b>أسعار المورد</b>${p.prices.map((x) => `<div><span translate="no">${esc(x.line || x.basis)}</span><b>${egp(x.price)}</b></div>`).join('')}` : 'المورد مكتبش سعر في البوست'}</div>
      ${p.posts.some((x) => x.text) ? `<details class="bk-posts"><summary>بوستات المورد (${num(p.posts_n)})</summary><div translate="no">${p.posts.map((x) => `<b>${esc(x.date.slice(0, 10))}</b><pre>${esc(x.text || '—')}</pre>`).join('')}</div></details>` : ''}
      ${p.done_at ? `<p class="muted">✔️ بياناته كملت — <span translate="no">${esc(p.done_by)}</span></p>` : ''}
      ${p.result ? resultHtml(p.result) : p.moved ? '<p class="muted">🚀 اتنقل لمنتجات الإعلانات</p>' : ''}`;
    form.reset();
    for (const k of DATA) el[k].value = p[k] ?? '';
    el.name.value = p.no_name ? '' : [p.name, p.name_edited ? '' : p.variant].filter(Boolean).join(' — ');
    for (const s of ['#bkData', '#bkMove', '#bkActs']) $(s)?.classList.toggle('hidden', p.moved);
    if (!STAFF) el.unit_cost.value = p.cost ?? '';
    profit();
    if (!dlg.open) dlg.showModal();
    $('.dlg-body', dlg).scrollTop = 0;
    if (STAFF) return;
    // آخر فرع وهدف اخترتهم بيتفتكروا
    let last = {}; try { last = JSON.parse(localStorage.getItem('bank_last') || '{}'); } catch {}
    if (last.goal) el.ad_goal.value = last.goal;
    if (!seBranches) seBranches = await api('/empire/branches').catch(() => null);
    if (el.se_branch.options.length <= 2) for (const b of seBranches || []) el.se_branch.add(new Option(`${b.name} (${b.id})`, String(b.id)));
    if (last.branch && !el.se_branch.value) el.se_branch.value = last.branch;
  }
  function profit() {
    const s = Number(el.sell_price.value), raw = STAFF ? BK.cur?.cost : el.unit_cost.value, c = raw === '' || raw == null ? null : Number(raw);
    const out = $('#bkProfit'); out.className = 'bk-profit';
    if (!s || c == null) { out.textContent = s ? 'مفيش تكلفة من المورد علشان المكسب يتحسب' : 'اكتب سعر البيع علشان تشوف مكسب القطعة'; return; }
    out.textContent = `مكسب القطعة ${egp(+(s - c).toFixed(2))} — قبل الإعلان والشحن والمرتجع`;
    out.classList.add(s > c ? 'pos' : 'neg');
  }
  const err = (t, x) => { $('#bkErr').textContent = '⚠️ ' + t; x?.focus(); };
  form.addEventListener('input', (e) => {
    $('#bkErr').textContent = '';
    if (DATA.includes(e.target.name)) dirty = true;
    if (['sell_price', 'unit_cost'].includes(e.target.name)) profit();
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
  $('#bkInfo').addEventListener('click', (e) => { const b = e.target.closest('[data-big]'); if (b) $('#bkBig').innerHTML = big(BK.cur.media[Number(b.dataset.big)]); });
  $('#bkActs').addEventListener('click', (e) => { const b = e.target.closest('[data-mark]'); if (b) act(b, async () => { await mark([BK.cur.id], b.dataset.mark); dlg.close(); }); });
  form.addEventListener('submit', (e) => { e.preventDefault(); if (!BK.cur.moved) $('#bkSave').click(); }); // Enter = حفظ
  $('#bkGo')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget, body = Object.fromEntries(new FormData(form));
    body.price = body.sell_price;
    body.media = $$('[data-media]:checked', dlg).map((x) => Number(x.dataset.media));
    if (!body.name.trim()) return err('اكتب اسم المنتج', el.name);
    if (!(Number(body.price) > 0)) return err('اكتب سعر البيع', el.sell_price);
    if (!body.se_branch) return err('اختار فرع Stores Empire', el.se_branch);
    if (body.unit_cost !== '' && Number(body.price) <= Number(body.unit_cost) && !await uiConfirm('سعر البيع مش أعلى من التكلفة — كل قطعة هتتباع بخسارة.', { title: 'تنقله برضه؟', ok: 'أيوه، انقله' })) return;
    btn.disabled = true;
    try {
      if (dirty) await save();
      const r = await api(`/bank/${BK.cur.id}/move`, { body });
      try { localStorage.setItem('bank_last', JSON.stringify({ branch: body.se_branch, goal: body.ad_goal })); } catch {}
      dlg.close(); toast(r.message); await load();
    } catch (x) { err(x.message); } finally { btn.disabled = false; }
  });
  if (STAFF) $('#bkFilters').gap.value = 'todo';
  // لو الصفحة اتفتحت على البنك قبل ما الملف ده يحمّل
  if (curTab === 'bank') load().catch(fail);
  if (STAFF) return;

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
