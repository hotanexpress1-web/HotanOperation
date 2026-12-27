// قاعدة البيانات (SQLite) — ملف واحد في data/ads.db
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'media', 'products'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'media', 'creatives'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'ads.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price TEXT,
  old_price TEXT,
  description TEXT,
  offer TEXT,
  sizes TEXT,
  colors TEXT,
  mode TEXT NOT NULL DEFAULT 'off',          -- active | analyze_only | off
  creatives_per_day INTEGER NOT NULL DEFAULT 5,
  budget_per_creative REAL NOT NULL DEFAULT 300, -- جنيه/يوم لكل كريتف
  video_enabled INTEGER NOT NULL DEFAULT 1,  -- واحد من الخمسة يبقى فيديو slideshow
  age_min INTEGER DEFAULT 18,
  age_max INTEGER DEFAULT 45,
  genders TEXT DEFAULT 'all',                -- all | male | female
  meta_campaign_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS creatives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  batch_date TEXT,
  kind TEXT NOT NULL DEFAULT 'image',        -- image | video (slideshow) | clip (فيديو مرفوع) | carousel
  angle TEXT,
  headline TEXT,
  post_text TEXT,
  image_prompt TEXT,
  files TEXT,                                -- JSON array of media file names
  status TEXT NOT NULL DEFAULT 'draft',      -- review | draft | publishing | live | paused | failed | rejected
  error TEXT,
  daily_budget REAL,
  meta_adset_id TEXT,
  meta_ad_id TEXT,
  meta_creative_id TEXT,
  meta_post_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS insights (
  creative_id INTEGER NOT NULL REFERENCES creatives(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  spend REAL DEFAULT 0,
  impressions INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  messages INTEGER DEFAULT 0,
  ctr REAL DEFAULT 0,
  cpm REAL DEFAULT 0,
  frequency REAL DEFAULT 0,
  PRIMARY KEY (creative_id, date)
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                        -- daily | decision
  body TEXT,
  actions TEXT,                              -- JSON (decision only)
  status TEXT DEFAULT 'sent',                -- sent | pending | approved | rejected | executed
  result TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT,
  msg TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

CREATE_EXTRA();

function CREATE_EXTRA() {
  // طلبات Shopify — كل طلب مربوط بالكريتف اللي جابه (من utm_content=C123)
  db.exec(`CREATE TABLE IF NOT EXISTS shopify_orders (
    order_id TEXT PRIMARY KEY,
    name TEXT,
    date TEXT NOT NULL,                      -- تاريخ الطلب بتوقيت القاهرة
    creative_id INTEGER,                     -- null لو الطلب مش جاي من إعلان معروف
    amount REAL DEFAULT 0,
    currency TEXT,
    cancelled INTEGER DEFAULT 0,
    utm_source TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    created_at TEXT
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_creative ON shopify_orders (creative_id, date)');
  // أعمدة جديدة على جداول موجودة (من غير ما نمسح بيانات)
  const add = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  add('products', 'ad_goal', "TEXT NOT NULL DEFAULT 'messages'");   // messages | website
  add('products', 'shop_url', 'TEXT');                               // لينك المنتج على Shopify
  add('products', 'meta_web_campaign_id', 'TEXT');
  add('products', 'meta_web_campaign_kind', 'TEXT');                 // sales | traffic
  add('products', 'meta_acc', "TEXT DEFAULT ''");                    // الحساب الإعلاني: '' تلقائي · '1' ملابس · '2' منتجات · '3' أثاث
  add('products', 'meta_campaign_acc', 'TEXT');                      // حساب حملة الرسايل (فاضي = 1)
  add('products', 'meta_web_campaign_acc', 'TEXT');                  // حساب حملة الموقع (فاضي = 1)
  add('products', 'interest_keywords', 'TEXT');                      // أسماء الاهتمامات (بتتكتب أو Claude بيختارها)
  add('products', 'interests', 'TEXT');                              // JSON: الاهتمامات الحقيقية من فيسبوك {id,name,size}
  add('products', 'shopify_product_id', 'TEXT');                    // gid://shopify/Product/...
  add('products', 'shopify_status', 'TEXT');                        // pending (مستني موافقة) | active | rejected
  add('products', 'advantage_audience', 'TEXT');                   // null = زي الإعدادات العامة، '1' أو '0' للمنتج ده
  add('products', 'targeting_changed_at', 'TEXT');                 // آخر مرة الاستهداف اتغير (عشان منغيرش كتير)
  // قمع فيسبوك الكامل لكل إعلان يوم بيوم
  for (const col of ['link_clicks', 'lpv', 'atc', 'checkout', 'px_purchases', 'video_3s', 'video_thruplay', 'engagements'])
    add('insights', col, 'INTEGER DEFAULT 0');
  add('insights', 'px_value', 'REAL DEFAULT 0');
  // تفاصيل الأوردر من Shopify (JSON: المنتجات، المقاسات، العميل، العنوان، الحالة، الدفع...)
  add('shopify_orders', 'details', 'TEXT');
  add('shopify_orders', 'province', 'TEXT');
  add('shopify_orders', 'notified', 'INTEGER DEFAULT 0');
  add('products', 'ask_weight', 'TEXT');                           // null/'' = تلقائي (لو فيه مقاسات)، '1' = اسأل، '0' = متسألش
  add('products', 'qty_offers', 'TEXT');                           // JSON: [{qty:2,total:480},{qty:4,total:800}]
  add('products', 'shopify_discount_ids', 'TEXT');                 // JSON: IDs الخصومات الأوتوماتيك على Shopify
  add('products', 'geo_regions', 'TEXT');                           // JSON: ['cairo','giza'] — فاضي = مصر كلها
  add('products', 'geo_keys', 'TEXT');
  add('products', 'unit_cost', 'REAL');
  add('products', 'se_branch', 'TEXT');                             // فرع Stores Empire اللي أوردراته بتتسجل فيه (فاضي = الافتراضي)
  add('products', 'order_system', 'TEXT');                          // أوردراته بتتسجل فين: فاضي/empire = Stores Empire · hotan = HOTAN OPERATION (/ops)
  add('products', 'hotan_branch', 'TEXT');                          // فرع HOTAN OPERATION: products | furniture | clothes (لو order_system = hotan)
  add('products', 'draft', 'INTEGER NOT NULL DEFAULT 0');            // 1 = درافت جاي من بنك المنتجات: مبيتنشرش لحد ما بياناته تتكمل من «تعديل»
  add('products', 'order_system_at', 'TEXT');                       // وقت آخر اختيار (الأوردرات اللي قبله مبتتنقلش)
  add('products', 'deleted_at', 'TEXT');                            // السلة: وقت المسح (UTC) — بيتمسح نهائي بعد 30 يوم
  add('products', 'trash_shopify', 'TEXT');                         // 'active' لو صفحة Shopify اتحولت مسودة مع المسح (ترجع منشورة مع الاسترجاع)
  add('products', 'creative_notes', 'TEXT');                       // تعليمات خاصة بالمنتج للكريتف (Claude + Gemini)                            // تكلفة القطعة (للربح المتوقع)                              // JSON: [{id,key,name}] — keys فيسبوك للمحافظات
  add('creatives', 'meta_status', 'TEXT');                         // effective_status من فيسبوك: ACTIVE / PENDING_REVIEW / DISAPPROVED ...
  add('creatives', 'meta_review', 'TEXT');                         // سبب الرفض لو اترفض
  add('creatives', 'meta_status_at', 'TEXT');
  add('creatives', 'published_at', 'TEXT');
  add('creatives', 'based_on', 'INTEGER');
  add('creatives', 'meta_video_id', 'TEXT');                        // فيديو السلايدشو على فيسبوك (نستخدمه تاني لو التجهيز اتأخر)                           // الكريتف الكسبان اللي اتبنى عليه (لو تطوير)                         // وقت ما الإعلان اشتغل
  add('creatives', 'feed_tries', 'INTEGER NOT NULL DEFAULT 0');      // محاولات نشر البوست على صفحة الفيس
  add('creatives', 'feed_error', 'TEXT');
  add('creatives', 'ad_goal', "TEXT NOT NULL DEFAULT 'messages'");
  // موافقة الصور قبل النشر: status='review' لحد ما توافق، وrejected لو رفضتها
  add('creatives', 'review_plan', 'TEXT');                          // JSON: {shopify, ads} — هيتعمل إيه بعد الموافقة
  add('creatives', 'review_ok', 'INTEGER');                         // 1 = وافقت عليها ومستنية باقي الدفعة
  {
    const had = db.prepare('PRAGMA table_info(creatives)').all().some((c) => c.name === 'on_shopify');
    add('creatives', 'on_shopify', 'INTEGER NOT NULL DEFAULT 0');     // الصورة اتضافت لصفحة المنتج على Shopify
    // أول مرة: صور الكريتف القديمة للمنتجات اللي ليها صفحة كانت بتتضاف للصفحة — نعلّمها عشان زرار «🗑 من Shopify» يظهر
    if (!had) db.exec("UPDATE creatives SET on_shopify=1 WHERE kind='image' AND status IN ('live','paused','draft','failed') AND product_id IN (SELECT id FROM products WHERE shopify_product_id IS NOT NULL)");
  }
  add('creatives', 'ad_desc', 'TEXT');                               // وصف الإعلان على فيسبوك (Claude بيكتبه وقت النشر)
  add('creatives', 'scene_key', 'TEXT');
  // ميديا صاحب المشروع: صوره تتعمل بيها إعلانات بدل صور Gemini، وفيديوهاته كل واحد إعلان لوحده
  add('products', 'media_source', "TEXT NOT NULL DEFAULT 'generate'");  // generate (Gemini يعمل صور) | own (صوري بس)
  add('products', 'image_ad_mode', "TEXT NOT NULL DEFAULT 'each'");     // each (كل صورة إعلان) | carousel (كل الصور في إعلان واحد)
  add('products', 'video_mode', 'TEXT');                                // generate (slideshow) | own (فيديوهاتي) | both | none — فاضي = زي video_enabled
  add('product_images', 'ad_used', 'INTEGER NOT NULL DEFAULT 0');       // الصورة اتعمل بيها إعلان (وضع «صوري بس») — متتكررش
  db.exec(`CREATE TABLE IF NOT EXISTS product_videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    file TEXT NOT NULL,                      -- في media/products
    ad_used INTEGER NOT NULL DEFAULT 0,      -- اتعمل بيه إعلان خلاص
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  // صور صفحة Shopify بس: عمرها ما بتدخل في الإعلانات ولا بتتبعت لـ Gemini (مثلاً لو الإعلان فيديو بس)
  db.exec(`CREATE TABLE IF NOT EXISTS shop_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    file TEXT NOT NULL,                      -- في media/products
    on_shopify INTEGER NOT NULL DEFAULT 0,   -- اتضافت لصفحة المنتج (متعلّمة هناك بـ [S12])
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  add('shop_images', 'gen', 'INTEGER NOT NULL DEFAULT 0');              // متولدة بـ Gemini: رقم المشهد (0 = صورة من عندك)
  // كاروسيل: صور الدفعة بتتجمع في كريتف واحد kind='carousel' — والصور نفسها status='grouped' وgrouped_in=رقمه
  add('creatives', 'grouped_in', 'INTEGER');                            // المشهد/الكادر اللي اتاخد من بنك الأفكار (عشان ميتكررش)
  // تقرير السحب والربح كل ساعة — نسخة محفوظة من كل تقرير عشان يتعرض في اللوحة (صفحة «تقرير الساعة»)
  db.exec(`CREATE TABLE IF NOT EXISTS spend_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                      -- hourly | day_end | manual
    date TEXT NOT NULL,                      -- اليوم بتوقيت القاهرة
    data TEXT NOT NULL,                      -- JSON: الحملات والكريتفات والإجماليات والربح المتوقع
    sent INTEGER DEFAULT 0,                  -- اتبعت على تليجرام ولا لأ
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_snap_date ON spend_snapshots (date, id)');
}

function log(level, msg) {
  const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
  console[level === 'error' ? 'error' : 'log'](`[${level}] ${text}`);
  db.prepare('INSERT INTO logs (level, msg) VALUES (?, ?)').run(level, text.slice(0, 4000));
}

module.exports = { db, log, DATA_DIR };
