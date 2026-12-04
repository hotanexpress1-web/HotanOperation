// وقف الكريتفات الخسرانة أوتوماتيك (كل N ساعة، افتراضي 12)
// الكريتف بيتحكم عليه من أول ما اشتغل: الربح المتوقع عند نسبة التسليم المختارة (افتراضي 50%)
// = النسبة × (قيمة المنتجات − القطع × تكلفة القطعة) − كل صرفه. لو بالسالب → يتوقف.
// حماية الإعلانات اللي لسه بتتعلم: لازم يكون شغال من 24 ساعة على الأقل وصرف ميزانية يوم كامل على الأقل.
const { db, log } = require('../db');
const settings = require('../settings');
const telegram = require('../clients/telegram');
const { withLock } = require('./util');

const fmt = (n) => Math.round(n || 0).toLocaleString('en');
const RATES = [0.4, 0.5, 0.6, 0.7];

function lifetime(c) {
  const spend = db.prepare('SELECT COALESCE(SUM(spend),0) s FROM insights WHERE creative_id=?').get(c.id).s;
  let orders = 0, pieces = 0, value = 0;
  for (const o of db.prepare('SELECT amount, details FROM shopify_orders WHERE creative_id=? AND cancelled=0').all(c.id)) {
    let d = {}; try { d = JSON.parse(o.details || '{}'); } catch {}
    orders++;
    pieces += (d.items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0) || 1;
    value += d.subtotal != null ? Number(d.subtotal) : Number(o.amount) - Number(d.shipping || 0);
  }
  const margin = value - pieces * (Number(c.unit_cost) || 0);
  return { spend, orders, pieces, value, at: (r) => r * margin - spend };
}

function evaluate() {
  const rate = (Number(settings.get('loss_rate')) || 50) / 100;
  const minHours = Number(settings.get('loss_min_hours')) || 24;
  const minSpendX = Number(settings.get('loss_min_spend_x')) || 1;
  const rows = db.prepare(`SELECT c.*, p.name, p.unit_cost,
      (julianday('now') - julianday(COALESCE(c.published_at, c.created_at))) * 24 AS hours
    FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.status='live' AND c.ad_goal='website' AND c.meta_adset_id IS NOT NULL ORDER BY c.id`).all();
  const out = { losers: [], winners: [], learning: [], noCost: new Set(), rate };
  for (const c of rows) {
    if (!(Number(c.unit_cost) > 0)) { out.noCost.add(c.name); continue; }
    const L = lifetime(c);
    const row = { c, ...L, profit: L.at(rate), all: RATES.map(L.at) };
    if (c.hours < minHours || L.spend < (Number(c.daily_budget) || 0) * minSpendX) out.learning.push(row);
    else if (row.profit < 0) out.losers.push(row);
    else out.winners.push(row);
  }
  return out;
}

// رسالة لوحدها لكل حملة اتوقفت، بصورة الكريتف عشان تعرفه
async function notifyPaused(r, pct) {
  const res = r.orders
    ? `صرف ${fmt(r.spend)} ج وجاب ${r.orders} أوردر (${r.pieces} قطعة)`
    : `صرف ${fmt(r.spend)} ج ومجابش ولا أوردر`;
  const cap = [
    `⛔ وقفت حملة C${r.c.id} — «${r.c.name}» علشان خسرانة`,
    `${r.c.angle ? `🎯 الزاوية: ${r.c.angle}\n` : ''}💸 ${res}`,
    `📉 لو اتسلّم ${pct}% = ${fmt(-r.profit)} ج خسارة`,
    RATES.map((x, i) => `${x * 100}% = ${r.all[i] < 0 ? `${fmt(-r.all[i])} ج خسارة` : `${fmt(r.all[i])} ج ربح`}`).join(' · '),
    '▶️ لو عايز ترجّعها: صفحة الكريتفات في اللوحة',
  ].join('\n');
  let file = null; try { file = JSON.parse(r.c.files || '[]')[0]; } catch {}
  if (file) {
    const { publicUrl } = require('./util');
    return telegram.sendPhoto(publicUrl('creatives/' + file), cap, { cat: 'losers_paused' }).catch(() => telegram.send(cap, { cat: 'losers_paused' }));
  }
  return telegram.send(cap, { cat: 'losers_paused' });
}

async function run({ dry = false } = {}) {
  return withLock('losers', async () => {
    const an = require('./analyze');
    await an.syncInsights(30).catch((e) => log('warn', 'سحب الأرقام: ' + e.message));
    await an.syncOrders(30).catch((e) => log('warn', 'سحب الطلبات: ' + e.message));
    const ev = evaluate();
    const pct = Math.round(ev.rate * 100);
    const lines = [];
    const paused = [];
    for (const r of ev.losers) {
      if (!dry) {
        try { await an.setCreativeStatus(r.c, false); paused.push(r); }
        catch (e) { lines.push(`⚠️ C${r.c.id}: مقدرتش أوقفه — ${e.message}`); continue; }
        await notifyPaused(r, pct).catch((e) => log('warn', 'رسالة الإيقاف: ' + e.message));
      } else paused.push(r);
      lines.push(`⛔ C${r.c.id} · ${r.c.name}\n   صرف ${fmt(r.spend)} ج · ${r.orders} أوردر · ${r.pieces} قطعة\n   ${RATES.map((x, i) => `${x * 100}% = ${r.all[i] < 0 ? `${fmt(-r.all[i])} خسارة` : `${fmt(r.all[i])} ربح`}`).join(' · ')}`);
    }
    // منتج فضل من غير إعلانات شغالة
    const emptied = [...new Set(paused.map((r) => r.c.product_id))].filter((pid) => !db.prepare("SELECT COUNT(*) n FROM creatives WHERE product_id=? AND status='live'").get(pid).n);
    const head = `🧹 مراجعة الخسرانين (كل ${settings.get('loss_check_hours') || 20} ساعة) — الحكم على تسليم ${pct}%`;
    const body = [
      paused.length ? `${dry ? 'هيتوقفوا' : 'اتوقفوا'} ${paused.length} كريتف خسران:\n\n${lines.join('\n')}` : '✅ مفيش كريتفات خسرانة توقف دلوقتي',
      ev.winners.length ? `🟢 كسبانين ومكمّلين: ${ev.winners.map((r) => `C${r.c.id} (${fmt(r.profit)} ج)`).join('، ')}` : null,
      ev.learning.length ? `⏳ لسه بيتعلموا ومش هحكم عليهم (أقل من ${settings.get('loss_min_hours') || 24} ساعة أو مصرفوش ميزانية يوم): ${ev.learning.map((r) => `C${r.c.id}`).join('، ')}` : null,
      emptied.length ? `⚠️ المنتجات دي مبقاش ليها إعلانات شغالة: ${emptied.map((pid) => db.prepare('SELECT name FROM products WHERE id=?').get(pid).name).join('، ')} — اعمل نشر جديد لو عايز تكمّل` : null,
      ev.noCost.size ? `💰 مش محكوم عليهم لأن مفيش تكلفة قطعة: ${[...ev.noCost].join('، ')}` : null,
      paused.length && !dry ? 'تقدر ترجّع أي واحد من صفحة الكريتفات في اللوحة ▶️' : null,
    ].filter(Boolean).join('\n\n');
    await telegram.send(`${head}\n\n${body}`, { cat: 'losers_summary' });
    log('info', `مراجعة الخسرانين: ${paused.length} اتوقفوا`);
    return { paused: paused.map((r) => r.c.id), winners: ev.winners.length, learning: ev.learning.length };
  });
}

// اقتصاديات كل كريتف شغال (للتقرير والقرار): الربح المتوقع عند كل نسبة تسليم + أقصى تكلفة أوردر من غير خسارة
function economics() {
  const rows = db.prepare(`SELECT c.*, p.name, p.unit_cost, p.price FROM creatives c JOIN products p ON p.id=c.product_id
    WHERE c.status IN ('live','paused') AND c.ad_goal='website' ORDER BY c.id`).all();
  return rows.map((c) => {
    const L = lifetime(c);
    const cost = Number(c.unit_cost) || 0;
    const perOrder = L.orders ? (L.value - L.pieces * cost) / L.orders : null; // هامش الأوردر الواحد لو اتسلّم
    return {
      creative_id: c.id, product: c.name, status: c.status, unit_cost: cost || null,
      lifetime_spend: Math.round(L.spend), orders: L.orders, pieces: L.pieces, cpa: L.orders ? Math.round(L.spend / L.orders) : null,
      expected_profit: cost ? Object.fromEntries(RATES.map((r) => [`${r * 100}%`, Math.round(L.at(r))])) : 'تكلفة القطعة مش متحطوطة',
      breakeven_cpa_at_50: cost && perOrder != null ? Math.round(perOrder * 0.5) : null,
    };
  });
}

module.exports = { evaluate, run, economics, lifetime };
