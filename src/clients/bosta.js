// بوسطة (Bosta) — شركة الشحن: إنشاء شحنة + حالتها + webhook
// التوثيق: https://docs.bosta.co — المفتاح بيتبعت في Authorization من غير Bearer
const crypto = require('crypto');
const settings = require('../settings');

const base = () => (process.env.BOSTA_BASE_URL || settings.get('bosta_base_url') || 'https://app.bosta.co').replace(/\/$/, '');
const ready = () => !!settings.get('bosta_api_key');

// سر الـ webhook: بيتبعت مع كل شحنة في webhookCustomHeaders، وبنقارنه لما بوسطة تكلمنا
const webhookSecret = () => crypto.createHmac('sha256', process.env.SESSION_SECRET || 'hotan').update('bosta-webhook').digest('hex').slice(0, 40);
const webhookUrl = () => (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, '')}/bosta/webhook` : null);

async function call(method, path, body) {
  const key = settings.get('bosta_api_key');
  if (!key) throw new Error('مفتاح بوسطة مش متسجل — حطه من إعدادات الأوبريشن');
  const res = await fetch(base() + path, {
    method,
    headers: { Authorization: key, 'content-type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) throw new Error(`بوسطة: ${d.message || d.error || res.status}`);
  return d.data !== undefined ? d.data : d;
}

// ───── المحافظات: بنطابق محافظة Shopify بكود مدينة بوسطة (EG-01 …) ─────
let cities = { at: 0, list: [] };
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/governorate|محافظه|محافظة/g, '')
  .replace(/^(al|el)[\s-]+/, '').replace(/^ال/, '')
  .replace(/[\s\-_'’.]/g, '');
// أسماء Shopify اللي بتختلف عن بوسطة
const ALIAS = { 'sharqia': 'sharkia', 'sharkia': 'sharqia', 'qalyubia': 'kalyubia', 'kalyubia': 'qalyubia', 'gharbia': 'gharbiya', 'dakahlia': 'dakahlia', 'beheira': 'behira', 'behira': 'beheira', 'monufia': 'menofia', 'menofia': 'monufia', 'kafrelsheikh': 'kafrelshikh', 'sohag': 'suhag', 'suhag': 'sohag', 'luxor': 'luxor', 'aswan': 'aswan', 'redsea': 'redsea', 'newvalley': 'newvalley', 'portsaid': 'portsaid', 'damietta': 'damietta', 'ismailia': 'ismailia', 'suez': 'suez', 'fayoum': 'faiyum', 'faiyum': 'fayoum', 'beniseuf': 'benisuef', 'benisuef': 'beniseuf', 'minya': 'menya', 'menya': 'minya', 'assiut': 'asyut', 'asyut': 'assiut', 'qena': 'qena', 'matrouh': 'matruh', 'matruh': 'matrouh', 'northsinai': 'northsinai', 'southsinai': 'southsinai', 'c': 'cairo', 'gz': 'giza', 'alx': 'alexandria' };

async function cityList() {
  if (Date.now() - cities.at < 24 * 3600000 && cities.list.length) return cities.list;
  const d = await call('GET', '/api/v2/cities');
  const arr = Array.isArray(d) ? d : Array.isArray(d?.list) ? d.list : Array.isArray(d?.cities) ? d.cities : [];
  cities = { at: Date.now(), list: arr.map((c) => ({ id: c._id, code: c.code, name: c.name, ar: c.nameAr })) };
  return cities.list;
}
async function cityFor(province, city) {
  const list = await cityList();
  for (const raw of [province, city]) {
    const k = norm(raw);
    if (!k) continue;
    const keys = [k, ALIAS[k]].filter(Boolean);
    const hit = list.find((c) => keys.includes(norm(c.name)) || keys.includes(norm(c.ar)) || keys.includes(norm(c.code)));
    if (hit) return hit;
  }
  return null;
}

// ───── إنشاء شحنة (توصيل عادي + تحصيل عند الاستلام) ─────
async function createDelivery(o) {
  const c = await cityFor(o.province, o.city);
  if (!c) throw new Error(`مش لاقي محافظة «${o.province || o.city || '؟'}» في بوسطة — اعمل الشحنة من داشبورد بوسطة وحط رقم التتبع هنا`);
  if (!o.phone) throw new Error('الأوردر مفيهوش رقم تليفون');
  if (!o.address) throw new Error('الأوردر مفيهوش عنوان');
  const [first, ...rest] = String(o.customer || 'عميل').trim().split(/\s+/);
  const items = (o.items || []).reduce((n, i) => n + (Number(i.qty) || 0), 0) || 1;
  const body = {
    type: 10,
    cod: Math.round(Number(o.cod) || 0),
    businessReference: o.name,
    notes: [o.ship_note, o.delivery_date ? `ميعاد التسليم: ${o.delivery_date}` : ''].filter(Boolean).join(' — ').slice(0, 300) || undefined,
    receiver: { firstName: first || 'عميل', lastName: rest.join(' ') || '-', phone: o.phone, ...(o.phone2 ? { secondPhone: o.phone2 } : {}) },
    dropOffAddress: { city: c.code || c.name, firstLine: o.address.slice(0, 250), ...(o.city && o.city !== o.province ? { secondLine: o.city } : {}) },
    specs: { packageDetails: { itemsCount: items, description: `${settings.get('bosta_package_desc') || 'ملابس'} — ${(o.items || []).map((i) => `${i.qty}× ${i.title}${i.variant ? ' ' + i.variant : ''}`).join('، ')}`.slice(0, 200) } },
    ...(webhookUrl() ? { webhookUrl: webhookUrl(), webhookCustomHeaders: { Authorization: webhookSecret() } } : {}),
  };
  const d = await call('POST', '/api/v2/deliveries?apiVersion=1', body);
  if (!d?.trackingNumber) throw new Error('بوسطة مرجعتش رقم تتبع');
  return { id: d._id || null, tracking: String(d.trackingNumber), state: stateOf(d.state) };
}

// state ممكن ييجي رقم أو {code, value}
function stateOf(s) {
  if (s == null) return null;
  if (typeof s === 'number') return { code: s, text: STATES[s] || String(s) };
  if (typeof s === 'object') return { code: Number(s.code ?? s.value), text: s.value && isNaN(s.value) ? s.value : STATES[Number(s.code)] || '' };
  return null;
}

// حالة شحنة برقم التتبع
async function getDelivery(tracking) {
  let d = null;
  try { d = await call('GET', `/api/v2/deliveries/business/${encodeURIComponent(tracking)}`); } catch { /* نجرب البحث */ }
  if (!d || !d.state) {
    const r = await call('POST', '/api/v2/deliveries/search', { trackingNumbers: String(tracking) });
    const list = Array.isArray(r) ? r : r?.deliveries || r?.list || (r?.trackingNumber ? [r] : []);
    d = list.find((x) => String(x.trackingNumber) === String(tracking)) || list[0];
  }
  if (!d) throw new Error('الشحنة مش موجودة على بوسطة');
  return { tracking: String(d.trackingNumber || tracking), state: stateOf(d.state), type: d.type?.value || d.type || null, reason: d.exceptionReason || d.state?.exception?.[0]?.reason || null, cod: d.cod ?? null };
}

// أكواد الحالات من توثيق بوسطة
const STATES = {
  10: 'مستني البيك أب', 11: 'مستني خط سير', 20: 'المندوب اتحدد', 21: 'اتسلمت من عندنا', 22: 'رايح للعميل', 23: 'اتاخدت من العميل',
  24: 'في مخزن بوسطة', 25: 'اتجهزت', 30: 'بتتنقل بين الفروع', 40: 'بيستلم', 41: 'خرجت للتوصيل', 45: 'اتسلمت للعميل ✅',
  46: 'رجعت لينا', 47: 'مشكلة في التوصيل', 48: 'اتقفلت', 49: 'اتلغت', 60: 'رجعت للمخزن', 100: 'ضاعت', 101: 'اتضررت',
  102: 'تحقيق', 103: 'مستنية قرارك', 104: 'اتأرشفت', 105: 'معلقة',
};

// حالة بوسطة → حالة الأوردر عندنا (null = منغيرش الحالة، بس نسجل)
function mapState(code, type) {
  const rto = /RTO|RETURN/i.test(String(type || ''));
  if (code === 45) return 'delivered';
  if (code === 46 || code === 60) return 'returned';
  if (rto && [20, 21, 24, 30, 41].includes(code)) return 'returned';
  if (code === 41) return 'out_for_delivery';
  if ([47, 48, 49, 100, 101, 103].includes(code)) return 'delivery_failed';
  if ([10, 11, 20, 21, 24, 30, 105, 102].includes(code)) return 'shipped';
  return null;
}

const trackUrl = (t) => `https://bosta.co/tracking-shipments?shipment-number=${encodeURIComponent(t)}`;

module.exports = { ready, createDelivery, getDelivery, mapState, STATES, webhookSecret, webhookUrl, trackUrl, cityFor };
