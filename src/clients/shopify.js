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

// بيانات العميل (الاسم/التليفون/العنوان) محتاجة موافقة «Protected customer data» في Dev Dashboard.
// لو مش متاحة، بنسحب الأوردرات من غيرها ومنوقفش.
const ORDER_BASE = `id name createdAt cancelledAt tags customAttributes { key value } cancelReason displayFinancialStatus displayFulfillmentStatus paymentGatewayNames discountCodes
      currentTotalPriceSet { shopMoney { amount currencyCode } }
      currentSubtotalPriceSet { shopMoney { amount } }
      totalShippingPriceSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      lineItems(first: 30) { nodes { id title variantTitle quantity sku variant { id } product { id } originalUnitPriceSet { shopMoney { amount } } customAttributes { key value } } }
      customerJourneySummary {
        firstVisit { landingPage source utmParameters { source medium campaign content } }
        lastVisit { landingPage source utmParameters { source medium campaign content } }
      }`;
const ORDER_PII = `note phone email
      customer { displayName numberOfOrders }
      shippingAddress { name phone address1 address2 city province }`;
const ordersQuery = (pii) => `query($q: String!, $after: String) {
  orders(first: 50, after: $after, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { ${ORDER_BASE} ${pii ? ORDER_PII : ''} }
  }
}`;
let piiBlockedUntil = 0;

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

const amt = (m) => Number(m?.shopMoney?.amount || 0);
// الوزن اللي العميل كتبه في صفحة المنتج (line item property اسمها «الوزن»)
const weightOf = (attrs) => {
  const a = (attrs || []).find((x) => /الوزن|weight/i.test(x.key));
  return a ? String(a.value).trim() : null;
};

// كل الطلبات من تاريخ معين (ISO) — بالتفاصيل الكاملة
async function ordersSince(sinceIso, field = 'created_at') {
  const out = [];
  let after = null;
  let pii = Date.now() > piiBlockedUntil;
  for (let page = 0; page < 100; page++) {
    let d;
    try {
      d = await gql(ordersQuery(pii), { q: `${field === 'updated_at' ? 'updated_at' : 'created_at'}:>='${sinceIso}'`, after });
    } catch (e) {
      if (pii && /access|protected|not approved|denied|customer/i.test(e.message)) {
        pii = false; piiBlockedUntil = Date.now() + 6 * 3600000;
        require('../db').log('warn', 'Shopify: بيانات العملاء (الاسم/التليفون/العنوان) مش متاحة — فعّل Protected customer data في Dev Dashboard');
        page--; continue;
      }
      throw e;
    }
    for (const o of d.orders.nodes) {
      const u = utmOf(o);
      const m = String(u.content || '').match(/^C(\d+)$/i);
      const addr = o.shippingAddress || {};
      out.push({
        order_id: o.id,
        name: o.name,
        created_at: o.createdAt,
        cancelled: o.cancelledAt ? 1 : 0,
        amount: amt(o.currentTotalPriceSet),
        currency: o.currentTotalPriceSet?.shopMoney?.currencyCode || '',
        utm_source: u.source || null,
        utm_campaign: u.campaign || null,
        utm_content: u.content || null,
        creative_id: m ? Number(m[1]) : null,
        province: addr.province || null,
        details: {
          financial: o.displayFinancialStatus, fulfillment: o.displayFulfillmentStatus, cancel_reason: o.cancelReason || null,
          payment: (o.paymentGatewayNames || []).join(', '), discount_codes: o.discountCodes || [],
          subtotal: amt(o.currentSubtotalPriceSet), shipping: amt(o.totalShippingPriceSet), discounts: amt(o.totalDiscountsSet),
          items: (o.lineItems?.nodes || []).map((i) => ({ title: i.title, variant: i.variantTitle, qty: i.quantity, sku: i.sku, price: amt(i.originalUnitPriceSet),
            variant_id: i.variant?.id || null, product_id: i.product?.id || null,
            weight: weightOf(i.customAttributes) || weightOf(o.customAttributes) })),
          customer: o.customer?.displayName || addr.name || null,
          customer_orders: o.customer?.numberOfOrders != null ? Number(o.customer.numberOfOrders) : null,
          phone: addr.phone || o.phone || null, email: o.email || null,
          address: [addr.address1, addr.address2].filter(Boolean).join('، ') || null, city: addr.city || null, province: addr.province || null,
          note: o.note || null,
          visit_source: o.customerJourneySummary?.lastVisit?.source || o.customerJourneySummary?.firstVisit?.source || null,
        },
      });
    }
    if (!d.orders.pageInfo.hasNextPage) break;
    after = d.orders.pageInfo.endCursor;
  }
  return out;
}

// ───── المنتجات ─────
function userErrors(where, errs) {
  if (errs && errs.length) throw new Error(`Shopify ${where}: ${errs.map((e) => e.message).join(' | ')}`);
}

const PRODUCT_FIELDS = 'id handle status variants(first: 100) { nodes { id } }';

// بيعمل المنتج كمسودة (DRAFT) — مش بيظهر في المتجر لحد الموافقة
async function createDraftProduct({ title, descriptionHtml, vendor, productType, tags, imageUrls, sizes, colors, price, compareAtPrice }) {
  const productOptions = [];
  if (sizes.length) productOptions.push({ name: 'المقاس', values: sizes.map((name) => ({ name })) });
  if (colors.length) productOptions.push({ name: 'اللون', values: colors.map((name) => ({ name })) });
  const d = await gql(`mutation($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
    productCreate(product: $product, media: $media) { product { ${PRODUCT_FIELDS} } userErrors { field message } }
  }`, {
    product: { title, descriptionHtml, vendor: vendor || undefined, productType: productType || undefined, tags, status: 'DRAFT', ...(productOptions.length ? { productOptions } : {}) },
    media: mediaInput(imageUrls, title),
  });
  userErrors('productCreate', d.productCreate.userErrors);
  const product = d.productCreate.product;

  const money = (n) => (n ? String(n) : undefined);
  const base = { price: money(price), compareAtPrice: money(compareAtPrice), inventoryItem: { tracked: false } };
  const combos = [];
  if (sizes.length || colors.length) {
    for (const sz of sizes.length ? sizes : [null]) {
      for (const co of colors.length ? colors : [null]) {
        const optionValues = [];
        if (sz) optionValues.push({ optionName: 'المقاس', name: sz });
        if (co) optionValues.push({ optionName: 'اللون', name: co });
        combos.push({ ...base, optionValues });
      }
    }
    const v = await gql(`mutation($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkCreate(productId: $id, variants: $variants, strategy: REMOVE_STANDALONE_VARIANT) { userErrors { field message } }
    }`, { id: product.id, variants: combos.slice(0, 100) });
    userErrors('variants', v.productVariantsBulkCreate.userErrors);
  } else {
    const v = await gql(`mutation($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { field message } }
    }`, { id: product.id, variants: [{ id: product.variants.nodes[0].id, ...base }] });
    userErrors('price', v.productVariantsBulkUpdate.userErrors);
  }
  return { id: product.id, handle: product.handle, variants: combos.length || 1 };
}

async function onlineStorePublicationId() {
  let nodes = [];
  try {
    nodes = (await gql('{ publications(first: 30) { nodes { id catalog { title } } } }')).publications.nodes.map((n) => ({ id: n.id, title: n.catalog?.title || '' }));
  } catch {
    nodes = (await gql('{ publications(first: 30) { nodes { id name } } }')).publications.nodes.map((n) => ({ id: n.id, title: n.name || '' }));
  }
  const hit = nodes.find((n) => /online store/i.test(n.title));
  if (!hit) throw new Error('Shopify: قناة Online Store مش موجودة في المتجر');
  return hit.id;
}

// بينشر المنتج في المتجر (بعد الموافقة) ويرجّع لينكه
async function publishProduct(productId) {
  const u = await gql(`mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { handle } userErrors { field message } } }`,
    { product: { id: productId, status: 'ACTIVE' } });
  userErrors('productUpdate', u.productUpdate.userErrors);
  const pub = await gql(`mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`,
    { id: productId, input: [{ publicationId: await onlineStorePublicationId() }] });
  userErrors('publish', pub.publishablePublish.userErrors);
  const shop = await gql('{ shop { primaryDomain { url } } }');
  return `${shop.shop.primaryDomain.url.replace(/\/$/, '')}/products/${u.productUpdate.product.handle}`;
}

// بيرجّع المنتج مسودة (مش ظاهر في المتجر) — بيتستخدم لما المنتج يتحط في السلة
async function draftProduct(productId) {
  const u = await gql(`mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id } userErrors { field message } } }`,
    { product: { id: productId, status: 'DRAFT' } });
  userErrors('productUpdate', u.productUpdate.userErrors);
}

// كل منتجات المتجر + ظاهرة في الموقع (Online Store) ولا لأ — لصفحة «منتجات الموقع»
async function storeProducts() {
  const pub = await onlineStorePublicationId();
  const out = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const d = await gql(`query($after: String, $pub: ID!) { products(first: 100, after: $after, sortKey: UPDATED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      nodes { id title handle status totalInventory onlineStoreUrl updatedAt publishedOnPublication(publicationId: $pub)
        featuredMedia { preview { image { url(transform: { maxWidth: 160 }) } } }
        priceRangeV2 { minVariantPrice { amount } } } } }`, { after, pub });
    for (const n of d.products.nodes) out.push({
      id: n.id, title: n.title, handle: n.handle, status: n.status, inventory: n.totalInventory, updated_at: n.updatedAt,
      image: n.featuredMedia?.preview?.image?.url || null, price: Number(n.priceRangeV2?.minVariantPrice?.amount || 0),
      visible: n.status === 'ACTIVE' && !!n.publishedOnPublication, url: n.onlineStoreUrl || null,
    });
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return out;
}

// إظهار/إخفاء المنتج من الموقع: الإخفاء = يتشال من قناة Online Store بس (المنتج وبياناته وأوردراته زي ما هم)
async function setVisible(productId, visible) {
  const publicationId = await onlineStorePublicationId();
  if (visible) {
    const u = await gql(`mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { field message } } }`, { product: { id: productId, status: 'ACTIVE' } });
    userErrors('productUpdate', u.productUpdate.userErrors);
    const r = await gql(`mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`, { id: productId, input: [{ publicationId }] });
    userErrors('publish', r.publishablePublish.userErrors);
  } else {
    const r = await gql(`mutation($id: ID!, $input: [PublicationInput!]!) { publishableUnpublish(id: $id, input: $input) { userErrors { field message } } }`, { id: productId, input: [{ publicationId }] });
    userErrors('unpublish', r.publishableUnpublish.userErrors);
  }
}

// منتج موجود بالفعل في المتجر من اللينك بتاعه (…/products/<handle>)
async function productByUrl(url) {
  const m = String(url || '').match(/\/products\/([^/?#]+)/);
  if (!m) return null;
  const handle = decodeURIComponent(m[1]);
  const d = await gql('query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id title status handle priceRangeV2 { minVariantPrice { amount } maxVariantPrice { amount } } } }', { h: handle });
  return d.productByIdentifier || null;
}

async function deleteProduct(productId) {
  const d = await gql('mutation($input: ProductDeleteInput!) { productDelete(input: $input) { userErrors { field message } } }', { input: { id: productId } });
  userErrors('productDelete', d.productDelete.userErrors);
}

// نوع المنتج — البيكسلات الإضافية بتفلتر بيه
async function setProductType(productId, productType) {
  const u = await gql('mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id } userErrors { field message } } }', { product: { id: productId, productType } });
  userErrors('productType', u.productUpdate.userErrors);
}

// تاجات المنتج (ask-weight / no-weight بتتحكم في خانة الوزن في الثيم)
async function setTags(productId, add = [], remove = []) {
  if (remove.length) {
    const r = await gql('mutation($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { userErrors { field message } } }', { id: productId, tags: remove });
    userErrors('tagsRemove', r.tagsRemove.userErrors);
  }
  if (add.length) {
    const a = await gql('mutation($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { field message } } }', { id: productId, tags: add });
    userErrors('tagsAdd', a.tagsAdd.userErrors);
  }
}

// تحديث المقاسات والألوان والسعر لمنتج موجود (بيستبدل الأنواع كلها)
async function setVariants(productId, { sizes, colors, price, compareAtPrice }) {
  const productOptions = [];
  if (sizes.length) productOptions.push({ name: 'المقاس', values: sizes.map((name) => ({ name })) });
  if (colors.length) productOptions.push({ name: 'اللون', values: colors.map((name) => ({ name })) });
  const base = { price: price ? String(price) : undefined, compareAtPrice: compareAtPrice ? String(compareAtPrice) : null, inventoryItem: { tracked: false } };
  const variants = [];
  if (productOptions.length) {
    for (const sz of sizes.length ? sizes : [null]) for (const co of colors.length ? colors : [null]) {
      const optionValues = [];
      if (sz) optionValues.push({ optionName: 'المقاس', name: sz });
      if (co) optionValues.push({ optionName: 'اللون', name: co });
      variants.push({ ...base, optionValues });
    }
  } else {
    productOptions.push({ name: 'Title', values: [{ name: 'Default Title' }] });
    variants.push({ ...base, optionValues: [{ optionName: 'Title', name: 'Default Title' }] });
  }
  const d = await gql(`mutation($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
    productSet(synchronous: true, input: $input, identifier: $identifier) { product { id } userErrors { field message } }
  }`, { input: { productOptions, variants: variants.slice(0, 100) }, identifier: { id: productId } });
  userErrors('productSet', d.productSet.userErrors);
  return variants.length;
}

// خصومات أوتوماتيك للكمية: لكل عرض خصم «مبلغ من كل قطعة» بحد أدنى للكمية على المنتج ده.
// الخصومات مش بتتجمع مع بعض، فShopify بيطبّق الأكبر — يعني الشريحة الأعلى اللي العميل وصلها.
async function setQtyDiscounts(productId, title, unitPrice, offers, oldIds = []) {
  for (const id of oldIds) {
    await gql('mutation($id: ID!) { discountAutomaticDelete(id: $id) { userErrors { field message } } }', { id }).catch(() => {});
  }
  const ids = [];
  for (const o of offers.filter((x) => x.qty >= 2)) {
    const off = Math.round((unitPrice - o.total / o.qty) * 100) / 100;
    if (off <= 0) continue;
    const d = await gql(`mutation($d: DiscountAutomaticBasicInput!) {
      discountAutomaticBasicCreate(automaticBasicDiscount: $d) { automaticDiscountNode { id } userErrors { field message } }
    }`, { d: {
      title: `${title} — ${o.qty === 2 ? 'قطعتين' : o.qty + ' قطع'} بـ ${o.total} ج`,
      startsAt: new Date().toISOString(),
      combinesWith: { productDiscounts: false, orderDiscounts: false, shippingDiscounts: true },
      minimumRequirement: { quantity: { greaterThanOrEqualToQuantity: String(o.qty) } },
      customerGets: { value: { discountAmount: { amount: off.toFixed(2), appliesOnEachItem: true } }, items: { products: { productsToAdd: [productId] } } },
    } });
    userErrors('discount', d.discountAutomaticBasicCreate.userErrors);
    ids.push(d.discountAutomaticBasicCreate.automaticDiscountNode.id);
  }
  return ids;
}

// الوصف: بلوك العروض بين علامات عشان يتحدّث من غير ما يمسح الباقي
const OFFERS_RE = /<!--offers-->[\s\S]*?<!--\/offers-->/;
async function setOffersBlock(productId, html) {
  const cur = (await gql('query($id: ID!) { product(id: $id) { descriptionHtml } }', { id: productId })).product?.descriptionHtml || '';
  const block = html ? `<!--offers-->${html}<!--/offers-->` : '';
  const next = OFFERS_RE.test(cur) ? cur.replace(OFFERS_RE, block) : block + cur;
  if (next === cur) return;
  const d = await gql('mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id } userErrors { field message } } }', { product: { id: productId, descriptionHtml: next } });
  userErrors('description', d.productUpdate.userErrors);
}

// imageUrls: لينكات، أو {url, alt} — الـ alt فيه علامة الكريتف [C123] عشان نقدر نمسح صورته بعدين
const mediaInput = (imageUrls, alt) => imageUrls.map((u) => (typeof u === 'string'
  ? { originalSource: u, mediaContentType: 'IMAGE', alt }
  : { originalSource: u.url, mediaContentType: 'IMAGE', alt: u.alt || alt }));

async function addMedia(productId, imageUrls, alt) {
  const d = await gql(`mutation($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
    productUpdate(product: $product, media: $media) { product { id } userErrors { field message } }
  }`, { product: { id: productId }, media: mediaInput(imageUrls, alt) });
  userErrors('addMedia', d.productUpdate.userErrors);
}

async function productMedia(productId) {
  const d = await gql(`query($id: ID!) { product(id: $id) { media(first: 250) { nodes { id alt ... on MediaImage { image { url } } } } } }`, { id: productId });
  return (d.product?.media?.nodes || []).map((m) => ({ id: m.id, alt: m.alt || '', url: m.image?.url || '' }));
}

// بيشيل صور من صفحة المنتج — بيجرب أكتر من طريقة عشان Shopify بيغيّر الـ API من إصدار للتاني
async function removeMedia(productId, mediaIds) {
  if (!mediaIds.length) return 0;
  const tries = [
    async () => {
      const d = await gql(`mutation($p: ID!, $m: [ID!]!) { productDeleteMedia(productId: $p, mediaIds: $m) { deletedMediaIds mediaUserErrors { field message } } }`, { p: productId, m: mediaIds });
      userErrors('productDeleteMedia', d.productDeleteMedia.mediaUserErrors);
    },
    async () => {
      const d = await gql(`mutation($f: [FileUpdateInput!]!) { fileUpdate(files: $f) { userErrors { field message } } }`, { f: mediaIds.map((id) => ({ id, referencesToRemove: [productId] })) });
      userErrors('fileUpdate', d.fileUpdate.userErrors);
    },
    async () => {
      const d = await gql(`mutation($ids: [ID!]!) { fileDelete(fileIds: $ids) { userErrors { field message } } }`, { ids: mediaIds });
      userErrors('fileDelete', d.fileDelete.userErrors);
    },
  ];
  let last;
  for (const t of tries) { try { await t(); return mediaIds.length; } catch (e) { last = e; } }
  throw last;
}

// ───── Webhooks: الأوردرات توصل لحظة ما تتعمل/تتعدل/تتلغي ─────
const WEBHOOK_TOPICS = ['ORDERS_CREATE', 'ORDERS_UPDATED', 'ORDERS_CANCELLED'];
async function ensureWebhooks(uri) {
  const d = await gql('{ webhookSubscriptions(first: 100) { nodes { id topic uri } } }');
  const have = d.webhookSubscriptions.nodes;
  const made = [];
  for (const topic of WEBHOOK_TOPICS) {
    if (have.some((w) => w.topic === topic && w.uri === uri)) continue;
    const r = await gql(`mutation($topic: WebhookSubscriptionTopic!, $sub: WebhookSubscriptionInput!) {
      webhookSubscriptionCreate(topic: $topic, webhookSubscription: $sub) { webhookSubscription { id } userErrors { field message } } }`,
    { topic, sub: { uri, format: 'JSON' } });
    userErrors('webhook ' + topic, r.webhookSubscriptionCreate.userErrors);
    made.push(topic);
  }
  return made;
}
// التأكد إن الـ webhook جاي من Shopify فعلًا (توقيع بالـ Client Secret)
function verifyWebhook(rawBody, hmacHeader) {
  const secret = settings.get('shopify_client_secret');
  if (!secret || !hmacHeader || !rawBody) return false;
  const crypto = require('crypto');
  const a = Buffer.from(crypto.createHmac('sha256', secret).update(rawBody).digest('base64'));
  const b = Buffer.from(String(hmacHeader));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// للفحص: البيانات الخام لأوردر واحد (خانات العميل الإضافية)
async function rawOrder(name) {
  const d = await gql(`query($q: String!) { orders(first: 1, query: $q) { nodes { name note tags customAttributes { key value }
    shippingAddress { address2 company } lineItems(first: 10) { nodes { title customAttributes { key value } } } } } }`, { q: `name:${String(name).replace(/^#?/, '#')}` });
  return d.orders.nodes[0] || null;
}

module.exports = { storeProducts, setVisible, rawOrder, ensureWebhooks, verifyWebhook, productByUrl, gql, shopInfo, ordersSince, cfg, createDraftProduct, publishProduct, draftProduct, deleteProduct, setTags, setProductType, setVariants, addMedia, productMedia, removeMedia, setQtyDiscounts, setOffersBlock };
