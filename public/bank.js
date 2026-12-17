// ───── بنك المنتجات: رفع كتالوج المورد وفرزه ونقل المختار لمنتجات الإعلانات (السيرفر: src/jobs/bank.js) ─────
(() => {
  const BK = { tab: 'new', offset: 0, total: 0, rows: [], byKey: null, up: null, cur: null, seq: 0 };
  const src = (f) => `/media/bank/${esc(f)}`;
  const egp = (n) => `${num(n)} ج`;
  const fail = (e) => toast(e.message, true);
  const VERDICT = {
    untested: '⚪ لسه متجربش', good: '🟢 شغال', orders: '🟢 بيجيب أوردرات', costly: '🔴 الإعلان أغلى من المكسب',
    none: '🔴 صرف من غير أوردرات', messages: '🟡 رسايل — راجع المبيعات بنفسك',
  };

  // ═════ القايمة ═════
  function query() {
    const f = $('#bkFilters'), q = new URLSearchParams({ tab: BK.tab, offset: BK.offset });
    for (const k of ['q', 'min', 'max', 'gap', 'sort']) if (f[k].value.trim()) q.set(k, f[k].value.trim());
    if (f.since.value) q.set('since', new Date(Date.now() - Number(f.since.value) * 864e5).toISOString().slice(0, 10));
    return q;
  }
  async function load() {
    const n = ++BK.seq;
    const r = await api('/bank?' + query());
    if (n !== BK.seq) return; // فلتر أحدث سبق الرد ده
    if (!r.rows.length && r.offset && r.total) { BK.offset = Math.max(0, r.offset - r.page); return load(); }
    Object.assign(BK, { rows: r.rows, total: r.total, tabs: r.tabs, page: r.page, bank: r.bank });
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
    const mark = (s, t) => `<button type="button" data-mark="${s}" class="${p.status === s ? 'on' : ''}" aria-pressed="${p.status === s}">${t}</button>`;
    return `<article class="bk-card" data-id="${p.id}">
      <button type="button" class="bk-open">
        ${p.cover ? `<img class="bk-pic" src="${src(p.cover)}" alt="" loading="lazy">` : `<span class="bk-pic">${p.images || p.videos ? 'الصورة لسه مترفعتش' : 'من غير صورة'}</span>`}
        <span class="bk-body">
          <span class="bk-name${p.no_name ? ' off' : ''}"${p.no_name ? '' : ' translate="no"'}>${p.no_name ? 'محتاج اسم' : esc(p.name)}${p.variant ? ' — ' + esc(p.variant) : ''}</span>
          <span class="bk-cost">${cost}</span>
          <span class="bk-meta">${p.carton ? `الكرتونة ${num(p.carton)} · ` : ''}${num(p.images)} صورة${p.videos ? ` · ${num(p.videos)} فيديو` : ''}</span>
          <span class="bk-meta">${esc((p.last_seen || '').slice(0, 10))} · رقم ${p.ref}${p.posts_n > 1 ? ` · اتكرر ${num(p.posts_n)} مرات` : ''}</span>
        </span>
      </button>
      ${p.result ? resultHtml(p.result) : `<div class="bk-acts">${mark('yes', '✅ هنجربه')}${mark('later', '⏳ بعدين')}${mark('no', '❌ لأ')}</div>`}
    </article>`;
  }
  function render() {
    $$('#bkTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.v === BK.tab); $('small', b).textContent = num(BK.tabs[b.dataset.v]); });
    $('#bkSub').textContent = BK.bank ? `${num(BK.bank)} منتج في البنك — مفيش حاجة هنا بتتنشر غير لما تنقلها بنفسك` : 'كتالوج المورد للفرز — مفيش حاجة هنا بتتنشر غير لما تنقلها بنفسك';
    $('#bkVids').classList.toggle('hidden', BK.tab !== 'yes' || !BK.rows.length);
    const filtered = [...query().keys()].some((k) => !['tab', 'offset', 'sort'].includes(k));
    $('#bkList').innerHTML = BK.rows.map(card).join('') || `<div class="empty">${!BK.bank ? 'البنك فاضي — دوس «ارفع فولدر الكتالوج» واختار الفولدر من جهازك' : filtered ? 'مفيش منتجات بالفلتر ده' : 'مفيش منتجات هنا'}</div>`;
    foot();
  }
  function foot() {
    const n = BK.rows.length;
    $('#bkFoot').classList.toggle('hidden', !n);
    $('#bkPos').textContent = `${num(BK.offset + 1)} – ${num(BK.offset + n)} من ${num(BK.total)}`;
    $('#bkPrev').disabled = !BK.offset;
    $('#bkNext').disabled = BK.offset + n >= BK.total;
    $('#bkRest').classList.toggle('hidden', BK.tab !== 'new');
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

  // ═════ تفاصيل المنتج والنقل ═════
  const dlg = $('#bankDialog'), form = $('#bankForm');
  const big = (m) => (m.file ? (m.kind === 'video' ? `<video class="bk-big" src="${src(m.file)}" controls playsinline></video>` : `<img class="bk-big" src="${src(m.file)}" alt="">`)
    : m.thumb ? `<img class="bk-big" src="${src(m.thumb)}" alt="">` : '<div class="bk-big">الملف لسه مترفعش</div>');
  async function openItem(id) {
    const p = BK.cur = await api('/bank/' + id);
    const left = p.media.filter((m) => m.kind === 'video' && !m.file).length;
    $('#bkTitle').textContent = p.name; $('#bkErr').textContent = '';
    $('#bkInfo').innerHTML = `<div id="bkBig">${p.media.length ? big(p.media[0]) : ''}</div>
      ${p.media.length ? `<div class="bk-thumbs">${p.media.map((m, i) => `<div class="bk-th">
        <button type="button" data-big="${i}" aria-label="${m.kind === 'video' ? 'فيديو' : 'صورة'} ${i + 1}">${m.thumb || (m.kind === 'image' && m.file) ? `<img src="${src(m.thumb || m.file)}" alt="" loading="lazy">` : m.kind === 'video' ? 'فيديو' : 'صورة'}</button>
        ${m.file && !p.result ? `<label title="يتنقل مع المنتج"><input type="checkbox" data-media="${m.id}" checked></label>` : ''}${m.kind === 'video' ? `<span class="vb">🎬${m.file ? '' : ' لسه'}</span>` : ''}</div>`).join('')}</div>` : ''}
      ${left ? `<button type="button" class="btn small" id="bkOneVid">🎬 ارفع الفيديوهات (${num(left)})</button>` : ''}
      <div class="bk-prices">${p.prices.length ? `<b>أسعار المورد</b>${p.prices.map((x) => `<div><span translate="no">${esc(x.line || x.basis)}</span><b>${egp(x.price)}</b></div>`).join('')}` : 'المورد مكتبش سعر في البوست'}</div>
      ${p.posts.some((x) => x.text) ? `<details class="bk-posts"><summary>بوستات المورد (${num(p.posts_n)})</summary><div translate="no">${p.posts.map((x) => `<b>${esc(x.date.slice(0, 10))}</b><pre>${esc(x.text || '—')}</pre>`).join('')}</div></details>` : ''}
      ${p.result ? resultHtml(p.result) : ''}`;
    form.reset();
    form.elements.name.value = p.no_name ? '' : [p.name, p.variant].filter(Boolean).join(' — ');
    form.unit_cost.value = p.cost ?? ''; form.description.value = p.description;
    $('#bkMove').classList.toggle('hidden', !!p.result); $('#bkActs').classList.toggle('hidden', !!p.result);
    profit();
    if (!dlg.open) dlg.showModal();
    $('.dlg-body', dlg).scrollTop = 0;
    // آخر فرع وهدف اخترتهم بيتفتكروا
    let last = {}; try { last = JSON.parse(localStorage.getItem('bank_last') || '{}'); } catch {}
    if (last.goal) form.ad_goal.value = last.goal;
    if (!seBranches) seBranches = await api('/empire/branches').catch(() => null);
    if (form.se_branch.options.length <= 2) for (const b of seBranches || []) form.se_branch.add(new Option(`${b.name} (${b.id})`, String(b.id)));
    if (last.branch && !form.se_branch.value) form.se_branch.value = last.branch;
  }
  function profit() {
    const s = Number(form.price.value), c = form.unit_cost.value === '' ? null : Number(form.unit_cost.value);
    const el = $('#bkProfit'); el.className = 'bk-profit';
    if (!s || c == null) { el.textContent = 'اكتب سعر البيع علشان تشوف مكسب القطعة'; return; }
    el.textContent = `مكسب القطعة ${egp(+(s - c).toFixed(2))} — قبل الإعلان والشحن والمرتجع`;
    el.classList.add(s > c ? 'pos' : 'neg');
  }
  form.addEventListener('input', (e) => { $('#bkErr').textContent = ''; if (['price', 'unit_cost'].includes(e.target.name)) profit(); });
  form.elements.name.addEventListener('change', () => {
    const p = BK.cur, name = form.elements.name.value.trim();
    if (name && p?.no_name) api('/bank/' + p.id, { method: 'PUT', body: { name } }).then(() => { p.no_name = 0; $('#bkTitle').textContent = name; load(); }).catch(fail);
  });
  $('#bkInfo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-big]');
    if (b) $('#bkBig').innerHTML = big(BK.cur.media[Number(b.dataset.big)]);
    if (e.target.closest('#bkOneVid')) videos(BK.cur.media.filter((m) => m.kind === 'video' && !m.file), BK.cur.id);
  });
  async function transfer(btn) {
    const body = Object.fromEntries(new FormData(form));
    body.media = $$('[data-media]:checked', dlg).map((x) => Number(x.dataset.media));
    const err = (t, el) => { $('#bkErr').textContent = '⚠️ ' + t; el?.focus(); };
    if (!body.name.trim()) return err('اكتب اسم المنتج', form.elements.name);
    if (!(Number(body.price) > 0)) return err('اكتب سعر البيع', form.price);
    if (!body.se_branch) return err('اختار فرع Stores Empire', form.se_branch);
    if (body.unit_cost !== '' && Number(body.price) <= Number(body.unit_cost) && !await uiConfirm('سعر البيع مش أعلى من التكلفة — كل قطعة هتتباع بخسارة.', { title: 'تنقله برضه؟', ok: 'أيوه، انقله' })) return;
    btn.disabled = true;
    try {
      const r = await api(`/bank/${BK.cur.id}/move`, { body });
      try { localStorage.setItem('bank_last', JSON.stringify({ branch: body.se_branch, goal: body.ad_goal })); } catch {}
      dlg.close(); toast(r.message); await load();
    } catch (e) { err(e.message); } finally { btn.disabled = false; }
  }
  $('#bkGo').addEventListener('click', (e) => transfer(e.currentTarget));
  form.addEventListener('submit', (e) => { e.preventDefault(); if (!BK.cur.result) transfer($('#bkGo')); }); // Enter
  $('#bkActs').addEventListener('click', (e) => { const b = e.target.closest('[data-mark]'); if (b) act(b, async () => { await mark([BK.cur.id], b.dataset.mark); dlg.close(); }); });

  // ═════ رفع الفولدر ═════
  // بعد ما تختار الفولدر: البيانات ← المعاينات الصغيرة ← الصور. الفيديوهات بعدين للي تختاره. اللي اترفع قبل كده مبيترفعش تاني.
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
    const rows = cat.rows.map((r) => ({
      ref: r.id, ids: [...new Set([...(r.ids || []), ...(r.post_ids || []), ...(r.anchors || [])])], name: r.name, variant: r.variant, code: r.code,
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
    BK.byKey = byKey;
    return { rows, source: root.replace(/\s*\d{4}-\d{2}-\d{2}.*$/, '').trim() || root };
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
        if (BK.up?.stop || i >= 6 || /المساحة|سجّل دخول|مترفعش/.test(e.message)) throw e;
        await wait(2000 * (i + 1));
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
    try {
      const msg = await fn();
      const stopped = BK.up.stop;
      progress(stopped ? 'الرفع وقف' : '✅ الرفع خلص', 1, 1, stopped ? 'اختار نفس الفولدر تاني وهيكمّل من مكانه' : msg + (BK.up.lost ? ` · ${num(BK.up.lost)} ملف مترفعش` : ''));
    } catch (e) {
      progress('⚠️ الرفع وقف', 0, 1, `${e.message} — اختار نفس الفولدر تاني وهيكمّل من مكانه`);
    } finally { BK.up = null; $('#bkStop').classList.add('hidden'); load().catch(() => {}); }
  }
  async function space(items) {
    const need = items.reduce((n, x) => n + x.file.size, 0), { free } = await api('/bank/space');
    if (free != null && need > free) throw new Error(`المساحة على السيرفر مش كفاية: محتاجين ${mb(need)} والمتاح ${mb(free)}`);
  }
  const importFolder = (files) => busy(async () => {
    progress('بيقرا الفولدر…', 0, 1);
    const { rows, source } = await readFolder(files);
    const media = []; let added = 0, updated = 0;
    for (let i = 0; i < rows.length; i += 50) {
      if (BK.up.stop) return '';
      const r = await retry(() => api('/bank/import', { body: { source, rows: rows.slice(i, i + 50) } }));
      added += r.added; updated += r.updated; media.push(...r.media.map((m) => ({ ...m, ...BK.byKey.get(m.key), hasFile: m.file, hasThumb: m.thumb })));
      progress('بيرفع البيانات', i + 50, rows.length, `${num(Math.min(i + 50, rows.length))} من ${num(rows.length)} منتج`);
    }
    await load();
    const isImg = new Set(rows.flatMap((r) => r.media.filter((m) => m.kind === 'image').map((m) => m.key)));
    const thumbs = media.filter((m) => m.thumb && !m.hasThumb).map((m) => ({ field: 't' + m.id, file: m.thumb }));
    const imgs = media.filter((m) => m.file && !m.hasFile && isImg.has(m.key)).map((m) => ({ field: 'f' + m.id, file: m.file }));
    const lost = media.filter((m) => isImg.has(m.key) && !m.hasFile && !m.file).length;
    await space([...thumbs, ...imgs]);
    await send('بيرفع المعاينات — تقدر تبدأ الفرز', thumbs);
    await load();
    if (!BK.up.stop) await send('بيرفع الصور الأصلية — كمّل فرز عادي، بس متقفلش الصفحة', imgs);
    return `${num(added)} منتج جديد · ${num(updated)} اتحدّث · ${num(thumbs.length + imgs.length)} ملف${lost ? ` · ${num(lost)} صورة مش موجودة في الفولدر` : ''}`;
  });
  // فيديوهات منتجات مختارة: لو الصفحة اتقفلت من وقت ما اخترت الفولدر بنطلبه تاني (من غير ما يترفع تاني)
  async function videos(list, reopen) {
    if (!list.length) return toast('مفيش فيديوهات ناقصة');
    if (!BK.byKey) { BK.want = () => videos(list, reopen); toast('اختار فولدر الكتالوج علشان ناخد منه الفيديوهات'); $('#bkFolder').click(); return; }
    await busy(async () => {
      const items = list.map((m) => ({ field: 'f' + m.id, file: BK.byKey.get(m.key)?.file })).filter((x) => x.file);
      if (!items.length) throw new Error('الفيديوهات مش موجودة في الفولدر ده');
      await space(items);
      await send('بيرفع الفيديوهات', items);
      return `${num(items.length)} فيديو`;
    });
    if (reopen && dlg.open && BK.cur?.id === reopen) { // نحدّث الصور بس — اللي كتبته في الخانات يفضل زي ما هو
      const keep = Object.fromEntries(new FormData(form)), off = new Set($$('[data-media]:not(:checked)', dlg).map((x) => x.dataset.media));
      await openItem(reopen).catch(fail);
      for (const [k, v] of Object.entries(keep)) form.elements[k].value = v;
      $$('[data-media]', dlg).forEach((x) => { if (off.has(x.dataset.media)) x.checked = false; });
      profit(); toast('الفيديوهات اترفعت ✅');
    }
  }
  $('#bkPick').addEventListener('click', () => { if (BK.up) return toast('فيه رفع شغال دلوقتي — استنى لما يخلص', true); BK.want = null; $('#bkFolder').click(); });
  $('#bkVids').addEventListener('click', (e) => act(e.currentTarget, async () => { await videos(await api('/bank/videos')); }));
  $('#bkStop').addEventListener('click', () => { if (BK.up) { BK.up.stop = true; $('#bkUpT').textContent = 'بيوقف…'; } });
  $('#bkFolder').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    const want = BK.want; BK.want = null;
    if (!want) return importFolder(files);
    try { await readFolder(files); } catch (x) { return fail(x); }
    want();
  });
  window.addEventListener('beforeunload', (e) => { if (BK.up) e.preventDefault(); });
})();
