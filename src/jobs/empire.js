// روبوت Stores Empire: كل أوردر Shopify جديد بيتسجل فاتورة هناك لوحده — بنفس خطوات الموظف:
// المحافظة ← المنتج (لو مش موجود يتعمل) ← المخزون (لو مش موجود 500، لو أقل من 100 يتكمّل 100) ← العميل ← الفاتورة بنفس إجمالي Shopify
const { db, log } = require('../db');
const settings = require('../settings');
const se = require('../clients/empire');
const { getState, setState } = require('./util');

db.exec(`CREATE TABLE IF NOT EXISTS empire_orders (
  order_id TEXT PRIMARY KEY,
  name TEXT,
  status TEXT,              -- posting | done | failed
  invoice_id TEXT,
  total REAL,
  error TEXT,
  tries INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
)`);

// ───── تطبيع الأسماء العربي ─────
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[ً-ٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const key = (s) => norm(s).replace(/\s+/g, '').replace(/^ال/, '');

// محافظات Shopify بالإنجليزي ← عربي
const PROVINCES = {
  cairo: 'القاهرة', helwan: 'القاهرة', giza: 'الجيزة', '6thofoctober': 'الجيزة', alexandria: 'الاسكندرية',
  qalyubia: 'القليوبية', alqalyubia: 'القليوبية', sharqia: 'الشرقية', alsharqia: 'الشرقية', dakahlia: 'الدقهلية',
  gharbia: 'الغربية', monufia: 'المنوفية', beheira: 'البحيرة', kafrelsheikh: 'كفر الشيخ', damietta: 'دمياط',
  portsaid: 'بورسعيد', ismailia: 'الاسماعيلية', suez: 'السويس', faiyum: 'الفيوم', fayoum: 'الفيوم', benisuef: 'بني سويف',
  minya: 'المنيا', asyut: 'اسيوط', assiut: 'اسيوط', sohag: 'سوهاج', qena: 'قنا', luxor: 'الاقصر', aswan: 'اسوان',
  redsea: 'البحر الاحمر', northcoast: 'الساحل الشمالي', newvalley: 'الوادي الجديد', matrouh: 'مطروح', northsinai: 'شمال سيناء', southsinai: 'جنوب سيناء',
};
const enKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// «من=إلى» سطر سطر من الإعدادات
function mapSetting(name) {
  const m = new Map();
  for (const line of String(settings.get(name) || '').split(/\n+/)) {
    const [a, b] = line.split('=');
    if (a && b) m.set(key(a), b.trim());
  }
  return m;
}

const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
const local10 = (p) => { const d = digits(p); return d.length >= 10 ? d.slice(-10) : null; };

// ───── اللي بنجيبه من Stores Empire مرة لكل لفة ─────
async function context(b = se.branch()) {
  b = Number(b);
  const [districts, products, storage] = await Promise.all([
    se.all('/api/settings/districts/'),
    se.all(`/api/products/products/?branch=${b}`),
    se.all(`/api/storage/storage/?branch=${b}`),
  ]);
  return { b, districts, products, storage, fieldCache: new Map() };
}

// فرع الأوردر = فرع منتجاته (من كارت المنتج في اللوحة)، والافتراضي من الإعدادات
function branchOf(d) {
  const set = new Set((d.items || []).map((it) => Number(ourProduct(it)?.se_branch) || se.branch()));
  // منتجات من فروع مختلفة في نفس الأوردر → الأوردر كله في Dabbour Empire
  if (set.size > 1) return 3;
  return [...set][0] || se.branch();
}
// كاش لكل فرع في نفس اللفة
async function ctxFor(cache, d) {
  const b = branchOf(d);
  if (!cache[b]) cache[b] = await context(b);
  return cache[b];
}

// القاهرة والجيزة والقليوبية: بالدور بين المناطق الـ3 (1 ← 2 ← 3 ← 1 …)
const GREATER_CAIRO = ['القاهرة', 'الجيزة', 'القليوبية'].map(key);
function rotateCairo(ctx) {
  const zones = ctx.districts.filter((x) => /القاهره والجيزه/.test(norm(x.name)))
    .sort((a, b) => (Number(digits(a.name)) || 0) - (Number(digits(b.name)) || 0));
  if (!zones.length) return null;
  if (ctx.dry) return zones[Number(getState('se_cairo_turn') || 0) % zones.length];
  const turn = Number(getState('se_cairo_turn') || 0);
  setState('se_cairo_turn', turn + 1);
  return zones[turn % zones.length];
}

function findDistrict(ctx, province, city) {
  // المحافظة الأول بالكامل، والمدينة بس لو المحافظة ملهاش منطقة
  const overrides = mapSetting('se_district_map');
  for (const p of [province, city]) {
    if (!p) continue;
    const names = [overrides.get(key(p)), PROVINCES[enKey(p)], p].filter(Boolean);
    if (names.some((n) => GREATER_CAIRO.includes(key(n)))) return rotateCairo(ctx);
    for (const n of names) {
      const d = ctx.districts.find((x) => key(x.name) === key(n));
      if (d) return d;
    }
  }
  return null;
}

// Claude بيقرا المدينة والعنوان ويقول المحافظة الصح — لو مش متأكد بنسيب اختيار العميل
const GOVS = ['القاهرة', 'الجيزة', 'القليوبية', 'الاسكندرية', 'الشرقية', 'الدقهلية', 'الغربية', 'المنوفية', 'البحيرة', 'كفر الشيخ', 'دمياط', 'بورسعيد', 'الاسماعيلية', 'السويس', 'الفيوم', 'بني سويف', 'المنيا', 'اسيوط', 'سوهاج', 'قنا', 'الاقصر', 'اسوان', 'البحر الاحمر', 'الوادي الجديد', 'مطروح', 'شمال سيناء', 'جنوب سيناء'];
// نفس العنوان بيتراجع مرة واحدة (روبوت Stores Empire + فواتير الأوبريشن بيسألوا على نفس الأوردر)
const govCache = new Map();
function checkGovernorate(province, city, address) {
  const k = [province, city, address].join('|');
  if (!govCache.has(k)) {
    if (govCache.size > 300) govCache.clear();
    // الرد الفاضي (فشل / مقفول) مبيتحفظش
    govCache.set(k, askGovernorate(province, city, address).then((r) => { if (!('gov' in r)) govCache.delete(k); return r; }));
  }
  return govCache.get(k);
}
async function askGovernorate(province, city, address) {
  if (settings.get('se_check_gov') === '0' || (!city && !address)) return {};
  const chosenAr = PROVINCES[enKey(province)] || province || '';
  try {
    const claude = require('../clients/claude');
    const out = await claude.ask({
      maxTokens: 300,
      system: 'انت خبير في جغرافيا مصر (المحافظات والمراكز والمدن والأحياء والقرى). رد JSON بس.',
      messages: [{ role: 'user', content: `عميل مصري ملا بيانات الشحن كده:
المحافظة اللي اختارها: ${chosenAr || '—'}
المدينة: ${city || '—'}
العنوان: ${address || '—'}

العنوان والمدينة في أنهي محافظة فعلًا؟ اختار من: ${GOVS.join('، ')}.
- لو المدينة/العنوان واضحين إنهم في محافظة تانية غير اللي اختارها (مثلاً «مدينة نصر» = القاهرة، «الهرم» أو «6 أكتوبر» = الجيزة، «شبرا الخيمة» أو «الخانكة» = القليوبية، «المنصورة» = الدقهلية) → sure=true.
- لو العنوان مش واضح أو اسم مكان موجود في أكتر من محافظة → sure=false.
{"governorate":"…","sure":true,"reason":"كلمتين: ليه"}` }],
    });
    const j = claude.extractJson(out) || {};
    const g = GOVS.find((x) => key(x) === key(j.governorate));
    if (!g) return {};
    const changed = !!(j.sure && key(g) !== key(chosenAr));
    return { gov: changed ? g : null, changed, reason: String(j.reason || '').slice(0, 80) };
  } catch (e) {
    log('warn', 'مراجعة المحافظة: ' + e.message);
    return {};
  }
}

// منطقة الأوردر من بيانات Shopify بعد مراجعة العنوان (لرجوع الملغي)
async function districtFor(row, districts) {
  const d = JSON.parse(row.details || '{}');
  const chosen = d.province || row.province;
  const fix = await checkGovernorate(chosen, d.city, d.address);
  return findDistrict({ districts }, fix.gov || chosen, d.city);
}

// قيم المقاسات والألوان اللي المنتج بيقبلها
async function fields(ctx, productId) {
  if (!ctx.fieldCache.has(productId)) ctx.fieldCache.set(productId, await se.req('GET', `/api/storage/storage/get_product_settings/?product_id=${productId}`));
  return ctx.fieldCache.get(productId);
}

// «بيج» أو «XL / بيج» ← { size, color } بأسماء Stores Empire
async function variantValues(ctx, productId, variant) {
  const f = await fields(ctx, productId);
  const sizes = f.first_field?.settings || [], colors = f.second_field?.settings || [];
  const aliases = mapSetting('se_color_map');
  const parts = String(variant || '').split(/\s*[/|,،-]\s*/).map((s) => s.trim()).filter((s) => s && !/default/i.test(s));
  let size = null, color = null;
  for (const p of parts) {
    const want = aliases.get(key(p)) || p;
    const c = colors.find((x) => key(x.value) === key(want));
    if (c && !color) { color = c; continue; }
    const s = sizes.find((x) => key(x.value) === key(want));
    if (s && !size) size = s;
  }
  if (!size) size = sizes.find((x) => key(x.value) === key('لا يوجد'));
  if (!color && !parts.length) color = colors.find((x) => key(x.value) === key('لا يوجد'));
  return { size, color, parts, f };
}

// منتجنا في اللوحة (للتكلفة وأغلى سعر للقطعة)
function ourProduct(item) {
  const rows = db.prepare('SELECT * FROM products').all();
  return rows.find((p) => item.product_id && p.shopify_product_id === item.product_id) || rows.find((p) => key(p.name) === key(item.title)) || null;
}
// الأوردر بيتسجل في أنهي سيستم: HOTAN OPERATION لو كل منتجاته متعلّمة عليه قبل الأوردر، غير كده Stores Empire (الافتراضي)
function systemOf(row) {
  const items = JSON.parse(row.details || '{}').items || [];
  if (!items.length) return 'empire';
  const t = new Date(row.created_at).getTime();
  const ok = items.every((i) => {
    const p = ourProduct(i);
    return p?.order_system === 'hotan' && p.order_system_at && new Date(p.order_system_at).getTime() <= t;
  });
  return ok ? 'hotan' : 'empire';
}
// متسجل في HOTAN OPERATION بس (ومالوش أي محاولة هنا)
const onlyHotan = (orderId) => { require('../op/db'); return !!db.prepare('SELECT 1 FROM op_orders WHERE shopify_id=? AND NOT EXISTS (SELECT 1 FROM empire_orders WHERE order_id=op_orders.shopify_id)').get(orderId); };
const forEmpire = (row, hasRow) => hasRow || (systemOf(row) === 'empire' && !onlyHotan(row.order_id));
function maxPiecePrice(p, item) {
  const prices = [Number(p?.price) || 0, Number(item.price) || 0];
  try { for (const o of JSON.parse(p?.qty_offers || '[]')) if (o.qty > 0) prices.push(o.total / o.qty); } catch {}
  return Math.round(Math.max(...prices));
}

async function ensureProduct(ctx, item, plan) {
  let p = ctx.products.find((x) => key(x.name) === key(item.title));
  if (p) return p;
  const models = se.list(await se.req('GET', '/api/products/product-models/'));
  const model = models.find((m) => key(m.name) === key('مقاس ولون'));
  if (!model) throw new Error('موديل «مقاس ولون» مش لاقيه في Stores Empire');
  plan.push(`➕ منتج جديد «${item.title}»`);
  if (ctx.dry) { const fake = { id: null, name: item.title, _new: true }; ctx.products.push(fake); return fake; }
  p = await se.req('POST', '/api/products/products/', { name: item.title.trim(), product_model: model.id, branch: ctx.b });
  ctx.products.push(p);
  return p;
}

async function ensureStock(ctx, item, product, plan) {
  if (product._new) { plan.push(`📦 مخزون أولي «${item.variant || ''}» 500`); return { id: null, sales_price: maxPiecePrice(ourProduct(item), item), available_quantity: 500 }; }
  let v = await variantValues(ctx, product.id, item.variant);
  // لون مش موجود في Stores Empire → نضيفه لقايمة الألوان (زي الموظف ما بيعمل من الإعدادات)
  if (!v.color) {
    const sizes = v.f.first_field?.settings || [];
    const name = v.parts.find((p) => !sizes.some((x) => key(x.value) === key(p)));
    const typeId = v.f.second_field?.type_id;
    if (name && typeId) {
      plan.push(`🎨 لون جديد «${name}» اتضاف لألوان Stores Empire`);
      if (!ctx.dry) {
        await se.req('POST', '/api/settings/settings/', { type: typeId, value: name.trim() });
        ctx.fieldCache.delete(product.id);
        v = await variantValues(ctx, product.id, item.variant);
      } else v = { ...v, color: { id: null, value: name } };
    }
  }
  if (!v.color) throw new Error(`اللون «${v.parts.join(' / ') || item.variant}» مش موجود في ألوان Stores Empire — ضيفه في «أسماء الألوان» في الإعدادات (مثال: مينت جرين=منت جرين)`);
  if (!v.size) throw new Error(`المقاس «${item.variant}» مش موجود ولا «لا يوجد»`);
  let st = ctx.storage.find((s) => s.product === product.id && s.first_field_value === v.size.id && s.second_field_value === v.color.id);
  const ours = ourProduct(item);
  if (!st) {
    const cost = Number(ours?.unit_cost) || 0;
    if (!cost) throw new Error(`«${item.title}» ملوش تكلفة قطعة في اللوحة — اكتبها في كارت المنتج`);
    const sale = maxPiecePrice(ours, item);
    plan.push(`📦 مخزون أولي «${item.title} — ${v.size.value} | ${v.color.value}»: 500 قطعة، دخول ${cost}، بيع ${sale}`);
    if (ctx.dry) return { id: null, sales_price: sale, available_quantity: 500 };
    const base = { product: product.id, branch: ctx.b, first_field_value: v.size.id, second_field_value: v.color.id, entry_price: cost, sales_price: sale };
    let r, errs = [];
    for (const [path, body] of [
      ['/api/storage/storage/manage_inventory/', { ...base, transaction_type: 'initial_stock', action: 'initial_stock', quantity: 500, qty: 500, initial_qty: 500 }],
      ['/api/storage/storage/', { ...base, qty: 500, initial_qty: 500, current_qty: 500 }],
    ]) {
      try { r = await se.req('POST', path, body); break; } catch (e) { errs.push(e.message); }
    }
    if (!r) throw new Error('إضافة المخزون فشلت — ' + errs.join(' / '));
    st = r.storage || r;
    ctx.storage.push(st);
  } else if (Number(st.available_quantity) < 100) {
    const add = 100 - Number(st.available_quantity);
    plan.push(`📦 «${item.title} — ${v.color.value}» كان ${st.available_quantity} ← اتكمّل لـ 100`);
    if (!ctx.dry) {
      try {
        await se.req('POST', '/api/storage/storage/manage_inventory/', { storage: st.id, storage_id: st.id, transaction_type: 'add', quantity: add, qty: add, unit_price: st.entry_price });
        st.available_quantity = 100;
      } catch (e) { plan.push(`⚠️ تكميل المخزون فشل (${e.message}) — كمّله يدوي`); }
    }
  }
  return st;
}

async function ensureClient(ctx, o, d, plan) {
  const p10 = local10(d.phone);
  if (!p10) throw new Error('رقم التليفون مش واضح: ' + (d.phone || '—'));
  const found = se.list(await se.req('GET', `/api/clients/clients/search/?q=${p10}&branch=${ctx.b}`))
    .find((c) => [c.whatsapp_number, c.phone, c.phone_2, c.phone_3].some((x) => local10(x) === p10));
  if (found) { plan.push(`👤 العميل موجود: ${found.name}`); return found; }
  const body = {
    name: (d.customer || 'عميل').trim(), whatsapp_number: '20' + p10, phone: '0' + p10,
    address: [d.province, d.city, d.address].filter(Boolean).join(' '),
    preferred_language: 'ar', whatsapp_notifications_enabled: false, branch: ctx.b,
  };
  plan.push(`👤 عميل جديد: ${body.name} — ${body.whatsapp_number} — ${body.address}`);
  if (ctx.dry) return { id: null, name: body.name };
  return se.req('POST', '/api/clients/clients/', body);
}

// أوردر واحد ← فاتورة. dry = يرجّع الخطة من غير ما يسجّل حاجة
async function processOrder(row, ctx) {
  const d = JSON.parse(row.details || '{}');
  const plan = [];
  // مراجعة المحافظة من العنوان: عملاء كتير بيختاروا محافظة غلط في Shopify
  const chosen = d.province || row.province;
  const fix = await checkGovernorate(chosen, d.city, d.address);
  const gov = fix.gov || chosen;
  if (fix.changed) plan.push(`⚠️ المحافظة اتصلحت: العميل اختار «${PROVINCES[enKey(chosen)] || chosen}» بس العنوان في «${fix.gov}» (${fix.reason})`);
  const district = findDistrict(ctx, gov, d.city);
  if (!district) throw new Error(`المحافظة «${gov || '—'}» مش موجودة في مناطق Stores Empire — ضيفها أو اكتبها في «أسماء المحافظات» في الإعدادات`);
  plan.push(`📍 ${district.name}`);
  // العميل الأول — علشان يتسجل حتى لو حصلت مشكلة في المخزون
  const client = await ensureClient(ctx, row, d, plan);
  const items = [];
  for (const it of d.items || []) {
    const product = await ensureProduct(ctx, it, plan);
    const st = await ensureStock(ctx, it, product, plan);
    items.push({ product_storage: st.id, storage_id: st.id, quantity: it.qty, price: Number(st.sales_price) });
    plan.push(`🛍 ${it.title} (${it.variant || '—'}) × ${it.qty} = ${Number(st.sales_price) * it.qty}`);
  }
  if (!items.length) throw new Error('الأوردر مفيهوش منتجات');
  const delivery = Number(settings.get('se_delivery') || 80);
  const sub = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const total = Math.round(Number(row.amount) || 0);
  const diff = sub + delivery - total; // موجب = خصم، سالب = تكلفة إضافية
  const weights = (d.items || []).filter((i) => i.weight).map((i) => `وزن العميل ${String(i.weight).replace(/\s*(كجم|كيلو|kg)\s*$/i, "")} كجم`);
  const note = [...weights, `Shopify ${row.name}`].join(' — ');
  const body = {
    client: client.id, district: district.id, branch: ctx.b, delivery_cost: delivery,
    discount: diff > 0 ? diff : 0, extra_cost: diff < 0 ? -diff : 0, personal_discount: 0, personal_note: note,
    invoice_status: Number(settings.get('se_invoice_status') || 2), payment_status: null, items,
  };
  plan.push(`🧾 ${sub} + شحن ${delivery}${diff > 0 ? ` − خصم ${diff}` : diff < 0 ? ` + إضافي ${-diff}` : ''} = ${total} — ملاحظة: ${note}`);
  if (ctx.dry) return { plan, body };
  let inv;
  try { inv = await se.req('POST', '/api/invoices/invoices/', body); } catch (e) {
    // لو الموقع طلب رقم تسلسلي: ناخد آخر رقم ونزوّد واحد
    if (!/serial_number/.test(e.message)) throw e;
    body.serial_number = await nextSerial(ctx);
    inv = await se.req('POST', '/api/invoices/invoices/', body);
  }
  return { plan, invoice: inv };
}

async function lastInvoice(ctx) {
  const d = await se.req('GET', `/api/invoices/invoices/search/?branch=${ctx.b}&page=1`);
  return se.list(d)[0] || null;
}
async function nextSerial(ctx) {
  const s = String((await lastInvoice(ctx))?.serial_number || '');
  const m = s.match(/^(.*?)(\d+)$/);
  if (!m) throw new Error('الموقع طالب رقم تسلسلي للفاتورة ومش عارف شكله (آخر رقم: ' + (s || '—') + ')');
  return m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0');
}

let running = null;

// الأوردرات الجديدة اللي لسه متسجلتش
async function pushNew() {
  if (settings.get('se_enabled') !== '1' || !settings.get('se_username') || !settings.get('se_password')) return { skipped: true };
  if (running) return running;
  running = (async () => {
    let start = getState('se_start_at');
    if (!start) { start = new Date().toISOString(); setState('se_start_at', start); }
    const rows = db.prepare(`SELECT o.*, e.order_id IS NOT NULL has_row FROM shopify_orders o LEFT JOIN empire_orders e ON e.order_id=o.order_id
      WHERE o.cancelled=0 AND o.created_at >= ? AND (e.order_id IS NULL OR (e.status='failed' AND e.tries < 3 AND e.updated_at <= datetime('now','-20 minutes')))
      ORDER BY o.created_at`).all(start).filter((r) => forEmpire(r, r.has_row)).slice(0, 20);
    if (!rows.length) return { done: 0 };
    const cache = {};
    let done = 0;
    for (const row of rows) done += (await one(row, cache)) ? 1 : 0;
    return { done, total: rows.length };
  })().finally(() => { running = null; });
  return running;
}

// ───── أوردرات اتسجلت في HOTAN OPERATION قبل اختيار السيستم لكل منتج، وصاحب المشروع عايزها هنا كمان (مرة واحدة) ─────
const ALSO_HERE = ['#3249', '#3250', '#3251', '#3252'];
async function ensureAlso() {
  const left = ALSO_HERE.filter((n) => !getState('se_also_' + n));
  if (!left.length || settings.get('se_enabled') !== '1' || !settings.get('se_username') || !settings.get('se_password')) return null;
  if (running) await running.catch(() => {});
  if (running) return null; // لفة تانية بدأت — المرة الجاية
  running = (async () => {
    const lines = [];
    for (const name of left) {
      const row = db.prepare('SELECT * FROM shopify_orders WHERE name=?').get(name);
      if (!row) continue;
      try {
        const e = db.prepare('SELECT * FROM empire_orders WHERE order_id=?').get(row.order_id);
        if (row.cancelled) lines.push(`${name}: ملغي على Shopify — متسجلش`);
        else if (e && ['done', 'found'].includes(e.status)) lines.push(`${name}: كان متسجل بالفعل${e.invoice_id ? ` — فاتورة ${e.invoice_id}` : ''}`);
        else {
          // ممكن الفاتورة اتعملت والسيرفر قفل قبل ما يسجل: ندوّر على «Shopify #رقم» الأول علشان متتكررش
          const tr = require('./tracking');
          const f = await tr.findInvoice(row);
          if (f && new RegExp(`Shopify\\s*${name}(?!\\d)`).test(f.inv.personal_note || '')) {
            tr.save(row.order_id, f.inv, f.branch);
            db.prepare(`INSERT INTO empire_orders (order_id, name, status, invoice_id, total, updated_at) VALUES (?,?,'done',?,?,datetime('now'))
              ON CONFLICT(order_id) DO UPDATE SET status='done', invoice_id=excluded.invoice_id, error=NULL, updated_at=excluded.updated_at`).run(row.order_id, name, String(f.inv.serial_number || f.inv.id), row.amount);
            lines.push(`${name}: كان متسجل بالفعل — فاتورة ${f.inv.serial_number || f.inv.id}`);
          } else {
            const ok = await one(row, {});
            const now = db.prepare('SELECT invoice_id, error FROM empire_orders WHERE order_id=?').get(row.order_id);
            lines.push(ok ? `${name}: اتسجل دلوقتي ✅${now.invoice_id ? ` — فاتورة ${now.invoice_id}` : ''}` : `${name}: ⚠️ متسجلش — ${now.error}`);
          }
        }
        setState('se_also_' + name, '1');
      } catch (er) { log('warn', `Stores Empire ${name}: ${er.message} — هجرب تاني`); }
    }
    if (lines.length) {
      log('info', 'مراجعة أوردرات HOTAN OPERATION في Stores Empire: ' + lines.join(' · '));
      await require('../clients/telegram').send(`🧾 أوردرات HOTAN OPERATION في Stores Empire:\n${lines.map((l) => '• ' + l).join('\n')}`, { cat: 'empire' }).catch(() => {});
    }
    return lines;
  })().finally(() => { running = null; });
  return running;
}

async function one(row, cache) {
  const tg = require('../clients/telegram');
  const up = db.prepare(`INSERT INTO empire_orders (order_id, name, status, invoice_id, total, error, tries, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(order_id) DO UPDATE SET status=excluded.status, invoice_id=excluded.invoice_id, total=excluded.total, error=excluded.error, tries=excluded.tries, updated_at=excluded.updated_at`);
  const prev = db.prepare('SELECT tries FROM empire_orders WHERE order_id=?').get(row.order_id);
  const tries = (prev?.tries || 0) + 1;
  // «posting» قبل الفاتورة: لو حصل restart في النص مش هنعيدها ونعمل فاتورة مكررة
  up.run(row.order_id, row.name, 'posting', null, row.amount, null, tries);
  try {
    const ctx = await ctxFor(cache, JSON.parse(row.details || '{}'));
    const r = await processOrder(row, { ...ctx, dry: false });
    // رقم الفاتورة: الموقع مش بيرجّعه مع الحفظ → ندوّر عليها (فاتورة العميل اللي فيها «Shopify #رقم») ونربطها بالتتبع
    let serial = r.invoice?.serial_number || null;
    try {
      const tr = require('./tracking');
      const f = await tr.findInvoice(row);
      if (f) { tr.save(row.order_id, f.inv, f.branch); serial = f.inv.serial_number || serial; }
    } catch (e) { log('warn', `رقم فاتورة ${row.name}: ${e.message}`); }
    up.run(row.order_id, row.name, 'done', serial, row.amount, null, tries);
    log('info', `Stores Empire: ${row.name} اتسجل فاتورة ${serial || ''}`);
    const dist = (r.plan.find((l) => l.startsWith('📍')) || '').replace('📍', '').trim();
    require('./branchGroups').notifyOrder(row, { serial, branch: ctx.b, district: dist }).catch((e) => log('warn', 'جروبات الفروع: ' + e.message));
    const fixed = r.plan.find((l) => l.startsWith('⚠️ المحافظة'));
    await tg.send(`🧾 سجلت أوردر ${row.name} في Stores Empire — فاتورة ${serial || '(الرقم هيظهر في التتبع)'} — ${Math.round(row.amount)} ج${fixed ? '\n' + fixed : ''}\n${r.plan.filter((l) => l !== fixed).join('\n')}`, { cat: 'empire' }).catch(() => {});
    return true;
  } catch (e) {
    up.run(row.order_id, row.name, 'failed', null, row.amount, e.message, tries);
    log('warn', `Stores Empire ${row.name}: ${e.message}`);
    if (tries === 1) {
      let b = null; try { b = branchOf(JSON.parse(row.details || '{}')); } catch {}
      require('./branchGroups').notifyOrder(row, { branch: b, error: e.message }).catch(() => {});
    }
    if (tries === 1 || tries >= 3) await tg.send(`⚠️ أوردر ${row.name} متسجلش في Stores Empire${tries >= 3 ? ' (بعد 3 محاولات — سجله يدوي)' : ' (هحاول تاني بعد 20 دقيقة)'}\nالسبب: ${e.message}`, { cat: 'empire' }).catch(() => {});
    return false;
  }
}

// تجربة على أوردر معيّن من غير تسجيل
async function preview(name) {
  const row = db.prepare('SELECT * FROM shopify_orders WHERE name=? OR name=?').get(name, '#' + String(name).replace(/^#/, ''));
  if (!row) throw new Error('الأوردر مش موجود عندنا: ' + name);
  try { const ctx = await ctxFor({}, JSON.parse(row.details || '{}')); return { branch: ctx.b, ...(await processOrder(row, { ...ctx, dry: true })) }; } catch (e) { return { error: e.message }; }
}

// تسجيل أوردر معيّن يدوي (حتى لو قبل ميعاد التشغيل)
async function pushOne(name) {
  const row = db.prepare('SELECT * FROM shopify_orders WHERE name=? OR name=?').get(name, '#' + String(name).replace(/^#/, ''));
  if (!row) throw new Error('الأوردر مش موجود عندنا: ' + name);
  const e = db.prepare('SELECT status FROM empire_orders WHERE order_id=?').get(row.order_id);
  if (e && ['done', 'posting'].includes(e.status)) throw new Error(`الأوردر ده حالته «${e.status}» — مش هسجله تاني`);
  if (onlyHotan(row.order_id)) throw new Error('الأوردر ده متسجل في HOTAN OPERATION');
  return one(row, {});
}

// تسجيل أوردر تاني في فرع معيّن (لو اتسجل في فرع غلط) — مش بيلغي الفاتورة القديمة
async function pushToBranch(name, branch) {
  const row = db.prepare('SELECT * FROM shopify_orders WHERE name=? OR name=?').get(name, '#' + String(name).replace(/^#/, ''));
  if (!row) throw new Error('الأوردر مش موجود عندنا: ' + name);
  const ctx = await context(Number(branch));
  const r = await processOrder(row, { ...ctx, dry: false });
  let serial = null;
  try {
    const tr = require('./tracking');
    const f = await tr.findInvoice(row); // الفرع بتاع المنتج الأول — يعني الفاتورة الجديدة
    if (f) { tr.save(row.order_id, f.inv, f.branch); serial = f.inv.serial_number; }
  } catch (e) { log('warn', `رقم فاتورة ${row.name}: ${e.message}`); }
  db.prepare("UPDATE empire_orders SET status='done', invoice_id=?, updated_at=datetime('now') WHERE order_id=?").run(serial, row.order_id);
  log('info', `Stores Empire: ${row.name} اتسجل تاني في فرع ${branch} — فاتورة ${serial || ''}`);
  const dist = (r.plan.find((l) => l.startsWith('📍')) || '').replace('📍', '').trim();
  await require('./branchGroups').notifyOrder(row, { serial, branch: Number(branch), district: dist });
  return { serial, plan: r.plan };
}

// فحص: الدخول + اللي بيرجع + الحقول المطلوبة لكل حفظ
async function check() {
  se.reset();
  await se.login();
  const ctx = await context();
  const out = { login: 'تمام ✅', branch: ctx.b, districts: ctx.districts.length, products: ctx.products.length, storage: ctx.storage.length, fields: {} };
  for (const [k, p] of Object.entries({ client: '/api/clients/clients/', product: '/api/products/products/', stock: '/api/storage/storage/manage_inventory/', invoice: '/api/invoices/invoices/' })) {
    try { out.fields[k] = await se.describe(p); } catch (e) { out.fields[k] = { error: e.message }; }
  }
  const li = await lastInvoice(ctx).catch((e) => ({ error: e.message }));
  out.sample = { districts: ctx.districts.map((d) => d.name), district: ctx.districts[0], last_invoice: li && { serial_number: li.serial_number, keys: Object.keys(li) } };
  return out;
}

// ───── مراجعة الأوردرات القديمة: اتسجلت في Stores Empire ولا لأ؟ ─────
// «متسجل» = فيه عميل بنفس الرقم وعنده فاتورة اتعملت من يوم قبل الأوردر أو بعده
const dayMs = 86400000;
async function invoicesOf(ctx, p10) {
  const clients = se.list(await se.req('GET', `/api/clients/clients/search/?q=${p10}&branch=${ctx.b}`))
    .filter((c) => [c.whatsapp_number, c.phone, c.phone_2, c.phone_3].some((x) => local10(x) === p10));
  const out = [];
  for (const c of clients) {
    const d = await se.req('GET', `/api/invoices/invoices/search/?branch=${ctx.b}&page=1&client=${c.id}`);
    // نتأكد إن الفلتر اشتغل فعلًا: الفاتورة لازم تكون لنفس العميل
    out.push(...se.list(d).filter((i) => Number(i.client) === Number(c.id)));
  }
  return out;
}

let auditing = null;
async function audit({ dry = true } = {}) {
  if (auditing) throw new Error('المراجعة شغالة بالفعل');
  auditing = (async () => {
    const cache = {};
    const rows = db.prepare(`SELECT o.*, e.order_id IS NOT NULL has_row FROM shopify_orders o LEFT JOIN empire_orders e ON e.order_id=o.order_id
      WHERE o.cancelled=0 AND (e.order_id IS NULL OR e.status='failed') ORDER BY o.created_at`).all().filter((r) => forEmpire(r, r.has_row));
    const res = { total: rows.length, found: [], missing: [], bad: [], registered: [], failed: [] };
    const mark = db.prepare(`INSERT INTO empire_orders (order_id, name, status, invoice_id, total, updated_at) VALUES (?,?,?,?,?,datetime('now'))
      ON CONFLICT(order_id) DO UPDATE SET status=excluded.status, invoice_id=excluded.invoice_id, updated_at=excluded.updated_at`);
    for (const row of rows) {
      const d = JSON.parse(row.details || '{}');
      const p10 = local10(d.phone);
      if (!p10) { res.bad.push(`${row.name}: مفيش رقم`); continue; }
      let ctx;
      try { ctx = await ctxFor(cache, d); } catch (e) { res.bad.push(`${row.name}: ${e.message}`); continue; }
      const t0 = new Date(row.created_at).getTime() - dayMs;
      const inv = (await invoicesOf(ctx, p10)).find((i) => new Date(i.created_at || i.date).getTime() >= t0);
      if (inv) {
        res.found.push(`${row.name} ← ${inv.serial_number}`);
        if (!dry) mark.run(row.order_id, row.name, 'found', String(inv.serial_number || inv.id), row.amount);
        continue;
      }
      const ops = db.prepare('SELECT status FROM ops_orders WHERE id=?').get(row.order_id);
      if (ops?.status === 'cancelled') { res.bad.push(`${row.name}: ملغي في الأوبريشن`); continue; }
      res.missing.push(`${row.name} — ${d.customer || ''} — ${Math.round(row.amount)} ج`);
      if (!dry) { if (await one(row, cache)) res.registered.push(row.name); else res.failed.push(row.name); }
    }
    if (!dry) {
      const tg = require('../clients/telegram');
      await tg.send(`✅ خلصت مراجعة الأوردرات القديمة في Stores Empire
من أصل ${res.total} أوردر:
• ${res.found.length} كانوا متسجلين بالفعل
• ${res.registered.length} سجلتهم دلوقتي
• ${res.failed.length} متسجلوش (السبب في رسايل منفصلة)${res.failed.length ? ': ' + res.failed.join('، ') : ''}
• ${res.bad.length} اتسابوا (${res.bad.slice(0, 10).join('، ')})`, { cat: 'empire' }).catch(() => {});
    }
    return { ...res, counts: { total: res.total, found: res.found.length, missing: res.missing.length, bad: res.bad.length, registered: res.registered.length, failed: res.failed.length } };
  })().finally(() => { auditing = null; });
  return auditing;
}

function recent(limit = 30) {
  return db.prepare('SELECT * FROM empire_orders ORDER BY updated_at DESC LIMIT ?').all(limit);
}

module.exports = { districtFor, ensureAlso, systemOf, onlyHotan, checkGovernorate, PROVINCES, enKey, key, pushToBranch, pushNew, pushOne, preview, check, recent, audit, branchOf, local10 };
