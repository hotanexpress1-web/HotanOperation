// قسم المستخدمين: اليوزرات والصلاحيات + الحضور والانصراف + السلف والحوافز + حسبة المرتب
const crypto = require('crypto');
const settings = require('../settings');
const { db, log, SECTIONS, nowUtc, cairoDay, toDate, cairoToUtc, cairoHM, monthOf, round2, ledgerAdd, ledgerDelete } = require('./db');

// ───── كلمات السر ─────
function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function checkPass(pw, stored) {
  const [salt, h] = String(stored || '').split(':');
  if (!salt || !h) return false;
  const a = crypto.scryptSync(String(pw), salt, 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ───── اليوزرات ─────
const ADMIN = { id: 0, username: 'admin', name: 'الأدمن', is_admin: 1, is_accountant: 0, sections: SECTIONS.map((s) => s.key), active: 1, main: true };
const SEC_KEYS = SECTIONS.map((s) => s.key);
function parseSections(s) { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((k) => SEC_KEYS.includes(k)) : []; } catch { return []; } }
function pub(u) {
  if (!u) return null;
  if (u.id === 0) return { ...ADMIN };
  const { pass_hash, ...rest } = u;
  return { ...rest, sections: rest.is_admin ? SEC_KEYS.slice() : parseSections(u.sections) };
}
const getUser = (id) => pub(db.prepare('SELECT * FROM op_users WHERE id=?').get(id));
// يقدر يشوف القسم؟ (الأدمن كل حاجة · المحاسب بيشوف المستخدمين علشان السلف والمرتبات)
function canSee(u, sec) {
  if (!u) return false;
  if (u.is_admin) return true;
  if (sec === 'users' && u.is_accountant) return true;
  return (u.sections || []).includes(sec);
}
const isMoneyUser = (u) => !!(u && (u.is_admin || u.is_accountant));

function cleanUser(body, isNew) {
  const out = {};
  if (isNew || 'username' in body) {
    out.username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(out.username)) throw new Error('اسم المستخدم: حروف إنجليزي صغيرة وأرقام بس (٣ حروف على الأقل)');
    if (out.username === 'admin') throw new Error('الاسم ده محجوز للأدمن الرئيسي');
  }
  if (isNew || 'name' in body) { out.name = String(body.name || '').trim().slice(0, 80); if (!out.name) throw new Error('اكتب اسم الموظف'); }
  if ('emp_no' in body) out.emp_no = String(body.emp_no ?? '').trim().slice(0, 20) || null;
  if ('is_admin' in body) out.is_admin = body.is_admin ? 1 : 0;
  if ('is_accountant' in body) out.is_accountant = body.is_accountant ? 1 : 0;
  if ('sections' in body) out.sections = JSON.stringify((Array.isArray(body.sections) ? body.sections : []).filter((k) => SEC_KEYS.includes(k)));
  if ('daily_hours' in body) { const h = Number(body.daily_hours); if (!(h > 0 && h <= 24)) throw new Error('ساعات الشغل في اليوم: رقم من 1 لـ 24'); out.daily_hours = h; }
  if ('salary' in body) { const s = Number(body.salary); if (!(s >= 0)) throw new Error('المرتب: رقم'); out.salary = s; }
  if ('day_off' in body) { const d = Number(body.day_off); if (![-1, 0, 1, 2, 3, 4, 5, 6].includes(d)) throw new Error('يوم الإجازة غلط'); out.day_off = d; }
  if ('start_date' in body) { const d = String(body.start_date || '').trim(); if (d && !/^\d{4}-\d\d-\d\d$/.test(d)) throw new Error('تاريخ البداية غلط'); out.start_date = d || null; }
  if ('bank_cost' in body) out.bank_cost = body.bank_cost ? 1 : 0;
  if ('active' in body) out.active = body.active ? 1 : 0;
  if (isNew || body.password) {
    const pw = String(body.password || '');
    if (pw.length < 6) throw new Error('كلمة السر ٦ حروف على الأقل');
    out.pass_hash = hashPass(pw);
  }
  if (out.emp_no) {
    const dup = db.prepare('SELECT name FROM op_users WHERE emp_no=? AND id<>?').get(out.emp_no, Number(body.id) || 0);
    if (dup) throw new Error(`رقم الموظف ${out.emp_no} متاخد لـ «${dup.name}»`);
  }
  return out;
}
function createUser(body) {
  const f = cleanUser(body, true);
  if (db.prepare('SELECT 1 FROM op_users WHERE username=?').get(f.username)) throw new Error('اسم المستخدم ده موجود');
  if (!f.start_date) f.start_date = cairoDay();
  const keys = Object.keys(f);
  const id = db.prepare(`INSERT INTO op_users (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`).run(f).lastInsertRowid;
  log('info', `الأوبريشن: موظف جديد ${f.username}`);
  return getUser(id);
}
function updateUser(id, body) {
  const u = db.prepare('SELECT * FROM op_users WHERE id=?').get(id);
  if (!u) throw new Error('الموظف مش موجود');
  const f = cleanUser({ ...body, id }, false);
  if (f.username && f.username !== u.username && db.prepare('SELECT 1 FROM op_users WHERE username=? AND id<>?').get(f.username, id)) throw new Error('اسم المستخدم ده موجود');
  const keys = Object.keys(f);
  if (keys.length) db.prepare(`UPDATE op_users SET ${keys.map((k) => k + '=@' + k).join(',')} WHERE id=@_id`).run({ ...f, _id: id });
  // اتقفل أو كلمة السر اتغيرت ← يخرج من كل الأجهزة
  if (f.active === 0 || f.pass_hash) db.prepare('DELETE FROM op_sessions WHERE user_id=?').run(id);
  return getUser(id);
}

// ───── الحضور والانصراف ─────
const OPEN_MAX_H = 20; // دخول أقدم من كده ومتقفلش = «نسي الانصراف»
function openSession(userId) {
  const s = db.prepare('SELECT * FROM op_attendance WHERE user_id=? AND out_at IS NULL ORDER BY in_at DESC LIMIT 1').get(userId);
  if (!s) return null;
  return Date.now() - toDate(s.in_at) < OPEN_MAX_H * 3600000 ? s : null;
}
function checkIn(user) {
  if (!user?.id) throw new Error('الأدمن الرئيسي مالوش حضور — اعمل لنفسك يوزر موظف');
  if (openSession(user.id)) throw new Error('إنت مسجل حضور بالفعل — سجّل انصراف الأول');
  const at = nowUtc();
  db.prepare('INSERT INTO op_attendance (user_id, day, in_at) VALUES (?,?,?)').run(user.id, cairoDay(toDate(at)), at);
  return { at };
}
// قبل الانصراف: فحوصات الأقسام التانية (متابعة الشحن — قسم ٧ هيضيف هنا)
const checkoutGuards = [];
function checkOut(user) {
  if (!user?.id) throw new Error('الأدمن الرئيسي مالوش حضور');
  const s = openSession(user.id);
  if (!s) throw new Error('إنت مش مسجل حضور');
  for (const g of checkoutGuards) g(user);
  const at = nowUtc();
  db.prepare('UPDATE op_attendance SET out_at=? WHERE id=?').run(at, s.id);
  return { at, hours: round2((toDate(at) - toDate(s.in_at)) / 3600000) };
}
// تعديل من الأدمن/المحاسب: يوم + دخول + خروج (بتوقيت القاهرة). الخروج قبل الدخول = بعد نص الليل
function editSession(editor, { id, user_id, day, in_hm, out_hm, note }) {
  const uid = Number(user_id);
  if (!db.prepare('SELECT 1 FROM op_users WHERE id=?').get(uid)) throw new Error('الموظف مش موجود');
  const inAt = cairoToUtc(day, in_hm);
  if (!inAt) throw new Error('اكتب اليوم ووقت الدخول');
  let outAt = null;
  if (out_hm) {
    outAt = cairoToUtc(day, out_hm);
    if (!outAt) throw new Error('وقت الخروج غلط');
    if (toDate(outAt) <= toDate(inAt)) outAt = new Date(toDate(outAt).getTime() + 86400000).toISOString().slice(0, 19).replace('T', ' ');
  }
  if (id) {
    const cur = db.prepare('SELECT * FROM op_attendance WHERE id=?').get(id);
    if (!cur) throw new Error('السجل مش موجود');
    db.prepare('UPDATE op_attendance SET user_id=?, day=?, in_at=?, out_at=?, edited_by=?, note=? WHERE id=?').run(uid, day, inAt, outAt, editor.id, note || null, id);
    return id;
  }
  return db.prepare('INSERT INTO op_attendance (user_id, day, in_at, out_at, edited_by, note) VALUES (?,?,?,?,?,?)').run(uid, day, inAt, outAt, editor.id, note || null).lastInsertRowid;
}
function deleteSession(id) { db.prepare('DELETE FROM op_attendance WHERE id=?').run(id); }
function setExcused(editor, { user_id, day, note, on }) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day || '')) throw new Error('اختار اليوم');
  const uid = Number(user_id) || 0;
  if (on) db.prepare('INSERT INTO op_excused (user_id, day, note, created_by) VALUES (?,?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET note=excluded.note').run(uid, day, note || null, editor.id);
  else db.prepare('DELETE FROM op_excused WHERE user_id=? AND day=?').run(uid, day);
}

// ───── حسبة المرتب ─────
const DAY_NAMES = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const payCfg = () => ({ workDays: Number(settings.get('op_work_days')) || 26, otRate: Number(settings.get('op_ot_rate')) || 1 });
function daysOf(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
function payroll(userId, month = monthOf()) {
  if (!/^\d{4}-\d\d$/.test(month)) throw new Error('الشهر غلط');
  const u = db.prepare('SELECT * FROM op_users WHERE id=?').get(userId);
  if (!u) throw new Error('الموظف مش موجود');
  const { workDays, otRate } = payCfg();
  const req = Number(u.daily_hours) || 8;
  const rate = workDays && req ? (Number(u.salary) || 0) / (workDays * req) : 0;
  const today = cairoDay();
  const start = u.start_date || String(u.created_at || '').slice(0, 10);
  const sess = db.prepare('SELECT * FROM op_attendance WHERE user_id=? AND day LIKE ? ORDER BY in_at').all(userId, month + '-%');
  const exc = new Map(db.prepare('SELECT day, note FROM op_excused WHERE (user_id=? OR user_id=0) AND day LIKE ?').all(userId, month + '-%').map((r) => [r.day, r.note || 'إجازة']));
  const days = [];
  const T = { worked: 0, required: 0, short: 0, ot: 0, absent: 0, forgot: 0, present: 0 };
  for (const day of daysOf(month)) {
    if (day > today) break;
    if (start && day < start) continue;
    const wd = new Date(day + 'T12:00:00Z').getUTCDay();
    const off = Number(u.day_off) === wd;
    const excused = exc.get(day);
    const ss = sess.filter((s) => s.day === day);
    const isToday = day === today;
    let closed = 0, forgot = false, running = 0;
    for (const s of ss) {
      if (s.out_at) closed += (toDate(s.out_at) - toDate(s.in_at)) / 3600000;
      else if (isToday && Date.now() - toDate(s.in_at) < OPEN_MAX_H * 3600000) running += (Date.now() - toDate(s.in_at)) / 3600000;
      else forgot = true;
    }
    const required = off || excused ? 0 : req;
    // نسي الانصراف ← اليوم بيتحسب بالساعات المطلوبة
    let worked = forgot ? Math.max(closed, required) : closed;
    let status, short = 0, ot = 0;
    if (isToday && (running || !ss.length)) {
      status = ss.length ? 'جوه دلوقتي' : (off ? 'إجازة أسبوعية' : excused ? excused : 'لسه مسجلش');
      worked += running;
    } else if (!ss.length) {
      if (off) status = 'إجازة أسبوعية';
      else if (excused) status = excused;
      else { status = 'غياب'; short = req; T.absent++; }
    } else {
      status = forgot ? 'نسي الانصراف' : off ? 'شغل يوم الإجازة' : excused ? `شغل (${excused})` : 'حضور';
      if (forgot) T.forgot++;
      const diff = worked - required;
      // النهارده لسه مخلصش: الناقص بيتحسب بكرة (ممكن يرجع تاني)
      if (diff < 0) short = isToday ? 0 : -diff; else ot = diff;
      T.present++;
    }
    T.worked += worked; T.required += required; T.short += short; T.ot += ot;
    days.push({
      day, wd: DAY_NAMES[wd], status, off, excused: excused || null, today: isToday,
      sessions: ss.map((s) => ({ id: s.id, in: cairoHM(s.in_at), out: s.out_at ? cairoHM(s.out_at) : null, note: s.note, edited: s.edited_by != null })),
      worked: round2(worked), required, short: round2(short), ot: round2(ot),
    });
  }
  const money = db.prepare('SELECT * FROM op_money WHERE user_id=? AND month=? ORDER BY day, id').all(userId, month);
  const sum = (k) => round2(money.filter((m) => m.kind === k).reduce((a, m) => a + m.amount, 0));
  const deduction = round2(T.short * rate);
  const overtime = round2(T.ot * rate * otRate);
  const advances = sum('advance'), bonuses = sum('bonus'), paid = sum('salary');
  const final = round2((Number(u.salary) || 0) - deduction + overtime + bonuses - advances);
  return {
    user: { id: u.id, name: u.name, emp_no: u.emp_no, salary: u.salary, daily_hours: req, day_off: u.day_off, start_date: start },
    month, rate: round2(rate), work_days: workDays, ot_rate: otRate,
    totals: { ...Object.fromEntries(Object.entries(T).map(([k, v]) => [k, round2(v)])) },
    salary: Number(u.salary) || 0, deduction, overtime, advances, bonuses, final, paid, due: round2(final - paid),
    days, money,
  };
}
function payrollAll(month = monthOf()) {
  const users = db.prepare('SELECT id FROM op_users WHERE active=1 OR id IN (SELECT user_id FROM op_money WHERE month=?) OR id IN (SELECT user_id FROM op_attendance WHERE day LIKE ?) ORDER BY id').all(month, month + '-%');
  const rows = users.map((u) => { const p = payroll(u.id, month); delete p.days; return p; })
    // اللي مالوش مرتب ولا حضور ولا فلوس الشهر ده (زي أدمن مش موظف) مبيظهرش
    .filter((p) => p.salary > 0 || p.totals.present || p.money.length);
  const tot = (k) => round2(rows.reduce((a, r) => a + r[k], 0));
  return { month, rows, totals: { salary: tot('salary'), deduction: tot('deduction'), overtime: tot('overtime'), bonuses: tot('bonuses'), advances: tot('advances'), final: tot('final'), paid: tot('paid'), due: tot('due') } };
}

// ───── سلف / حوافز / صرف مرتب ─────
const MONEY_KINDS = { advance: 'سلفة', bonus: 'حافز', salary: 'صرف مرتب' };
function addMoney(editor, { user_id, kind, amount, month, day, note }) {
  if (!isMoneyUser(editor)) throw new Error('ده للأدمن أو المحاسب بس');
  if (!MONEY_KINDS[kind]) throw new Error('اختار النوع');
  const u = db.prepare('SELECT * FROM op_users WHERE id=?').get(Number(user_id));
  if (!u) throw new Error('اختار الموظف');
  const a = round2(amount);
  if (!(a > 0)) throw new Error('اكتب المبلغ');
  const d = /^\d{4}-\d\d-\d\d$/.test(day || '') ? day : cairoDay();
  const m = /^\d{4}-\d\d$/.test(month || '') ? month : monthOf(d);
  const tx = db.transaction(() => {
    const id = db.prepare('INSERT INTO op_money (user_id, kind, amount, month, day, note, created_by) VALUES (?,?,?,?,?,?,?)').run(u.id, kind, a, m, d, note || null, editor.id).lastInsertRowid;
    // صرف المرتب أو السلفة ← صادر في الحسابات على اسم الموظف
    if (kind !== 'bonus') {
      const lid = ledgerAdd({ dir: 'out', amount: a, category: kind === 'salary' ? 'مرتبات' : 'سلف', title: `${MONEY_KINDS[kind]} — ${u.name}${kind === 'salary' ? ` (${m})` : ''}`, day: d, note, ref_type: 'op_money', ref_id: id, user_id: u.id, created_by: editor.id });
      db.prepare('UPDATE op_money SET ledger_id=? WHERE id=?').run(lid, id);
    }
    return id;
  });
  return tx();
}
function deleteMoney(editor, id) {
  if (!isMoneyUser(editor)) throw new Error('ده للأدمن أو المحاسب بس');
  const m = db.prepare('SELECT * FROM op_money WHERE id=?').get(id);
  if (!m) throw new Error('مش موجود');
  db.transaction(() => { ledgerDelete(m.ledger_id); db.prepare('DELETE FROM op_money WHERE id=?').run(id); })();
}

// ───── شيت Excel آخر الشهر ─────
function payrollSheets(month, userIds) {
  const sheets = [];
  const all = payrollAll(month);
  const ids = userIds?.length ? userIds : all.rows.map((r) => r.user.id);
  if (!userIds?.length || ids.length > 1) {
    const rows = all.rows.filter((r) => ids.includes(r.user.id));
    sheets.push({ name: 'الملخص', columns: [
      { header: 'الموظف', width: 22 }, { header: 'رقم الموظف', width: 11 }, { header: 'المرتب الثابت', money: true }, { header: 'سعر الساعة', money: true },
      { header: 'أيام الحضور' }, { header: 'أيام الغياب' }, { header: 'ساعات الشغل' }, { header: 'ساعات ناقصة' }, { header: 'ساعات زيادة' },
      { header: 'الخصم', money: true }, { header: 'الأوفر تايم', money: true }, { header: 'الحوافز', money: true }, { header: 'السلف', money: true },
      { header: 'المرتب النهائي', money: true }, { header: 'اتصرف', money: true }, { header: 'الباقي', money: true }],
      rows: [...rows.map((r) => [r.user.name, r.user.emp_no || '', r.salary, r.rate, r.totals.present, r.totals.absent, r.totals.worked, r.totals.short, r.totals.ot, r.deduction, r.overtime, r.bonuses, r.advances, r.final, r.paid, r.due]),
        ['الإجمالي', '', round2(rows.reduce((a, r) => a + r.salary, 0)), '', '', '', '', '', '', round2(rows.reduce((a, r) => a + r.deduction, 0)), round2(rows.reduce((a, r) => a + r.overtime, 0)), round2(rows.reduce((a, r) => a + r.bonuses, 0)), round2(rows.reduce((a, r) => a + r.advances, 0)), round2(rows.reduce((a, r) => a + r.final, 0)), round2(rows.reduce((a, r) => a + r.paid, 0)), round2(rows.reduce((a, r) => a + r.due, 0))]] });
  }
  for (const id of ids) {
    const p = payroll(id, month);
    const rows = p.days.map((d) => [d.day, d.wd, d.status, d.sessions.map((s) => s.in).join(' / '), d.sessions.map((s) => s.out || '—').join(' / '), d.worked, d.required, d.short, d.ot]);
    rows.push([], ['الإجمالي', '', '', '', '', p.totals.worked, p.totals.required, p.totals.short, p.totals.ot], []);
    const line = (label, v) => rows.push([label, '', '', '', '', v]);
    line('المرتب الثابت', p.salary);
    line(`سعر الساعة (المرتب ÷ ${p.work_days} يوم × ${p.user.daily_hours} ساعة)`, p.rate);
    line(`− الخصم (${p.totals.short} ساعة ناقصة/غياب)`, p.deduction);
    line(`+ الأوفر تايم (${p.totals.ot} ساعة × ${p.ot_rate})`, p.overtime);
    line('+ إجمالي الحوافز', p.bonuses);
    line('− إجمالي السلف', p.advances);
    line('= المرتب النهائي', p.final);
    if (p.paid) { line('اتصرف من المرتب', p.paid); line('الباقي', p.due); }
    if (p.money.length) { rows.push([], ['السلف والحوافز']); for (const m of p.money) rows.push([m.day, MONEY_KINDS[m.kind], m.note || '', '', '', m.amount]); }
    sheets.push({ name: `${p.user.name}`.slice(0, 28) || `موظف ${id}`, columns: [
      { header: 'اليوم', width: 12 }, { header: '', width: 8 }, { header: 'الحالة', width: 16 }, { header: 'دخول', width: 10 }, { header: 'خروج', width: 10 },
      { header: 'ساعات الشغل', width: 12 }, { header: 'المطلوب', width: 9 }, { header: 'ناقص', width: 8 }, { header: 'زيادة', width: 8 }], rows });
  }
  // أسامي الشيتات لازم تبقى مختلفة
  const seen = new Map();
  for (const s of sheets) { const n = seen.get(s.name) || 0; seen.set(s.name, n + 1); if (n) s.name = `${s.name.slice(0, 26)} ${n + 1}`; }
  return sheets;
}

// ───── نقل يوزرات الأوبريشن القديم (مرة واحدة) ─────
function migrateOld() {
  try {
    if (db.prepare('SELECT COUNT(*) n FROM op_users').get().n) return;
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ops_users'").get();
    if (!has) return;
    const MAP = { admin: [], support: ['confirm', 'invoices'], warehouse: ['stock', 'print', 'returns', 'handover'], shipping: ['follow'] };
    const old = db.prepare('SELECT * FROM ops_users').all();
    const ins = db.prepare('INSERT OR IGNORE INTO op_users (username, name, pass_hash, is_admin, sections, active, start_date) VALUES (?,?,?,?,?,?,?)');
    for (const o of old) ins.run(o.username, o.name, o.pass_hash, o.role === 'admin' ? 1 : 0, JSON.stringify(MAP[o.role] || []), o.active, cairoDay());
    if (old.length) log('info', `الأوبريشن الجديد: اتنقل ${old.length} يوزر من القديم`);
  } catch (e) { log('warn', 'نقل اليوزرات القديمة: ' + e.message); }
}
migrateOld();

module.exports = { ADMIN, hashPass, checkPass, pub, getUser, canSee, isMoneyUser, createUser, updateUser, openSession, checkIn, checkOut, checkoutGuards, editSession, deleteSession, setExcused, payroll, payrollAll, addMoney, deleteMoney, payrollSheets, MONEY_KINDS, DAY_NAMES };
