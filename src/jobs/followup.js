// شيت المتابعة اليومي (بيتبعت في جروب تليجرام المتابعة): نلاقي فواتيرنا فيه ونحط موقف كل أوردر
// عمود «الملاحظة» نص حر: «استلم» / «استلم 250» / «تدوير» / «لاغي» / «رفض ودفع» / «رفض ورفض» / «مغلق» / «لأيرد رد استلم» …
// الخانة الفاضية = خرج للتوصيل ولسه مفيش موقف.
const { db, log } = require('../db');
const outcomes = require('./outcomes');

const norm = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/\s+/g, ' ').trim();
const local10 = (p) => { const d = String(p || '').replace(/[٠-٩]/g, (x) => '٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : null; };

// نص الملاحظة ← { outcome, qty, collected } أو null لو مش مفهوم
function parseNote(raw, amount) {
  let t = norm(raw);
  if (!t) return { outcome: 'out_for_delivery' };
  // «لأيرد رد X» = مردش وبعدين رد وقال X → ناخد آخر كلام
  const m = t.match(/لا ?يرد\s+رد\s*(.*)$/);
  if (m) { t = m[1].trim(); if (!t) return { outcome: 'no_answer' }; }
  const nums = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (/^(لاغي|الغاء|ملغي|اتلغى|كنسل)/.test(t)) return { outcome: 'cancelled' };
  if (/رفض\s*و\s*دفع|دفع\s*(ال)?شحن/.test(t)) return { outcome: 'refused_paid', collected: nums[0] ?? null };
  if (/رفض/.test(t)) return { outcome: 'refused' };
  if (/تهرب|هرب/.test(t)) return { outcome: 'evaded' };
  if (/تدوير|بكره|بكرا|تاجيل|مؤجل|ميعاد/.test(t)) return { outcome: 'postponed' };
  if (/مغلق|مقفول|قافل/.test(t)) return { outcome: 'closed' };
  if (/لا ?يرد|مردش|لم يرد|مبيردش/.test(t)) return { outcome: 'no_answer' };
  if (/^استلم|^اتسلم|^تسليم|^تم التسليم/.test(t)) {
    const q = t.match(/(\d+)\s*(قطع|قطعه|حته|حتة|حتت)/);
    if (q) return { outcome: 'partial', qty: Number(q[1]), collected: nums.find((n) => n !== Number(q[1])) ?? null };
    const paid = nums.find((n) => n >= 20);
    if (paid != null && amount && paid < amount - 1) return { outcome: 'delivered_less', collected: paid };
    return { outcome: 'delivered', collected: paid ?? null };
  }
  return null;
}

// الشيت ← تحديث المواقف. بيرجّع ملخص للرد في الجروب
async function apply(sheets, { dry = false } = {}) {
  const ss = require('./seStatus');
  const res = { rows: 0, ours: 0, byOutcome: {}, unknown: [], kept: [], notFound: 0, reset: 0, resetOthers: 0, resetFail: [], resetList: [], resetOthersList: [] };
  // تدوير / مغلق / لم يرد / تهرب ← الفاتورة ترجع «لم يتم التأكيد» في Stores Empire (حتى لو مش أوردرنا)
  const resetSE = async (serial, label, oc, list) => {
    if (dry) return true;
    try {
      const r = await ss.resetInvoice(serial);
      list.push(`${label ? label + ' — ' : ''}${serial} — ${outcomes.OUTCOMES[oc]?.label || oc} — كانت «${r.prev}»`);
      return true;
    } catch (e) { res.resetFail.push(`${label || serial}: ${e.message}`); return false; }
  };
  const links = db.prepare('SELECT order_id, serial FROM se_links WHERE serial IS NOT NULL').all();
  const bySerial = new Map(links.map((l) => [String(l.serial).toUpperCase(), l.order_id]));
  const orders = db.prepare("SELECT order_id, name, amount, details FROM shopify_orders WHERE cancelled=0 AND created_at >= datetime('now','-60 days')").all();
  const byPhone = new Map();
  for (const o of orders) { const p = local10(JSON.parse(o.details || '{}').phone); if (p) byPhone.set(p, byPhone.has(p) ? null : o); }
  const byId = new Map(orders.map((o) => [o.order_id, o]));

  for (const sh of sheets) {
    const hi = sh.rows.findIndex((r) => r.some((c) => norm(c) === 'رقم الفاتوره'));
    if (hi < 0) continue;
    const H = sh.rows[hi].map(norm);
    const col = (name) => H.findIndex((h) => h === norm(name));
    const cSerial = col('رقم الفاتورة'), cPhone = col('رقم الهاتف'), cAmount = col('اجمالي السعر'), cNote = col('الملاحظة');
    for (const r of sh.rows.slice(hi + 1)) {
      const serial = String(r[cSerial] ?? '').trim().toUpperCase();
      if (!serial) continue;
      res.rows++;
      let oid = bySerial.get(serial);
      if (!oid && cPhone >= 0) { const o = byPhone.get(local10(r[cPhone])); if (o) oid = o.order_id; }
      if (!oid) {
        res.notFound++;
        const pn = parseNote(cNote >= 0 ? r[cNote] : null, Number(r[cAmount]) || 0);
        if (pn && ss.RESET.includes(pn.outcome) && (await resetSE(serial, null, pn.outcome, res.resetOthersList))) res.resetOthers++;
        continue;
      }
      res.ours++;
      const ord = byId.get(oid) || db.prepare('SELECT order_id, name, amount FROM shopify_orders WHERE order_id=?').get(oid);
      const note = cNote >= 0 ? r[cNote] : null;
      const p = parseNote(note, Number(r[cAmount]) || Number(ord?.amount) || 0);
      if (!p) { res.unknown.push(`${ord?.name || serial} (${serial}): «${String(note).trim()}»`); continue; }
      // موقف نهائي متسجل قبل كده مش بيتغيّر لموقف مؤقت
      const cur = outcomes.getOutcome(oid);
      if (cur && outcomes.OUTCOMES[cur.outcome]?.final && !outcomes.OUTCOMES[p.outcome]?.final) { res.kept.push(`${ord?.name} (${outcomes.OUTCOMES[cur.outcome].label})`); continue; }
      res.byOutcome[p.outcome] = (res.byOutcome[p.outcome] || 0) + 1;
      if (ss.RESET.includes(p.outcome)) {
        // يرجع «لم يتم التأكيد» هنا وهناك (من غير موقف عندنا)
        if (!dry) db.prepare('DELETE FROM order_outcomes WHERE order_id=?').run(oid);
        if (await resetSE(serial, ord?.name, p.outcome, res.resetList)) res.reset++;
        continue;
      }
      if (!dry) {
        const tomorrow = new Date(Date.now() + 26 * 3600e3).toISOString().slice(0, 10);
        try { outcomes.setOutcome(oid, { ...p, postponed_to: p.outcome === 'postponed' ? tomorrow : null, note: note ? `من الشيت: ${String(note).trim()}` : 'من الشيت: خرج للتوصيل' }); }
        catch (e) { res.unknown.push(`${ord?.name || serial}: ${e.message}`); }
      }
    }
  }
  return res;
}

function summary(res, fileName) {
  const O = outcomes.OUTCOMES;
  const resetLine = res.reset || res.resetOthers || res.resetFail.length
    ? `\n\n🔄 رجعت «لم يتم التأكيد» (تدوير / مغلق / لم يرد / تهرب):
• على الموقعين (لوحتنا + Stores Empire): ${res.reset}${res.resetList.length ? '\n   ' + res.resetList.join('\n   ') : ''}
• على Stores Empire بس: ${res.resetOthers}${res.resetOthersList.length ? '\n   ' + res.resetOthersList.join('\n   ') : ''}${res.resetFail.length ? `\n⚠️ مقدرتش أرجّع: ${res.resetFail.slice(0, 15).join('، ')}` : ''}` : '';
  const lines = Object.entries(res.byOutcome).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${O[k]?.icon || ''} ${O[k]?.label || k}: ${n}`);
  return `📋 قريت الشيت${fileName ? ` «${fileName}»` : ''}
${res.rows} فاتورة — ${res.ours} بتوعنا${res.notFound ? ` (${res.notFound} مش بتوعنا)` : ''}
${lines.length ? '\n' + lines.join('\n') : ''}${res.kept.length ? `\n\n🔒 سبت موقفهم النهائي زي ما هو: ${res.kept.join('، ')}` : ''}${resetLine}${res.unknown.length ? `\n\n❓ مش فاهم الموقف — حطه من اللوحة:\n• ${res.unknown.slice(0, 20).join('\n• ')}` : ''}`;
}

// صورة أو PDF للشيت ← Claude يقرا الجدول ← نفس شكل الإكسيل
async function extractRows(buf, mime) {
  const claude = require('../clients/claude');
  const block = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: buf.toString('base64') } };
  const out = await claude.ask({
    maxTokens: 12000,
    system: 'بتقرا جداول شيتات شحن مصرية بدقة. رد JSON بس.',
    messages: [{ role: 'user', content: [block, { type: 'text', text: `ده شيت متابعة توصيل. طلّع كل صف فيه رقم فاتورة:
- serial: رقم الفاتورة زي ما هو بالظبط (حروف وأرقام، مثلاً D12626193 أو A1232675)
- phone: رقم الهاتف (الأرقام بس)
- amount: اجمالي السعر (رقم)
- note: خانة «الملاحظة» / الموقف زي ما هي مكتوبة بالظبط — ولو فاضية اكتب ""
متخمّنش حاجة مش مكتوبة، ومتصلّحش الإملاء.
{"rows":[{"serial":"…","phone":"…","amount":0,"note":"…"}]}` }] }],
  });
  const rows = (claude.extractJson(out)?.rows || []).filter((r) => r && r.serial);
  return [{ name: 'من الصورة', rows: [['رقم الفاتورة', 'رقم الهاتف', 'اجمالي السعر', 'الملاحظة'], ...rows.map((r) => [String(r.serial).trim(), String(r.phone || ''), Number(r.amount) || null, r.note || null])] }];
}

// أي ملف شيت (Excel / PDF / صورة) ← جداول
async function readAny(buf, name, mime) {
  if (/\.xlsx$/i.test(name || '') || /spreadsheetml/.test(mime || '')) return require('../xlsxRead').read(buf);
  if (/\.pdf$/i.test(name || '') || mime === 'application/pdf') return extractRows(buf, 'application/pdf');
  const m = /^image\/(jpeg|png|webp|gif)$/.test(mime || '') ? mime : /\.png$/i.test(name || '') ? 'image/png' : /\.webp$/i.test(name || '') ? 'image/webp' : 'image/jpeg';
  return extractRows(buf, m);
}

// رسالة طويلة ← أجزاء (تليجرام حده 4096 حرف)
async function sendLong(chatId, text) {
  const tg = require('../clients/telegram');
  const parts = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if ((cur + '\n' + line).length > 3800) { parts.push(cur); cur = line; } else cur = cur ? cur + '\n' + line : line;
  }
  if (cur) parts.push(cur);
  for (const p of parts) await tg.call('sendMessage', { chat_id: chatId, text: p });
}

// ملف من تليجرام (مستند أو صورة)
async function fromTelegram(doc, chatId) {
  const tg = require('../clients/telegram');
  const settings = require('../settings');
  const name = doc.file_name || 'صورة', mime = doc.mime_type || (doc.width ? 'image/jpeg' : '');
  if (!/\.(xlsx|pdf|jpe?g|png|webp)$/i.test(name) && !/^(image\/|application\/pdf|application\/vnd\.openxmlformats)/.test(mime)) {
    return tg.call('sendMessage', { chat_id: chatId, text: 'ابعتي الشيت Excel أو PDF أو صورة 🙏' });
  }
  await require('./tracking').sync({ linkLimit: 80, refreshLimit: 0 }).catch(() => {}); // نتأكد إن أرقام الفواتير الجديدة اتربطت
  const f = await tg.call('getFile', { file_id: doc.file_id });
  const r = await fetch(`https://api.telegram.org/file/bot${settings.get('telegram_token')}/${f.file_path}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const res = await apply(await readAny(buf, name, mime));
  log('info', `شيت المتابعة «${name}»: ${res.ours} من ${res.rows} — ${JSON.stringify(res.byOutcome)}`);
  const imgNote = /xlsx/i.test(name) || /spreadsheetml/.test(mime) ? '' : '\n\n🔎 الشيت ده اتقرا من صورة/PDF — راجعي الأرقام لو حاجة غريبة';
  await sendLong(chatId, summary(res, name) + imgNote);
}

module.exports = { parseNote, apply, summary, fromTelegram, readAny, sendLong };
