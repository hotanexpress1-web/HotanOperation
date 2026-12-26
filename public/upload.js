// ───── الرفع ببروجريس بار: صورة أو فيديو كل ملف بتبان وهو بيترفع ─────
// مشترك بين لوحة الإعلانات والأوبريشن (بنك المنتجات).
// hxUpload(url, formData, files): زي fetch بالظبط (بترجع ok / status / json) بس بتعرض لوحة فيها كل ملف ونسبته.
// الملفات بتتبعت بنفس ترتيبها في طلب واحد، فنسبة كل ملف بتتحسب من عدد البايتات اللي طلعت من الجهاز.
(() => {
  const jobs = new Set();
  const isVid = (f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  const mb = (b) => (b / 1048576).toLocaleString('en', { maximumFractionDigits: b < 10485760 ? 1 : 0 });
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  // النص اللي بيتغير مع كل بايت: نكتبه بس لو اتغير
  const put = (n, t) => { if (n._t !== t) { n._t = t; n.textContent = t; } };

  const box = mk('section', 'up-box');
  box.setAttribute('popover', 'manual');
  box.setAttribute('aria-label', 'الرفع');

  // لو فيه نافذة مفتوحة اللوحة لازم تبقى جواها، وإلا هتبقى وراها ومبتتداسش
  function place() {
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (box.parentNode !== host) host.appendChild(box);
    if (box.showPopover && !box.matches(':popover-open')) box.showPopover();
  }
  document.addEventListener('close', () => { if (jobs.size) place(); }, true);
  window.addEventListener('beforeunload', (e) => { if ([...jobs].some((j) => j.live)) e.preventDefault(); });

  function remove(job) {
    if (!jobs.delete(job)) return;
    job.el.remove();
    job.rows.forEach((r) => URL.revokeObjectURL(r.url));
    if (!jobs.size) box.remove();
  }

  function build(files) {
    const el = mk('div', 'up-job'), head = mk('div', 'up-head'), title = mk('b'), pct = mk('span', 'up-pct');
    const x = mk('button', 'btn small ghost', 'إلغاء'); x.type = 'button';
    title.setAttribute('role', 'status');
    pct.dir = 'ltr';
    head.append(title, pct, x);
    const list = mk('div', 'up-list');
    const rows = files.map((f) => {
      const row = mk('div', 'up-row'), pic = mk('div', 'up-pic'), url = URL.createObjectURL(f), v = isVid(f);
      const m = mk(v ? 'video' : 'img');
      if (v) { m.muted = true; m.playsInline = true; m.preload = 'metadata'; m.src = url + '#t=0.5'; } else { m.alt = ''; m.src = url; }
      m.onerror = () => m.remove(); // نوع المتصفح مبيعرفش يعرضه: الأيقونة اللي وراه بتبان
      pic.append(mk('span', 'up-ico', v ? '🎬' : '🖼'), m);
      if (v) pic.append(mk('span', 'vbadge', '▶'));
      const name = mk('div', 'up-name', f.name); name.setAttribute('translate', 'no'); name.dir = 'auto';
      const bar = mk('div', 'up-bar'), fill = mk('i');
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', f.name); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
      bar.append(fill);
      const info = mk('div', 'up-info'), st = mk('span'), sz = mk('span'); sz.dir = 'ltr'; sz.setAttribute('translate', 'no');
      info.append(st, sz);
      const main = mk('div', 'up-main'); main.append(name, bar, info);
      row.append(pic, main); list.append(row);
      return { f, url, row, bar, fill, st, sz };
    });
    el.append(head, list);
    const job = { el, rows, title, pct, x, live: true };
    jobs.add(job); box.append(el); place();
    return job;
  }

  function paint(job, frac) {
    const total = job.rows.reduce((n, r) => n + r.f.size, 0);
    let left = frac * total, cur = null;
    for (const r of job.rows) {
      const got = Math.min(r.f.size, Math.max(0, left)); left -= r.f.size;
      const p = frac >= 1 || !r.f.size ? 100 : Math.floor(100 * got / r.f.size);
      const on = p > 0 && p < 100;
      if (on) cur = r;
      r.fill.style.width = p + '%'; r.bar.setAttribute('aria-valuenow', p);
      r.row.classList.toggle('on', on);
      put(r.st, p >= 100 ? 'اترفع' : on ? p + '%' : 'مستني دوره');
      put(r.sz, on ? `${mb(got)} / ${mb(r.f.size)} MB` : `${mb(r.f.size)} MB`);
    }
    put(job.pct, Math.floor(100 * frac) + '%');
    if (cur && job.cur !== cur) { job.cur = cur; cur.row.scrollIntoView({ block: 'nearest' }); }
    place();
  }

  function finish(job, ok, msg) {
    job.live = false;
    job.el.classList.remove('saving'); job.el.classList.add(ok ? 'ok' : 'bad');
    put(job.title, ok ? '✅ الرفع خلص' : msg);
    if (!ok) { put(job.pct, ''); job.rows.forEach((r) => { r.row.classList.remove('on'); put(r.st, 'مترفعش'); }); }
    job.x.hidden = false; job.x.textContent = 'إخفاء'; job.x.onclick = () => remove(job);
    setTimeout(() => remove(job), ok ? 2500 : 12000);
  }

  window.hxUpload = (url, body, files) => new Promise((resolve, reject) => {
    const job = build(files), xhr = new XMLHttpRequest();
    put(job.title, files.length === 1 ? 'بيرفع الملف' : files.length === 2 ? 'بيرفع ملفين' : `بيرفع ${files.length} ${files.length > 10 ? 'ملف' : 'ملفات'}`);
    paint(job, 0);
    let lock = null;
    navigator.wakeLock?.request('screen').then((l) => { if (job.live) lock = l; else l.release(); }).catch(() => {}); // الموبايل مينامش في نص الرفع
    const saving = () => {
      if (!job.live || job.el.classList.contains('saving')) return;
      paint(job, 1);
      job.el.classList.add('saving'); put(job.title, 'اترفع — بيتحفظ');
      job.x.hidden = true; // الملفات وصلت السيرفر: الإلغاء مبقاش بيمنع الحفظ
    };
    const fail = (msg, cancelled) => { lock?.release().catch(() => {}); finish(job, false, msg); reject(Object.assign(new Error(msg), { cancelled })); };
    xhr.upload.onprogress = (e) => { if (!e.lengthComputable || !job.live) return; if (e.loaded >= e.total) saving(); else paint(job, e.loaded / e.total); };
    xhr.upload.onload = saving;
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      const ok = xhr.status >= 200 && xhr.status < 300;
      lock?.release().catch(() => {});
      if (ok) paint(job, 1);
      finish(job, ok, xhr.status === 413 ? 'الملفات أكبر من المسموح' : data.error || 'الملفات مترفعتش');
      resolve({ ok, status: xhr.status, json: async () => data });
    };
    xhr.onerror = () => fail('النت قطع أو السيرفر مردش — جرّب تاني');
    xhr.onabort = () => fail('الرفع اتلغى', true);
    job.x.onclick = () => xhr.abort();
    xhr.open('POST', url);
    xhr.send(body);
  });
})();

// ───── بكرة الماوس متغيّرش أي رقم (أو قايمة) متعلّم عليه: الخانة بتسيب التركيز والصفحة بتتحرك عادي — في أي مكان في الموقع ─────
document.addEventListener('wheel', () => {
  const el = document.activeElement;
  if (el?.matches?.('input[type=number], select')) el.blur();
}, { capture: true, passive: true });
