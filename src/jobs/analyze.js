// التقرير اليومي (كل 24 ساعة) + قرار الإيقاف/التشغيل (كل 48 ساعة) + التنفيذ بعد الموافقة
const { db, log } = require('../db');
const settings = require('../settings');
const meta = require('../clients/meta');
const claude = require('../clients/claude');
const telegram = require('../clients/telegram');
const shopify = require('../clients/shopify');
const targeting = require('./targeting');
const { cairoDate, withLock, creativeStats, setState } = require('./util');

// يسحب الأرقام من فيسبوك ويخزنها
async function syncInsights(days = 3) {
  const rows = await meta.adInsights(cairoDate(-days), cairoDate(0));
  const byAd = new Map(db.prepare('SELECT id, meta_ad_id FROM creatives WHERE meta_ad_id IS NOT NULL').all().map((r) => [r.meta_ad_id, r.id]));
  const cols = ['spend', 'impressions', 'reach', 'clicks', 'messages', 'ctr', 'cpm', 'frequency', 'link_clicks', 'lpv', 'atc', 'checkout', 'px_purchases', 'px_value', 'video_3s', 'video_thruplay', 'engagements'];
  const up = db.prepare(`INSERT INTO insights (creative_id, date, ${cols.join(', ')})
    VALUES (@creative_id, @date, ${cols.map((c) => '@' + c).join(', ')})
    ON CONFLICT(creative_id, date) DO UPDATE SET ${cols.map((c) => `${c}=excluded.${c}`).join(', ')}`);
  let n = 0;
  for (const r of rows) {
    const cid = byAd.get(r.ad_id);
    if (!cid) continue; // إعلانات مش معمولة من السيستم — بنتجاهلها
    up.run({ ...r, creative_id: cid });
    n++;
  }
  // الطلبات من Shopify — لو فشلت منوقفش التقرير
  try { await syncOrders(days); } catch (e) { log('error', `Shopify: ${e.message}`); }
  // حالة كل إعلان على فيسبوك (مراجعة/شغال/مرفوض)
  try { await require('./adstatus').sync(); } catch (e) { log('warn', `حالة الإعلانات: ${e.message}`); }
  // وقت آخر سحب ناجح للأرقام (بيظهر تحت زرار «تحديث الأرقام»)
  db.prepare("INSERT INTO settings (key, value) VALUES ('last_insights_sync', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString());
  return n;
}

// يسحب طلبات Shopify ويربطها بالكريتفات (لو Shopify متوصل)
function shopifyReady() {
  return !!(settings.get('shopify_store') && settings.get('shopify_client_id') && settings.get('shopify_client_secret'));
}

async function syncOrders(days = 3) {
  if (!shopifyReady()) return 0;
  const since = new Date(Date.now() - (days + 1) * 86400000).toISOString();
  const orders = await shopify.ordersSince(since);
  saveOrders(orders);
  db.prepare("INSERT INTO settings (key, value) VALUES ('last_orders_sync', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString());
  return orders.length;
}

// يحفظ الأوردرات (لربطها بالإعلانات) ويبعتها لنظام الأوبريشن
function saveOrders(orders) {
  const known = new Set(db.prepare('SELECT id FROM creatives').all().map((r) => r.id));
  const up = db.prepare(`INSERT INTO shopify_orders (order_id, name, date, creative_id, amount, currency, cancelled, utm_source, utm_campaign, utm_content, created_at, province, details)
    VALUES (@order_id, @name, @date, @creative_id, @amount, @currency, @cancelled, @utm_source, @utm_campaign, @utm_content, @created_at, @province, @details)
    ON CONFLICT(order_id) DO UPDATE SET amount=excluded.amount, cancelled=excluded.cancelled, creative_id=excluded.creative_id,
      province=COALESCE(excluded.province, province), details=excluded.details`);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
  for (const o of orders) {
    up.run({ ...o, details: JSON.stringify(o.details), creative_id: known.has(o.creative_id) ? o.creative_id : null, date: fmt.format(new Date(o.created_at)) });
  }
  try {
    return require('../ops/core').importOrders(orders.map((o) => ({ ...o, creative_id: known.has(o.creative_id) ? o.creative_id : null })));
  } catch (e) { log('error', 'الأوبريشن: ' + e.message); return { added: 0, error: e.message }; }
}

function productOrders(productId, days) {
  return db.prepare(`SELECT COUNT(*) n FROM shopify_orders o JOIN creatives c ON c.id=o.creative_id WHERE c.product_id=? AND o.cancelled=0 AND o.date>=?`).get(productId, cairoDate(-days)).n;
}

// السن والنوع والمنصات والمحافظات (آخر N يوم) — ملخص لكل منتج
async function audienceInsights(days) {
  const from = cairoDate(-days), to = cairoDate(0);
  const byAd = new Map(db.prepare('SELECT c.meta_ad_id, p.name FROM creatives c JOIN products p ON p.id=c.product_id WHERE c.meta_ad_id IS NOT NULL').all().map((r) => [r.meta_ad_id, r.name]));
  const summarize = (rows, key) => {
    const m = {};
    for (const r of rows) {
      const prod = byAd.get(r.ad_id); if (!prod) continue;
      const k = key(r);
      const a = ((m[prod] ||= {})[k] ||= { spend: 0, clicks: 0, impressions: 0, messages: 0, px_purchases: 0 });
      a.spend += r.spend; a.clicks += r.clicks; a.impressions += r.impressions; a.messages += r.messages; a.px_purchases += r.px_purchases;
    }
    for (const prod of Object.keys(m)) {
      m[prod] = Object.entries(m[prod]).sort((x, y) => y[1].spend - x[1].spend).slice(0, 10)
        .map(([k, a]) => ({ segment: k, spend: Math.round(a.spend), ctr: a.impressions ? +(100 * a.clicks / a.impressions).toFixed(2) : 0, messages: a.messages, px_purchases: a.px_purchases }));
    }
    return m;
  };
  const out = {};
  try { out.age_gender = summarize(await meta.adBreakdown(from, to, 'age,gender'), (r) => `${r.age} ${r.gender}`); } catch (e) { log('warn', 'السن والنوع: ' + e.message); }
  try { out.placements = summarize(await meta.adBreakdown(from, to, 'publisher_platform,platform_position'), (r) => `${r.platform}/${r.position}`); } catch (e) { log('warn', 'المنصات: ' + e.message); }
  out.shopify_provinces = db.prepare(`SELECT COALESCE(NULLIF(province,''),'?') province, COUNT(*) orders, SUM(cancelled) cancelled, ROUND(SUM(amount)) revenue
    FROM shopify_orders WHERE date>=? GROUP BY province ORDER BY orders DESC LIMIT 12`).all(from);
  out.shopify_all_orders = db.prepare('SELECT COUNT(*) n, SUM(CASE WHEN creative_id IS NOT NULL THEN 1 ELSE 0 END) from_ads, SUM(cancelled) cancelled FROM shopify_orders WHERE date>=?').get(from);
  return out;
}

// البيانات اللي بتتبعت لـ Claude
function snapshot(recentDays) {
  const since = cairoDate(-recentDays);
  const products = db.prepare("SELECT * FROM products WHERE mode != 'off'").all();
  return products.map((p) => ({
    product: { id: p.id, name: p.name, price: p.price, mode: p.mode, ad_goal: p.ad_goal, budget_per_creative: p.budget_per_creative,
      targeting: targeting.snapshot(p), shopify_orders_7d: productOrders(p.id, 7) },
    creatives: db.prepare("SELECT id, batch_date, kind, ad_goal, angle, headline, status, daily_budget FROM creatives WHERE product_id=? AND status IN ('live','paused') ORDER BY id DESC LIMIT 60").all(p.id)
      .map((c) => ({ ...c, days_running: Math.round((Date.parse(cairoDate()) - Date.parse(c.batch_date)) / 86400000), ...creativeStats(c.id, since) })),
  })).filter((x) => x.creatives.length);
}

const SYSTEM = `انت ميديا باير محترف مسؤول عن إعلانات فيسبوك لبراند ملابس مصري. الدفع عند الاستلام.
فيه نوعين إعلانات (ad_goal في كل كريتف):
- messages: هدفه رسايل على البيدج والطلب بيتقفل في الشات. المقياس الأهم: تكلفة الرسالة (cost_per_message).
- website: بيودّي على صفحة المنتج في موقع Shopify. المقياس الأهم: تكلفة الطلب الحقيقي من Shopify (cost_per_order) والعائد (roas = الإيراد ÷ الصرف). الطلبات دي متسجلة من Shopify نفسه ومربوطة بالكريتف بالـ UTM، والطلبات الملغية مش محسوبة.
القمع الكامل لكل كريتف (من فيسبوك): link_clicks ضغطات اللينك ← lpv فتح الصفحة ← atc إضافة للسلة ← checkout بدء الدفع ← px_purchases مشتريات البيكسل (px_value قيمتها). ونسب التحويل: lpv_rate (ضغطة←صفحة)، atc_rate (صفحة←سلة)، conv_rate (صفحة←أوردر Shopify).
استخدم القمع عشان تحدد المشكلة فين: CTR واطي = الكريتف مش جاذب. lpv_rate واطي = الصفحة بطيئة أو ضغطات غلط. atc_rate واطي = الصفحة/السعر مش مقنعين. سلة كتير وأوردرات قليلة = مشكلة في الدفع/الشحن.
فيه كمان تقسيم حسب السن والنوع والمنصات، ومحافظات أوردرات Shopify ونسبة الإلغاء فيها — استخدمهم في التوصيات.
مشتريات البيكسل ممكن تختلف عن أوردرات Shopify — أوردرات Shopify هي الحقيقة.
متقارنش رسايل بطلبات — قارن كل كريتف بالكريتفات اللي من نفس النوع ونفس المنتج. بعد المقياس الأساسي: CTR و CPM والـ frequency.
قواعد الحكم:
- متحكمش نهائي على كريتف صرف أقل من ضعف متوسط تكلفة النتيجة (رسالة أو طلب) عند المنتج أو عمره أقل من يومين — ده "لسه بيتعلم".
- الكريتف اللي صرف كتير ومجابش نتايج، أو تكلفة النتيجة عنده أعلى بكتير من متوسط المنتج = خسران.
- frequency فوق 3 مع ارتفاع التكلفة = الجمهور زهق من الكريتف.
- الأرقام بالجنيه المصري. اكتب بالعامية المصرية، مختصر وواضح، من غير جداول ماركداون (تليجرام).`;

// بنشيك على حالة الدفع في الحساب الإعلاني كل تقرير
async function checkMetaAccount() {
  for (const acc of meta.accounts()) await meta.withAcc(acc.acc, () => checkOneAccount(meta.accounts().length > 1 ? ' ' + acc.name : ''));
}

async function checkOneAccount(nm) {
  try {
    const a = await meta.accountStatus();
    const st = Number(a.account_status);
    if (st === 3 || st === 9) await require('../alerts').balanceAlert('meta', `حالة الحساب${nm}: ${st === 3 ? 'عليه مبلغ متدفعش (UNSETTLED)' : 'في فترة سماح (IN_GRACE_PERIOD)'}`);
    else if (st === 2) await require('../alerts').balanceAlert('meta', `الحساب${nm} متقفل (disable_reason=${a.disable_reason})`);
    // سقف الصرف للحساب (لو متحدد) قرب يخلص
    const cap = Number(a.spend_cap || 0), spent = Number(a.amount_spent || 0);
    if (cap > 0 && spent / cap >= 0.9) await require('../alerts').balanceAlert('meta', `سقف صرف الحساب${nm} قرب يخلص: اتصرف ${Math.round(spent / 100)} من ${Math.round(cap / 100)}`);
  } catch (e) { log('error', `حالة الحساب الإعلاني${nm}: ` + e.message); }
}

async function dailyReport() {
  return withLock('report', async () => {
    await checkMetaAccount();
    await syncInsights(3);
    const data = snapshot(1);
    // ملف الإكسيل بيتبعت حتى لو مفيش إعلانات (عشان الأوردرات)
    const sendExcel = () => require('./excel').sendReport({ days: 7, cat: 'daily_excel' }).catch((e) => log('error', 'ملف الإكسيل: ' + e.message));
    if (!data.length) { await sendExcel(); return { skipped: 'مفيش إعلانات' }; }
    const audience = await audienceInsights(7);
    const text = await claude.ask({
      system: SYSTEM,
      maxTokens: 5000,
      messages: [{ role: 'user', content: `دي بيانات كل الإعلانات (recent = امبارح، lifetime = من أول ما اشتغل):\n${JSON.stringify(data)}\n\nالجمهور والمنصات والمحافظات (آخر ٧ أيام):\n${JSON.stringify(audience)}\n\nالربح لكل كريتف من أول ما اشتغل (الدفع عند الاستلام): expected_profit = الربح المتوقع بعد الإعلانات وتكلفة القطع عند كل نسبة تسليم، breakeven_cpa_at_50 = أقصى تكلفة أوردر من غير خسارة لو اتسلّم 50%. احكم على الكسبان والخسران بالربح ده مش بعدد الأوردرات بس، ولو تكلفة القطعة مش متحطوطة قول كده:\n${JSON.stringify(require('./losers').economics())}\n\nاكتب تقرير اليوم لصاحب البراند بالترتيب ده:\n📊 ملخص امبارح لكل منتج (الصرف، والرسايل وتكلفة الرسالة، أو طلبات Shopify وتكلفة الطلب والعائد والربح المتوقع لو اتسلّم 50%)\n✅ استمر فيه (الكسبانين ولماذا)\n⛔ ممكن يتوقف (الخسرانين ولماذا)\n⏳ لسه بيتعلم\n🔎 القمع: فين بنخسر الناس (لكل منتج في سطر)
👥 الجمهور: أحسن سن/نوع ومنصة ومحافظة، وأي حاجة لازم تتشال
💡 الصح نعمل إيه النهارده (٣ نقط عملية بالكتير)\nاكتب رقم الكريتف بالشكل C123.` }],
    });
    const pb = require('./spend').profitBlock(cairoDate(-1));
    const body = `📈 تقرير الإعلانات — ${cairoDate()}\n\n${text}${pb ? `\n\n━━━━━━━━━━\n📅 امبارح — ${pb}` : ''}`;
    db.prepare("INSERT INTO reports (kind, body) VALUES ('daily', ?)").run(body);
    await telegram.send(body, { cat: 'daily_report' });
    await sendExcel();
    return { ok: true };
  });
}

async function decide() {
  return withLock('decide', async () => {
    await syncInsights(3);
    const data = snapshot(2);
    if (!data.length) return { skipped: 'مفيش إعلانات' };
    const maxPct = Number(settings.get('max_budget_increase_pct')) || 50;
    const text = await claude.ask({
      system: SYSTEM,
      maxTokens: 5000,
      messages: [{ role: 'user', content: `دي بيانات كل الإعلانات (recent = آخر ٤٨ ساعة، lifetime = من أول ما اشتغل):\n${JSON.stringify(data)}\n\nالجمهور والمنصات والمحافظات (آخر ٧ أيام):\n${JSON.stringify(await audienceInsights(7))}\n\nالربح لكل كريتف من أول ما اشتغل (الدفع عند الاستلام، فمش كل الأوردرات بتتسلّم): expected_profit = الربح المتوقع بعد خصم الإعلانات وتكلفة القطع عند كل نسبة تسليم، و breakeven_cpa_at_50 = أقصى تكلفة أوردر من غير خسارة لو اتسلّم 50%:\n${JSON.stringify(require('./losers').economics())}\n\nقرر إيه اللي يتوقف وإيه اللي يتشغل. الحكم الأساسي على الربح المتوقع عند تسليم 50% (مش عدد الأوردرات بس): كسبان واضح → زوّد ميزانيته، خسران واضح بعد صرف كافي → وقفه. زيادة الميزانية الأحسن متعديش 20% مرة واحدة عشان التعلّم ميرجعش من الأول. المسموح:\n- pause: إيقاف كريتف شغال (status=live)\n- activate: إعادة تشغيل كريتف متوقف (status=paused) لو كان كسبان قبل كده\n- set_budget: تغيير الميزانية اليومية لكريتف كسبان (الزيادة بحد أقصى ${maxPct}% من ميزانيته الحالية، ومتقلّش عن 100 جنيه)\nمتلمسش اللي لسه بيتعلم.\n\nوراجع الاستهداف لكل منتج (product.targeting) — بحذر، لأن تغيير الاستهداف بيرجّع الإعلانات لمرحلة التعلم:\n- set_interests: تغيير اهتمامات منتج (product_id + interests: 5-12 اهتمام بالإنجليزي بأسمائها في Meta). بس لو المنتج كله أداؤه ضعيف بوضوح بعد صرف كافي، أو الجمهور صغير/الـ frequency عالي.\n- set_advantage: تشغيل أو قفل Advantage+ لمنتج (product_id + value 1 أو 0). شغّله لو منتج موقع وجاب 50 طلب Shopify أو أكتر في آخر ٧ أيام (shopify_orders_7d) وأداؤه مستقر؛ اقفله لو اتشغل وأداؤه وقع.\n- متغيرش استهداف منتج اتغير استهدافه من أقل من ٤ أيام (last_changed)، ولو مفيش سبب واضح سيبه.\n\nرجّع JSON بس:\n{"summary":"ملخص قصير بالعامية للقرار","actions":[{"action":"pause|activate|set_budget","creative_id":123,"new_budget":450,"reason":"السبب في سطر"},{"action":"set_interests","product_id":1,"interests":["..."],"reason":"..."},{"action":"set_advantage","product_id":1,"value":1,"reason":"..."}]}` }],
    });
    const plan = claude.extractJson(text);
    const actions = validate(plan.actions || [], maxPct);
    setState('last_decision', Date.now());

    if (!actions.length) {
      const body = `🧠 قرار الـ ٤٨ ساعة — ${cairoDate()}\n\n${plan.summary || ''}\n\nمفيش تغييرات مطلوبة دلوقتي ✅`;
      db.prepare("INSERT INTO reports (kind, body, actions, status) VALUES ('decision', ?, '[]', 'executed')").run(body);
      await telegram.send(body, { cat: 'decision' });
      return { actions: 0 };
    }

    const icon = { pause: '⛔ أوقف', activate: '▶️ شغّل', set_budget: '💰 ميزانية', set_interests: '🎯 استهداف', set_advantage: '🎚 Advantage+' };
    const lines = actions.map((a, i) => {
      if (a.action === 'set_interests') return `${i + 1}. ${icon[a.action]} «${a.product}»\n   من: ${a.old.join('، ') || '-'}\n   لـ: ${a.interests.join('، ')}\n   ${a.reason}\n   ⚠️ الإعلانات الشغالة هترجع لمرحلة التعلم`;
      if (a.action === 'set_advantage') return `${i + 1}. ${icon[a.action]} «${a.product}»: ${a.value === '1' ? 'تشغيل (فيسبوك يوسّع)' : 'قفل (استهداف دقيق)'}\n   ${a.reason}\n   ⚠️ الإعلانات الشغالة هترجع لمرحلة التعلم`;
      return `${i + 1}. ${icon[a.action]} C${a.creative_id} (${a.product})${a.action === 'set_budget' ? `: ${a.old_budget} ← ${a.new_budget} ج/يوم` : ''}\n   ${a.reason}`;
    });
    const body = `🧠 قرار الـ ٤٨ ساعة — ${cairoDate()}\n\n${plan.summary || ''}\n\n${lines.join('\n')}`;
    const r = db.prepare("INSERT INTO reports (kind, body, actions, status) VALUES ('decision', ?, ?, 'pending')").run(body, JSON.stringify(actions));
    await telegram.send(body, {
      cat: 'decision',
      reply_markup: { inline_keyboard: [[
        { text: '✅ نفّذ', callback_data: `dec:${r.lastInsertRowid}:yes` },
        { text: '❌ لأ', callback_data: `dec:${r.lastInsertRowid}:no` },
      ]] },
    });
    return { actions: actions.length, reportId: r.lastInsertRowid };
  });
}

// نتأكد إن كل قرار منطقي قبل ما يوصلك
function validate(actions, maxPct) {
  const out = [];
  for (const a of actions) {
    if (a.action === 'set_interests' || a.action === 'set_advantage') {
      const p = db.prepare('SELECT * FROM products WHERE id=?').get(Number(a.product_id));
      if (!p || p.mode === 'off') continue;
      if (p.targeting_changed_at && Date.now() - Date.parse(p.targeting_changed_at.replace(' ', 'T') + 'Z') < 4 * 86400000) continue;
      if (a.action === 'set_interests') {
        const list = (Array.isArray(a.interests) ? a.interests : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
        if (list.length < 3 || meta.advantageOn(p)) continue;
        out.push({ action: 'set_interests', product_id: p.id, product: p.name, interests: list, old: meta.parseInterests(p.interests).map((i) => i.name), reason: a.reason });
      } else {
        const v = Number(a.value) === 1 ? '1' : '0';
        if ((meta.advantageOn(p) ? '1' : '0') === v) continue;
        out.push({ action: 'set_advantage', product_id: p.id, product: p.name, value: v, reason: a.reason });
      }
      continue;
    }
    const c = db.prepare('SELECT c.*, p.name pname, p.mode FROM creatives c JOIN products p ON p.id=c.product_id WHERE c.id=?').get(Number(a.creative_id));
    if (!c || c.mode === 'off' || !c.meta_adset_id) continue;
    if (a.action === 'pause' && c.status === 'live') out.push({ action: 'pause', creative_id: c.id, product: c.pname, reason: a.reason });
    else if (a.action === 'activate' && c.status === 'paused') out.push({ action: 'activate', creative_id: c.id, product: c.pname, reason: a.reason });
    else if (a.action === 'set_budget' && c.status === 'live') {
      const old = c.daily_budget;
      const nb = Math.round(Math.max(100, Math.min(Number(a.new_budget), old * (1 + maxPct / 100))));
      if (nb && nb !== old) out.push({ action: 'set_budget', creative_id: c.id, product: c.pname, old_budget: old, new_budget: nb, reason: a.reason });
    }
  }
  return out;
}

async function setCreativeStatus(c, live) {
  const st = live ? 'ACTIVE' : 'PAUSED';
  await meta.setStatus(c.meta_adset_id, st);
  if (c.meta_ad_id) await meta.setStatus(c.meta_ad_id, st);
  // meta_status بيتحدّث هنا على طول عشان اللوحة متفضلش تقول «Active» لحد المزامنة الجاية (adstatus.sync بيصححها بعدين)
  db.prepare('UPDATE creatives SET status=?, meta_status=? WHERE id=?').run(live ? 'live' : 'paused', st, c.id);
}

async function executeDecision(reportId) {
  const rep = db.prepare("SELECT * FROM reports WHERE id=? AND kind='decision'").get(reportId);
  if (!rep || rep.status !== 'pending') return 'القرار ده اتنفذ أو اتلغى قبل كده';
  db.prepare("UPDATE reports SET status='approved' WHERE id=?").run(reportId);
  const results = [];
  for (const a of JSON.parse(rep.actions)) {
    if (a.action === 'set_interests' || a.action === 'set_advantage') {
      try {
        if (a.action === 'set_interests') db.prepare('UPDATE products SET interest_keywords=?, interests=NULL WHERE id=?').run(a.interests.join(', '), a.product_id);
        else db.prepare('UPDATE products SET advantage_audience=? WHERE id=?').run(a.value, a.product_id);
        const r = await targeting.applyToLive(a.product_id);
        results.push(`${r.errors.length ? '⚠️' : '✅'} «${a.product}» ${a.action === 'set_interests' ? 'الاهتمامات اتغيرت' : 'Advantage+ ' + (a.value === '1' ? 'اشتغل' : 'اتقفل')} — ${r.updated} إعلان اتحدث${r.errors.length ? '\n   ' + r.errors.join('\n   ') : ''}`);
      } catch (e) {
        results.push(`❌ «${a.product}» ${a.action}: ${e.message}`);
      }
      continue;
    }
    const c = db.prepare('SELECT * FROM creatives WHERE id=?').get(a.creative_id);
    try {
      if (a.action === 'pause') await setCreativeStatus(c, false);
      if (a.action === 'activate') await setCreativeStatus(c, true);
      if (a.action === 'set_budget') {
        await meta.setDailyBudget(c.meta_adset_id, a.new_budget);
        db.prepare('UPDATE creatives SET daily_budget=? WHERE id=?').run(a.new_budget, c.id);
      }
      results.push(`✅ C${c.id} ${a.action}`);
    } catch (e) {
      results.push(`❌ C${c.id} ${a.action}: ${e.message}`);
    }
  }
  const result = results.join('\n');
  db.prepare("UPDATE reports SET status='executed', result=? WHERE id=?").run(result, reportId);
  log('info', `تنفيذ القرار #${reportId}\n${result}`);
  return result;
}

function rejectDecision(reportId) {
  db.prepare("UPDATE reports SET status='rejected' WHERE id=? AND status='pending'").run(reportId);
}

module.exports = { audienceInsights, checkMetaAccount, syncOrders, saveOrders, shopifyReady, syncInsights, dailyReport, decide, executeDecision, rejectDecision, setCreativeStatus };
