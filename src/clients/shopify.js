// Shopify Admin API — سحب الطلبات وربطها بالإعلانات
// التوثيق: تطبيق من Dev Dashboard + client credentials grant (التوكن بيعيش ٢٤ ساعة وبنجدده لوحدنا)
const settings = require('../settings');

let cached = { token: null, exp: 0, key: '' };

function cfg() {
  const store = settings.get('shopify_store').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const id = settings.get('shopify_client_id');
  const secret = settings.get('shopify_client_secret');
  if (!store || !id || !secret) throw new Error('بيانات Shopify ناقصة (الستور / Client ID / Client Secret)');
  if (!/\.myshopify\.com$/.test(store)) throw new Error('عنوان الستور لازم يكون بالشكل xxxx.myshopify.com');
  return { store, id, secret, v: settings.get('shopify_api_version') };
}

const base = (store) => process.env.SHOPIFY_BASE_URL || `https://${store}`;

async function token() {
  const { store, id, secret } = cfg();
  const key = `${store}|${id}|${secret}`;
  if (cached.token && cached.key === key && Date.now() < cached.exp) return cached.token;
  const res = await fetch(`${base(store)}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new Error(`Shopify: ${d.error_description || d.error || d.errors || res.status}`);
  // نجدد قبل الانتهاء بساعة
  cached = { token: d.access_token, exp: Date.now() + Math.max(60, (d.expires_in || 86399) - 3600) * 1000, key };
  return cached.token;
}

async function gql(query, variables = {}) {
  const { store, v } = cfg();
  const res = await fetch(`${base(store)}/admin/api/${v}/graphql.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': await token() },
    body: JSON.stringify({ query, variables }),
  });
  const d = await res.json().catch(() => ({}));
  if (res.status === 401) cached = { token: null, exp: 0, key: '' };
  if (!res.ok || d.errors) {
    const msg = Array.isArray(d.errors) ? d.errors.map((e) => e.message).join(' | ') : d.errors || res.status;
    throw new Error(`Shopify: ${msg}`);
  }
  return d.data;
}

async function shopInfo() {
  const d = await gql('{ shop { name currencyCode myshopifyDomain } }');
  return d.shop;
}

const ORDERS = `query($q: String!, $after: String) {
  orders(first: 100, after: $after, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt cancelledAt
      currentTotalPriceSet { shopMoney { amount currencyCode } }
      customerJourneySummary {
        firstVisit { landingPage utmParameters { source medium campaign content } }
        lastVisit { landingPage utmParameters { source medium campaign content } }
      }
    }
  }
}`;

// UTM من الزيارة الأخيرة، ولو مش موجودة من الأولى، ولو مش موجودة من لينك الصفحة
function utmOf(o) {
  const j = o.customerJourneySummary || {};
  for (const visit of [j.lastVisit, j.firstVisit]) {
    if (!visit) continue;
    const u = visit.utmParameters;
    if (u && u.content) return u;
    if (visit.landingPage) {
      try {
        const p = new URL(visit.landingPage, 'https://x').searchParams;
        if (p.get('utm_content')) return { source: p.get('utm_source'), medium: p.get('utm_medium'), campaign: p.get('utm_campaign'), content: p.get('utm_content') };
      } catch { /* لينك مش مفهوم */ }
    }
  }
  const u = j.lastVisit?.utmParameters || j.firstVisit?.utmParameters || {};
  return u;
}

// كل الطلبات من تاريخ معين (ISO)
async function ordersSince(sinceIso) {
  const out = [];
  let after = null;
  for (let page = 0; page < 50; page++) {
    const d = await gql(ORDERS, { q: `created_at:>='${sinceIso}'`, after });
    for (const o of d.orders.nodes) {
      const u = utmOf(o);
      const m = String(u.content || '').match(/^C(\d+)$/i);
      out.push({
        order_id: o.id,
        name: o.name,
        created_at: o.createdAt,
        cancelled: o.cancelledAt ? 1 : 0,
        amount: Number(o.currentTotalPriceSet?.shopMoney?.amount || 0),
        currency: o.currentTotalPriceSet?.shopMoney?.currencyCode || '',
        utm_source: u.source || null,
        utm_campaign: u.campaign || null,
        utm_content: u.content || null,
        creative_id: m ? Number(m[1]) : null,
      });
    }
    if (!d.orders.pageInfo.hasNextPage) break;
    after = d.orders.pageInfo.endCursor;
  }
  return out;
}

module.exports = { gql, shopInfo, ordersSince, cfg };
