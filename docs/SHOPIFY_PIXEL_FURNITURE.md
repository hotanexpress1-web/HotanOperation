# بيكسل الأثاث (Furniture) على Shopify

Shopify Admin ← Settings ← Customer events ← Add custom pixel ← الاسم `Hotan Furniture Pixel` ← Permission = Not required ← الصق الكود ← Save ← Connect.

بيبعت أحداث المنتجات اللي حسابها «🛋 الأثاث» بس (السيستم بيحط نوعها `أثاث`). بيكسل تطبيق Facebook & Instagram بيفضل شايف كل المتجر.

```js
// بيكسل الأثاث — النوع «أثاث» على Shopify بس
const PIXEL_ID = '2463606684469914';
const TYPE = 'أثاث';

!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', PIXEL_ID);

const isOurs = (product) => !!product && String(product.type || '').trim() === TYPE;
const pid = (product) => String(product.id || '').split('/').pop();

analytics.subscribe('page_viewed', () => fbq('track', 'PageView'));

analytics.subscribe('product_viewed', (event) => {
  const v = event.data.productVariant;
  if (!isOurs(v && v.product)) return;
  fbq('track', 'ViewContent', { content_ids: [pid(v.product)], content_type: 'product', content_name: v.product.title, value: v.price.amount, currency: v.price.currencyCode });
});

analytics.subscribe('product_added_to_cart', (event) => {
  const line = event.data.cartLine;
  const m = line && line.merchandise;
  if (!isOurs(m && m.product)) return;
  fbq('track', 'AddToCart', { content_ids: [pid(m.product)], content_type: 'product', value: line.cost.totalAmount.amount, currency: line.cost.totalAmount.currencyCode, num_items: line.quantity });
});

function checkoutData(checkout) {
  const items = (checkout.lineItems || []).filter((i) => i.variant && isOurs(i.variant.product));
  if (!items.length) return null;
  return {
    content_ids: items.map((i) => pid(i.variant.product)),
    content_type: 'product',
    num_items: items.reduce((n, i) => n + i.quantity, 0),
    value: items.reduce((n, i) => n + Number(i.variant.price.amount) * i.quantity, 0),
    currency: checkout.currencyCode,
  };
}

analytics.subscribe('checkout_started', (event) => {
  const d = checkoutData(event.data.checkout);
  if (d) fbq('track', 'InitiateCheckout', d);
});

analytics.subscribe('checkout_completed', (event) => {
  const c = event.data.checkout;
  const d = checkoutData(c);
  if (d) fbq('track', 'Purchase', d, { eventID: 'order_' + ((c.order && c.order.id) || c.token) });
});
```
