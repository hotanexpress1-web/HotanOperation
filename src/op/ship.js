// مكاتب الشحن: تسليم الشغل (٩) + متابعة الشحن (٧) + استلام المرتجع والتقفيل (٨)
const settings = require('../settings');
const { db, log, nowUtc, cairoDay, cairoToUtc, round2, ledgerAdd, ledgerDelete } = require('./db');
const orders = require('./orders');
const stock = require('./stock');
const hr = require('./hr');

const str = (v, n) => String(v ?? '').trim().slice(0, n);
// final = بيقفل الأوردر · back = بيرجع لخدمة العملاء (وفي التقفيل = «لم يرد بعد الوصول»)
const SHIP = {
  delivered: { t: 'تم التسليم', c: 'green', final: 1 },
  partial: { t: 'استلام جزئي', c: 'blue', final: 1 },
  refused: { t: 'رفض', c: 'red', final: 1 },
  refused_paid: { t: 'رفض ودفع الشحن', c: 'red', final: 1 },
  cancelled: { t: 'لاغي', c: 'grey', final: 1 },
  no_reply: { t: 'لم يرد', c: 'purple', back: 1 },
  evaded: { t: 'تهرب', c: 'purple', back: 1 },
  ship_closed: { t: 'مغلق', c: 'purple', back: 1 },
  contacted: { t: 'تم التواصل بعد إبلاغ مكتب الشحن', c: 'orange' },
  unreported: { t: 'لم يتم الإبلاغ عنه من قبل مكاتب الشحن', c: 'orange' },
};
const FINAL = Object.keys(SHIP).filter((k) => SHIP[k].final), BACK = Object.keys(SHIP).filter((k) => SHIP[k].back);
const inSql = (a) => `(${a.map((x) => `'${x}'`).join(',')})`;
// مفتوح عند موظف المتابعة
const OPEN_FOLLOW = `o.status='handed' AND o.settlement_id IS NULL AND o.cs_back=0 AND (o.ship IS NULL OR o.ship NOT IN ${inSql(FINAL)})`;
const pieces = (o) => o.items.reduce((a, l) => a + l.qty, 0);
const cod = (o) => (o.prepaid ? 0 : o.total);

// ───── المكاتب ─────
function offices() {
  const pr = {};
  for (const p of db.prepare('SELECT * FROM op_office_prices').all()) (pr[p.office_id] ||= {})[p.gov] = p.price;
  return db.prepare('SELECT * FROM op_offices ORDER BY active DESC, name').all().map((o) => ({ ...o, prices: pr[o.id] || {} }));
}
const office = (id) => offices().find((o) => o.id === Number(id));
function saveOffice(b, id = null) {
  const name = str(b.name, 80), pct = Number(b.refuse_pct);
  if (!name) throw new Error('اكتب اسم المكتب');
  if (String(b.refuse_pct ?? '').trim() === '' || !(pct >= 0 && pct <= 100)) throw new Error('نسبة الرفض: من 0 لـ 100');
  const same = db.prepare('SELECT id FROM op_offices WHERE name=?').get(name);
  if (same && same.id !== id) throw new Error('فيه مكتب بنفس الاسم');
  const prices = Object.entries(b.prices || {}).filter(([g, p]) => orders.GOVS.includes(g) && String(p).trim() !== '').map(([g, p]) => {
    if (!(Number(p) >= 0)) throw new Error(`سعر ${g}: رقم`);
    return [g, round2(p)];
  });
  db.transaction(() => {
    if (id) { if (!db.prepare('UPDATE op_offices SET name=?, refuse_pct=?, active=? WHERE id=?').run(name, pct, b.active === false ? 0 : 1, id).changes) throw new Error('المكتب مش موجود'); }
    else id = Number(db.prepare('INSERT INTO op_offices (name, refuse_pct) VALUES (?,?)').run(name, pct).lastInsertRowid);
    db.prepare('DELETE FROM op_office_prices WHERE office_id=?').run(id);
    for (const [g, p] of prices) db.prepare('INSERT INTO op_office_prices (office_id, gov, price) VALUES (?,?,?)').run(id, g, p);
  })();
  return office(id);
}
function linkChat(id, chat) {
  if (!office(id)) return null;
  unlinkChat(chat);
  db.prepare('UPDATE op_offices SET chat_id=? WHERE id=?').run(String(chat), id);
  return office(id);
}
const unlinkChat = (chat) => db.prepare('UPDATE op_offices SET chat_id=NULL WHERE chat_id=?').run(String(chat));

// ───── تسليم الشغل للمكتب ─────
const govWhere = (govs, a) => { const l = [].concat(govs || []).flatMap((x) => String(x).split(',')).filter(Boolean); if (!l.length) return ''; l.forEach((g, i) => { a['g' + i] = g === '-' ? '' : g; }); return ` AND COALESCE(o.gov,'') IN (${l.map((_, i) => '@g' + i).join(',')})`; };
function handoverList({ govs } = {}) {
  const a = {}, w = govWhere(govs, a);
  return {
    rows: db.prepare(`SELECT o.* FROM op_orders o WHERE o.status='confirmed'${w} ORDER BY o.confirmed_at, o.id LIMIT 1000`).all(a).map(orders.viewOf),
    govs: db.prepare("SELECT COALESCE(gov,'') gov, COUNT(*) n FROM op_orders WHERE status='confirmed' GROUP BY 1 ORDER BY n DESC").all(),
  };
}
const idList = (v) => [...new Set([].concat(v || []).flatMap((x) => String(x).split(',')).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 1000);
const byIds = (ids) => { const get = db.prepare('SELECT * FROM op_orders WHERE id=?'); return ids.map((i) => orders.viewOf(get.get(i))).filter(Boolean); };
async function handover(user, { office_id, ids }) {
  const of = office(office_id);
  if (!of || !of.active) throw new Error('اختار مكتب الشحن');
  const list = byIds(idList(ids));
  if (!list.length) throw new Error('علّم على أوردر واحد على الأقل');
  const now = nowUtc();
  const sid = db.transaction(() => {
    const bad = byIds(list.map((o) => o.id)).filter((o) => o.status !== 'confirmed');
    if (bad.length) throw new Error(`أوردرات حالتها اتغيرت: ${bad.map((o) => o.code).join('، ')} — حدّث الصفحة`);
    const govs = [...new Set(list.map((o) => o.gov).filter(Boolean))];
    const id = Number(db.prepare('INSERT INTO op_sheets (office_id, govs, count, total, created_by) VALUES (?,?,?,?,?)').run(of.id, govs.join('، '), list.length, round2(list.reduce((x, o) => x + cod(o), 0)), user.id).lastInsertRowid);
    for (const o of list) {
      db.prepare("UPDATE op_orders SET status='handed', status_at=?, status_by=?, handed_at=?, sheet_id=?, office_id=?, ship=NULL, ship_at=NULL WHERE id=?").run(now, user.id, now, id, of.id, o.id);
      orders.event(o.id, user.id, `اتسلم لمكتب «${of.name}» — شيت ${id}`);
    }
    return id;
  })();
  const sent = await sendSheet(sid);
  const noPrice = [...new Set(list.map((o) => o.gov))].filter((g) => of.prices[g] === undefined);
  return { id: sid, sent, message: `اتسلم ${list.length} أوردر لمكتب «${of.name}» ✅ — ${sent.ok ? 'الشيت اتبعت على الجروب' : sent.error}${noPrice.length ? ` — ⚠️ المكتب مالوش سعر لـ ${noPrice.join('، ')}` : ''}` };
}
const sheetOrders = (id) => db.prepare('SELECT * FROM op_orders WHERE sheet_id=? ORDER BY id').all(Number(id)).map(orders.viewOf);
function sheet(id) {
  const s = db.prepare('SELECT s.*, f.name office FROM op_sheets s JOIN op_offices f ON f.id=s.office_id WHERE s.id=?').get(Number(id));
  if (!s) throw new Error('الشيت مش موجود');
  return s;
}
function sheetFile(id) {
  const s = sheet(id);
  return { name: `${s.office} - شيت ${s.id} - ${cairoDay(new Date(s.created_at.replace(' ', 'T') + 'Z'))}.xlsx`, buf: require('./print').formExcel(sheetOrders(id), { office: s.office, at: s.created_at }) };
}
async function sendSheet(id) {
  const s = sheet(id), of = office(s.office_id);
  let error = null;
  if (!of.chat_id) error = 'المكتب مالوش جروب تليجرام — اكتب /office جوه الجروب، أو نزّل الشيت';
  else {
    try { const f = sheetFile(id); await require('../clients/telegram').sendDocumentTo(of.chat_id, f.buf, f.name, `🚚 ${s.office} — شيت ${s.id}\n${s.count} أوردر · ${s.govs}`); }
    catch (e) { error = 'الإرسال على تليجرام فشل: ' + e.message; log('warn', `شيت ${id}: ${e.message}`); }
  }
  db.prepare('UPDATE op_sheets SET sent_at=COALESCE(?, sent_at), send_error=? WHERE id=?').run(error ? null : nowUtc(), error, id);
  return { ok: !error, error };
}
// اتسلم بالغلط: يرجع «تم التأكيد» طول ما مالوش موقف
function unhand(user, id) {
  const o = orders.get(id);
  if (!o || o.status !== 'handed') throw new Error('الأوردر مش عند مكتب');
  if (o.ship || o.settlement_id) throw new Error('الأوردر ليه موقف شحن — مينفعش يترجع');
  const s = sheet(o.sheet_id);
  if (!user.is_admin && s.created_by !== user.id) throw new Error('ده للأدمن أو اللي سلّم الشيت');
  db.transaction(() => {
    db.prepare("UPDATE op_orders SET status='confirmed', status_at=confirmed_at, status_by=confirmed_by, handed_at=NULL, sheet_id=NULL, office_id=NULL WHERE id=?").run(id);
    db.prepare('UPDATE op_sheets SET count=count-1, total=total-? WHERE id=?').run(cod(o), s.id);
    orders.event(id, user.id, `اتشال من شيت ${s.id} (مكتب «${s.office}»)`);
  })();
  return o;
}
function sheets({ office_id, open } = {}) {
  const a = {}, w = ['s.count>0'];
  if (Number(office_id)) { w.push('s.office_id=@of'); a.of = Number(office_id); }
  const rows = db.prepare(`SELECT s.*, f.name office, COUNT(o.id) n, COALESCE(SUM(o.settlement_id IS NOT NULL),0) settled, COALESCE(SUM(o.settlement_id IS NULL AND o.ship IN ${inSql(FINAL)}),0) ready,
      COALESCE(SUM(o.ret_expected>0 AND o.ret_at IS NULL),0) goods
    FROM op_sheets s JOIN op_offices f ON f.id=s.office_id LEFT JOIN op_orders o ON o.sheet_id=s.id WHERE ${w.join(' AND ')} GROUP BY s.id ORDER BY s.id DESC LIMIT 300`).all(a);
  return open ? rows.filter((r) => r.settled < r.n) : rows;
}

// ───── الموقف ─────
function setShip(user, id, { to, qty, amount, note, was, was_at }, via = 'follow') {
  const o = orders.get(id);
  if (!o || o.status !== 'handed') throw new Error('الأوردر مش عند مكتب شحن');
  if (o.settlement_id) throw new Error('الأوردر اتقفل مع المكتب — مينفعش موقفه يتغير');
  if (!SHIP[to]) throw new Error('اختار الموقف');
  if (via === 'follow' && !user.is_admin && govMap()[o.gov || ''] !== user.id) throw new Error('المحافظة دي مش متوزعة عليك');
  if (was !== undefined && ((was || null) !== (o.ship || null) || (was_at || null) !== (o.ship_at || null))) throw new Error('حد تاني غيّر موقف الأوردر ده — حدّث الصفحة');
  let q = null, amt = null;
  const n = pieces(o), given = !(amount === undefined || amount === null || String(amount).trim() === '');
  if (given && !(Number(amount) >= 0)) throw new Error('المبلغ: رقم');
  if (to === 'delivered') { q = n; amt = given ? round2(amount) : cod(o); }
  if (to === 'partial') {
    q = Number(qty);
    if (!Number.isInteger(q) || q < 1 || q >= n) throw new Error(n < 2 ? 'الأوردر فيه قطعة واحدة — مينفعش استلام جزئي' : `عدد القطع اللي استلمها: من 1 لـ ${n - 1}`);
    if (!given) throw new Error('اكتب المبلغ اللي اتحصّل');
    amt = round2(amount);
  }
  note = str(note, 300) || null;
  const now = nowUtc();
  db.transaction(() => {
    db.prepare('UPDATE op_orders SET ship=?, ship_at=?, ship_by=?, ship_qty=?, ship_amount=?, ship_note=COALESCE(?, ship_note), cs_back=?, cs_state=NULL, cs_at=NULL WHERE id=?')
      .run(to, now, user.id, q, amt, note, SHIP[to].back && via === 'follow' ? 1 : 0, id);
    db.prepare('INSERT INTO op_ship_log (order_id, user_id, state, via) VALUES (?,?,?,?)').run(id, user.id, to, via);
    orders.event(id, user.id, `موقف الشحن: «${SHIP[to].t}»${to === 'partial' ? ` (${q} قطعة · ${amt} ج)` : to === 'delivered' && amt !== cod(o) ? ` (${amt} ج)` : ''}${note ? ` — ${note}` : ''}`);
  })();
  return orders.get(id);
}

// ───── المتابعة ─────
const govMap = () => Object.fromEntries(db.prepare('SELECT gov, user_id FROM op_follow_govs').all().map((r) => [r.gov, r.user_id]));
function assign(map) {
  const ok = new Set(db.prepare('SELECT id FROM op_users WHERE active=1').all().map((u) => u.id));
  db.transaction(() => {
    for (const [g, u] of Object.entries(map || {})) {
      if (!orders.GOVS.includes(g)) continue;
      if (Number(u)) { if (!ok.has(Number(u))) throw new Error('الموظف مش موجود'); db.prepare('INSERT INTO op_follow_govs (gov, user_id, updated_at) VALUES (?,?,?) ON CONFLICT(gov) DO UPDATE SET user_id=excluded.user_id, updated_at=excluded.updated_at').run(g, Number(u), nowUtc()); }
      else db.prepare('DELETE FROM op_follow_govs WHERE gov=?').run(g);
    }
  })();
}
function followList(user, { view = 'open', ship = '', office_id = '', gov = '', employee = '', q = '', offset = 0 } = {}) {
  const a = {}, w = ["o.status='handed'"];
  const mine = !user.is_admin ? user.id : Number(employee) || null;
  if (mine) { w.push('o.gov IN (SELECT gov FROM op_follow_govs WHERE user_id=@me)'); a.me = mine; }
  if (Number(office_id)) { w.push('o.office_id=@of'); a.of = Number(office_id); }
  if (gov) { w.push('o.gov=@gov'); a.gov = String(gov); }
  q = str(q, 80);
  if (q) {
    const m = q.match(/^h-?0*(\d+)$/i), p = orders.phoneNeedle(q);
    if (m) { w.push('o.no=@no'); a.no = Number(m[1]); }
    else { w.push("(o.name LIKE @l ESCAPE '\\' OR (@p IS NOT NULL AND (o.phone LIKE @p OR o.phone2 LIKE @p OR o.no=@n)))"); a.l = orders.like(q); a.p = p && `%${p}%`; a.n = p ? Number(p) : null; }
  }
  const V = { open: `(${OPEN_FOLLOW})`, cs: '(o.cs_back=1 AND o.settlement_id IS NULL)', final: `(o.settlement_id IS NULL AND o.ship IN ${inSql(FINAL)})`, settled: 'o.settlement_id IS NOT NULL' };
  if (!V[view]) view = 'open';
  const base = w.join(' AND ');
  const counts = db.prepare(`SELECT ${Object.entries(V).map(([k, x]) => `COALESCE(SUM(${x}),0) ${k}`).join(', ')} FROM op_orders o WHERE ${base}`).get(a);
  // البحث برقم الأوردر بيدوّر في كل الحالات
  const vw = q ? '' : ` AND ${V[view]}`;
  let sw = '';
  if (ship && (SHIP[ship] || ship === 'none')) { sw = ship === 'none' ? ' AND o.ship IS NULL' : ' AND o.ship=@ship'; if (ship !== 'none') a.ship = ship; }
  const total = db.prepare(`SELECT COUNT(*) n FROM op_orders o WHERE ${base}${vw}${sw}`).get(a).n;
  const rows = db.prepare(`SELECT o.* FROM op_orders o WHERE ${base}${vw}${sw} ORDER BY ${view === 'open' ? 'o.handed_at, o.id' : 'o.ship_at DESC, o.id DESC'} LIMIT 60 OFFSET @off`).all({ ...a, off: Math.max(0, Math.floor(Number(offset)) || 0) }).map(orders.viewOf);
  return { rows, counts, total };
}
function assignment() {
  const n = Object.fromEntries(db.prepare(`SELECT COALESCE(o.gov,'') g, COUNT(*) n FROM op_orders o WHERE ${OPEN_FOLLOW} GROUP BY 1`).all().map((r) => [r.g, r.n]));
  const m = govMap();
  return {
    govs: orders.GOVS.map((g) => ({ gov: g, user_id: m[g] || null, open: n[g] || 0 })),
    users: db.prepare('SELECT * FROM op_users WHERE active=1 ORDER BY name').all().map(hr.pub).filter((u) => u.is_admin || (u.sections || []).includes('follow')).map((u) => ({ id: u.id, name: u.name, open: openOf(u.id).n })),
  };
}
// المفتوح عند موظف: الكل + اللي متحدّثش النهارده
function openOf(uid) {
  return db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(o.ship_at IS NULL OR o.ship_at < @d),0) stale FROM op_orders o WHERE ${OPEN_FOLLOW} AND o.gov IN (SELECT gov FROM op_follow_govs WHERE user_id=@u)`).get({ u: uid, d: cairoToUtc(cairoDay(), '00:00') });
}
const excused = (uid) => !!db.prepare('SELECT 1 FROM op_follow_excuse WHERE user_id=? AND day=?').get(uid, cairoDay());
function excuse(by, uid) { db.prepare('INSERT OR REPLACE INTO op_follow_excuse (user_id, day, by_user) VALUES (?,?,?)').run(Number(uid), cairoDay(), by.id); }
hr.checkoutGuards.push((user) => {
  const mode = settings.get('op_follow_block');
  if (mode === 'off' || excused(user.id)) return;
  const o = openOf(user.id), n = mode === 'today' ? o.stale : o.n;
  if (n) throw new Error(`عندك ${n} أوردر مفتوح في متابعة الشحن — اقفلهم الأول، أو الأدمن/المحاسب يسمحلك من «المستخدمين»`);
});
async function dailyAlert() {
  const lines = db.prepare('SELECT DISTINCT f.user_id id, u.name FROM op_follow_govs f JOIN op_users u ON u.id=f.user_id').all().map((u) => ({ ...u, ...openOf(u.id) })).filter((u) => u.n).map((u) => `• ${u.name}: ${u.n}${u.stale ? ` (${u.stale} متحدّثوش النهارده)` : ''}`);
  const none = db.prepare(`SELECT COUNT(*) n FROM op_orders o WHERE ${OPEN_FOLLOW} AND COALESCE(o.gov,'') NOT IN (SELECT gov FROM op_follow_govs)`).get().n;
  if (none) lines.push(`• محافظات من غير موظف: ${none}`);
  if (lines.length) await require('../clients/telegram').send(`🚚 أوردرات مفتوحة في المتابعة\n${lines.join('\n')}`, { cat: 'ops_follow' });
}

// ───── التقفيل مع المكتب ─────
// المطلوب من المكتب على أوردر واحد
function due(o, of) {
  const price = of.prices[o.gov];
  const need = ['delivered', 'partial', 'refused'].includes(o.ship) || SHIP[o.ship]?.back;
  if (need && price === undefined) return { fee: null, due: null };
  if (o.ship === 'delivered' || o.ship === 'partial') return { fee: price, due: round2((o.ship_amount || 0) - price) };
  if (o.ship === 'refused' || SHIP[o.ship]?.back) { const f = round2(price * of.refuse_pct / 100); return { fee: f, due: round2(-f) }; }
  return { fee: 0, due: 0 }; // لاغي · رفض ودفع الشحن (المندوب خد فلوسه)
}
const goodsBack = (o) => (o.ship === 'delivered' ? 0 : o.ship === 'partial' ? pieces(o) - o.ship_qty : pieces(o));
function report(id) {
  const s = sheet(id), of = office(s.office_id);
  const all = sheetOrders(id);
  const rows = all.filter((o) => !o.settlement_id).map((o) => ({ ...o, pieces: pieces(o), cod: cod(o), ...(o.ship ? due(o, of) : { fee: null, due: null }), can: !!(SHIP[o.ship]?.final || SHIP[o.ship]?.back), back: o.ship ? goodsBack(o) : 0 }));
  return { sheet: s, office: of, rows, settlements: db.prepare('SELECT * FROM op_settlements WHERE sheet_id=? ORDER BY id DESC').all(s.id), goods: all.filter((o) => o.ret_expected > 0).map((o) => ({ ...o, pieces: pieces(o) })) };
}
function settle(user, id, { ids, received, note, day }) {
  const s = sheet(id), of = office(s.office_id), want = new Set(idList(ids));
  const r = db.transaction(() => {
    const list = sheetOrders(id).filter((o) => want.has(o.id));
    if (!list.length) throw new Error('علّم على أوردر واحد على الأقل');
    if (list.length !== want.size) throw new Error('فيه أوردرات مش في الشيت ده — حدّث الصفحة');
    let expected = 0;
    const calc = list.map((o) => {
      if (o.settlement_id) throw new Error(`${o.code} اتقفل قبل كده — حدّث الصفحة`);
      if (!SHIP[o.ship]?.final && !SHIP[o.ship]?.back) throw new Error(`${o.code} لسه مالوش موقف نهائي`);
      const d = due(o, of);
      if (d.due === null) throw new Error(`مكتب «${of.name}» مالوش سعر لمحافظة «${o.gov}» — ضيفه من «المكاتب»`);
      expected = round2(expected + d.due);
      return { o, fee: d.fee, back: goodsBack(o) };
    });
    const got = String(received ?? '').trim() === '' ? expected : round2(received);
    if (!Number.isFinite(Number(received || 0))) throw new Error('المبلغ المستلم: رقم');
    const d = /^\d{4}-\d\d-\d\d$/.test(day || '') ? day : cairoDay();
    const sid = Number(db.prepare('INSERT INTO op_settlements (sheet_id, office_id, count, expected, received, note, day, created_by) VALUES (?,?,?,?,?,?,?,?)').run(s.id, of.id, list.length, expected, got, str(note, 300) || null, d, user.id).lastInsertRowid);
    if (got) db.prepare('UPDATE op_settlements SET ledger_id=? WHERE id=?').run(ledgerAdd({ dir: got > 0 ? 'in' : 'out', amount: Math.abs(got), category: 'تقفيل مكتب شحن', title: `${of.name} — شيت ${s.id}`, day: d, note: str(note, 300), ref_type: 'op_settlement', ref_id: sid, created_by: user.id }), sid);
    for (const { o, fee, back } of calc) {
      db.prepare('UPDATE op_orders SET settlement_id=?, ship_fee=?, ret_expected=?, cs_back=0, cs_state=NULL, cs_at=NULL WHERE id=?').run(sid, fee, back, o.id);
      orders.event(o.id, user.id, `اتقفل مع مكتب «${of.name}» — تقفيل ${sid}${back ? ` — راجع ${back} قطعة` : ''}`);
    }
    return { sid, expected, got };
  })();
  log('info', `الأوبريشن: تقفيل ${r.sid} مع ${of.name} — ${r.got} ج`);
  return r;
}
function unsettle(user, id) {
  const s = db.prepare('SELECT * FROM op_settlements WHERE id=?').get(Number(id));
  if (!s) throw new Error('التقفيل مش موجود');
  if (db.prepare('SELECT 1 FROM op_orders WHERE settlement_id=? AND ret_at IS NOT NULL').get(s.id)) throw new Error('فيه بضاعة من التقفيل ده اترجعت المخزون — مينفعش يتلغي');
  db.transaction(() => {
    for (const o of db.prepare('SELECT id FROM op_orders WHERE settlement_id=?').all(s.id)) orders.event(o.id, user.id, `اتلغى التقفيل ${s.id}`);
    db.prepare('UPDATE op_orders SET settlement_id=NULL, ship_fee=NULL, ret_expected=0 WHERE settlement_id=?').run(s.id);
    ledgerDelete(s.ledger_id);
    db.prepare('DELETE FROM op_settlements WHERE id=?').run(s.id);
  })();
}
// أمين المخزن: السليم بيرجع لنفس الباتش، والبايظ والناقص بيتسجلوا بس (المخزون مخصوم أصلًا)
function receive(user, id, { items, note }) {
  const o = orders.get(id);
  if (!o || !(o.ret_expected > 0)) throw new Error('الأوردر ده مفيهوش بضاعة راجعة');
  if (o.ret_at) throw new Error('البضاعة دي اتسجل استلامها قبل كده');
  let good = 0, bad = 0;
  const lines = o.items.map((l) => {
    const x = (items || []).find((i) => Number(i.id) === l.id) || {}, g = Number(x.good || 0), b = Number(x.bad || 0);
    if (![g, b].every((n) => Number.isInteger(n) && n >= 0) || g + b > l.qty) throw new Error(`«${l.title}»: العدد غلط (في الأوردر ${l.qty})`);
    good += g; bad += b;
    return { l, g, b };
  });
  if (good + bad > o.ret_expected) throw new Error(`الراجع المفروض ${o.ret_expected} قطعة بس`);
  const missing = o.ret_expected - good - bad;
  note = str(note, 300) || null;
  db.transaction(() => {
    for (const { l, g, b } of lines) {
      db.prepare('UPDATE op_order_items SET ret_good=?, ret_bad=? WHERE id=?').run(g, b, l.id);
      if (g) stock.restock({ product_id: l.product_id, color: l.color, size: l.size, qty: g, ref_type: 'order', ref_id: id, user_id: user.id, note: `مرتجع ${o.code}` });
    }
    db.prepare('UPDATE op_orders SET ret_good=?, ret_bad=?, ret_at=?, ret_by=?, ret_note=? WHERE id=?').run(good, bad, nowUtc(), user.id, note, id);
    orders.event(id, user.id, `استلام المرتجع: ${good} سليم${bad ? ` · ${bad} بايظ` : ''}${missing ? ` · ${missing} ناقص` : ''}${note ? ` — ${note}` : ''}`);
  })();
  return { good, bad, missing };
}

// ───── شيت التقفيل (Excel رايح جاي) ─────
const HEAD = ['رقم الفاتورة', 'العميل', 'الهاتف', 'المحافظة', 'المنتجات', 'عدد القطع', 'الإجمالي', 'الموقف', 'القطع المستلمة', 'المبلغ المحصل', 'ملاحظة'];
function settleExcel(id) {
  const { rows, sheet: s } = report(id);
  return {
    name: `تقفيل ${s.office} - شيت ${s.id}.xlsx`,
    buf: require('../xlsx').build([
      { name: 'التقفيل', columns: HEAD.map((h, i) => ({ header: h, width: [14, 24, 16, 14, 44, 11, 12, 34, 16, 16, 30][i] })),
        rows: rows.map((o) => [o.code, o.name, o.phone, o.gov, o.items.map((l) => [l.title, l.color, l.size].filter(Boolean).join(' ') + ` عدد ${l.qty}`).join(' / '), o.pieces, o.cod, o.ship ? SHIP[o.ship].t : '', o.ship === 'partial' ? o.ship_qty : '', o.ship_amount ?? '', o.ship_note || '']) },
      { name: 'المواقف', columns: [{ header: 'اكتب الموقف زي ما هو هنا', width: 44 }, { header: 'توضيح', width: 60 }],
        rows: Object.entries(SHIP).map(([k, v]) => [v.t, k === 'partial' ? 'لازم «القطع المستلمة» و«المبلغ المحصل»' : k === 'delivered' ? '«المبلغ المحصل» لو فاضي = إجمالي الأوردر' : '']) },
    ]),
  };
}
const nrm = (s) => String(s ?? '').replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const WORDS = { 'تم التسليم': 'delivered', 'اتسلم': 'delivered', 'تسليم': 'delivered', 'جزئي': 'partial', 'تسليم جزئي': 'partial', 'مرفوض': 'refused', 'رفض ودفع شحن': 'refused_paid', 'لم يرد': 'no_reply', 'لا يرد': 'no_reply', 'مردش': 'no_reply', 'ملغي': 'cancelled', 'تم التواصل': 'contacted', 'لم يتم الابلاغ': 'unreported' };
function shipOf(t) {
  const n = nrm(t);
  return Object.keys(SHIP).find((k) => nrm(SHIP[k].t) === n) || Object.entries(WORDS).find(([w]) => nrm(w) === n)?.[1] || null;
}
const numOf = (v) => { const s = String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[,٬\s]|ج\.?$/g, ''); return s === '' ? '' : Number(s); };
function upload(user, id, buf) {
  const { rows } = report(id);
  const open = new Map(rows.map((o) => [o.no, o]));
  let sheets;
  try { sheets = require('../xlsxRead').read(buf); } catch { throw new Error('الملف مش Excel (.xlsx) سليم'); }
  let col = null, data = [];
  for (const sh of sheets) {
    const i = sh.rows.findIndex((r) => { const h = Array.from(r, nrm); return h.includes(nrm(HEAD[0])) && h.includes(nrm('الموقف')); });
    if (i >= 0) { const h = Array.from(sh.rows[i], nrm); col = (name) => h.indexOf(nrm(name)); data = sh.rows.slice(i + 1); break; }
  }
  if (!col) throw new Error('مش لاقي عمود «رقم الفاتورة» وعمود «الموقف» — استخدم الشيت اللي اتحمّل من هنا');
  const out = { done: 0, same: 0, empty: 0, errors: [] }, seen = new Set();
  const at = (r, name) => (col(name) >= 0 ? r[col(name)] : null);
  for (const r of data) {
    const c = String(at(r, HEAD[0]) ?? '').trim(), m = c.match(/^(?:h-?)?0*(\d+)$/i);
    if (!c) continue;
    const o = m && open.get(Number(m[1]));
    if (!o) { out.errors.push(`${c}: مش في الشيت ده أو اتقفل`); continue; }
    if (seen.has(o.id)) { out.errors.push(`${c}: متكرر`); continue; }
    seen.add(o.id);
    const st = String(at(r, 'الموقف') ?? '').trim();
    if (!st) { out.empty++; continue; }
    const to = shipOf(st);
    if (!to) { out.errors.push(`${c}: موقف مش معروف «${st.slice(0, 40)}»`); continue; }
    const qty = numOf(at(r, 'القطع المستلمة')), amount = numOf(at(r, 'المبلغ المحصل')), note = str(at(r, 'ملاحظة'), 300);
    const nAmt = to === 'delivered' ? (amount === '' ? o.cod : amount) : to === 'partial' ? amount : null;
    if (o.ship === to && (o.ship_amount ?? null) === (nAmt === '' ? null : nAmt) && (to !== 'partial' || o.ship_qty === qty) && (!note || note === (o.ship_note || ''))) { out.same++; continue; }
    try { setShip(user, o.id, { to, qty, amount: to === 'delivered' || to === 'partial' ? amount : '', note }, 'settle'); out.done++; } catch (e) { out.errors.push(`${c}: ${e.message}`); }
  }
  return out;
}

module.exports = { SHIP, FINAL, BACK, offices, office, saveOffice, linkChat, unlinkChat, handoverList, idList, byIds, handover, sheets, sheetFile, sendSheet, unhand, setShip, assign, assignment, followList, openOf, excused, excuse, dailyAlert, report, settle, unsettle, receive, settleExcel, upload, pieces, cod, govWhere, OPEN_FOLLOW };
