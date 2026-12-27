// الريفريش يرجّعك لنفس مكانك: التاب الفرعي والبحث والفلاتر — لليوزر ده وللتاب المفتوح في المتصفح بس (sessionStorage).
// قفل الصفحة أو الخروج بيمسحهم. التواريخ والأوردرات المتعلّم عليها والكلام اللي لسه متحفظش: عمرهم ما بيتحفظوا.
(() => {
  let who = 'x', pages = {};
  const seen = new Set(), el = (id) => document.getElementById(id), key = (k) => `keep:${who}:${k}`;
  const get = (k) => { try { return JSON.parse(sessionStorage.getItem(key(k))); } catch { return null; } };
  const set = (k, v) => { try { sessionStorage.setItem(key(k), JSON.stringify(v)); } catch { /* المتصفح قافل التخزين */ } };
  const def = (x) => (x.tagName === 'SELECT' ? ([...x.options].find((o) => o.defaultSelected) || x.options[0])?.value ?? '' : x.defaultValue);
  const on = (bar) => bar?.querySelector('[data-v].on')?.dataset.v;
  const fields = (t) => (pages[t].fields || []).map(el).filter(Boolean);

  // شريط «فيه فلتر شغال» فوق القسم
  function bar(section, active, clear) {
    let b = section.querySelector(':scope > .keep-bar');
    if (!active) { b?.remove(); return; }
    if (b) return;
    b = document.createElement('div'); b.className = 'keep-bar'; b.innerHTML = '<span>🔎 فيه فلتر شغال</span><button type="button" class="btn small ghost">✕ امسح الفلاتر</button>';
    b.lastChild.addEventListener('click', clear); section.prepend(b);
  }
  const fire = (x) => { for (const e of ['input', 'change']) x.dispatchEvent(new Event(e, { bubbles: true })); };
  function save(t) {
    if (!pages[t] || !seen.has(t)) return;
    set(t, { bars: Object.fromEntries((pages[t].bars || []).map((id) => [id, on(el(id))])), vals: Object.fromEntries(fields(t).map((x) => [x.id, x.value])) });
    const sec = document.querySelector(`[data-page="${t}"]`), act = fields(t).filter((x) => x.value !== def(x));
    if (sec) bar(sec, act.length > 0, () => { for (const x of act) { x.value = def(x); fire(x); } save(t); });
  }
  // أول مرة القسم يفتح بعد الريفريش (بعد ما بياناته تيجي): نفس اختياراتك كأنك دوست عليها
  function after(t) {
    if (!pages[t] || seen.has(t)) return;
    seen.add(t);
    const s = get(t); if (!s) return save(t);
    const moved = fields(t).filter((x) => { const v = s.vals?.[x.id]; if (v == null || v === x.value) return false; if (x.tagName === 'SELECT' && ![...x.options].some((o) => o.value === v)) return false; x.value = v; return true; });
    for (const [id, v] of Object.entries(s.bars || {})) if (v && v !== on(el(id))) el(id)?.querySelector(`[data-v="${CSS.escape(v)}"]`)?.click();
    moved.forEach(fire); save(t);
  }
  const later = (e) => { const t = e.target.closest?.('[data-page]')?.dataset.page; if (t && pages[t]) setTimeout(() => save(t), 0); };
  for (const e of ['click', 'input', 'change']) document.addEventListener(e, later);
  addEventListener('pagehide', () => seen.forEach(save));

  window.hxKeep = {
    start(user, map) { if (who !== user) seen.clear(); who = user; pages = map; }, after, get, set, bar,
    forget() { seen.clear(); try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('keep:')) sessionStorage.removeItem(k); } catch { /* */ } },
  };
})();
