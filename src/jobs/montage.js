// مونتاج كلود: المنتج اللي يتعلّم عليه «هنجربه» بيدخل الدور، وسيرفر المونتاج (worker/) بيسحبه ويمنتجه ويرجّع الفيديوهات هنا.
// سيرفر المونتاج هو اللي بيكلم اللوحة (/worker) بمفتاح — اللوحة مبتدخلش عليه ومش بتخزن حاجة من حساب كلود.
// الفيديو الراجع review=1: مستني موافقتك، ومبيتنقلش ولا بيتنشر قبلها.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { db, log, DATA_DIR } = require('../db');
const telegram = require('../clients/telegram');

const BANK = path.join(DATA_DIR, 'media', 'bank');
const MUSIC = path.join(DATA_DIR, 'montage-music');
fs.mkdirSync(BANK, { recursive: true }); fs.mkdirSync(MUSIC, { recursive: true });
const BY = 'كلود 🎬';
const RESERVE = 2 * 1024 ** 3;

db.exec(`CREATE TABLE IF NOT EXISTS montage_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_id INTEGER NOT NULL REFERENCES bank_products(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | working | done | failed | cancelled
  note TEXT,                               -- تعديل مطلوب من صاحب المشروع
  step TEXT, error TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  started_at TEXT, seen_at TEXT, finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_montage_bank ON montage_jobs (bank_id, id);
CREATE TABLE IF NOT EXISTS montage_kv (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS montage_music (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, file TEXT NOT NULL);`);
{
  const have = db.prepare('PRAGMA table_info(bank_media)').all().map((c) => c.name);
  if (!have.includes('review')) db.exec('ALTER TABLE bank_media ADD COLUMN review INTEGER NOT NULL DEFAULT 0');
  if (!have.includes('job_id')) db.exec('ALTER TABLE bank_media ADD COLUMN job_id INTEGER');
  // opts: اختيارات المنتج ده بس (JSON) — اللي مش موجود فيها بياخد الافتراضي
  if (!db.prepare('PRAGMA table_info(montage_jobs)').all().some((c) => c.name === 'opts')) db.exec('ALTER TABLE montage_jobs ADD COLUMN opts TEXT');
  if (!db.prepare('PRAGMA table_info(montage_jobs)').all().some((c) => c.name === 'voice_chars')) db.exec('ALTER TABLE montage_jobs ADD COLUMN voice_chars INTEGER NOT NULL DEFAULT 0');
}

// store_gb: أقصى مساحة لفيديوهات المونتاج على سيرفر اللوحة · review_days: مسح اللي متوافقش عليه بعد كام يوم (0 = أبدًا)
// keep_hours / min_free_gb: على سيرفر المونتاج (بيوصلوله لوحدهم مع كل سؤال على شغل)
const DEF = { auto: '1', count: '3', sec_min: '15', sec_max: '25', daily: '5', brief: '', store_gb: '10', review_days: '0', keep_hours: '24', min_free_gb: '15', server_name: '', server_ip: '',
  voice_mode: 'off', voice_f: '', voice_m: '', el_model: 'eleven_v3',
  // ask: «هنجربه» بتفتح نافذة الاختيار · pics: none (فيديوهات بس) | use (صور المنتج إجباري) | gen (صور جديدة من Gemini) · gen_n: كام صورة تتولد
  ask: '1', pics: 'use', gen_n: '2' }; // مفتاح ElevenLabs (el_key) محفوظ هنا بس: مبيروحش لسيرفر المونتاج ولا بيرجع للمتصفح
const kv = (k) => db.prepare('SELECT value FROM montage_kv WHERE key=?').get(k)?.value ?? DEF[k] ?? '';
const setKv = (k, v) => db.prepare('INSERT INTO montage_kv (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const str = (s, n) => String(s ?? '').slice(0, n);
const rm = (dir, f) => { if (f) fs.rmSync(path.join(dir, path.basename(f)), { force: true }); };
const free = () => { try { const s = fs.statfsSync(DATA_DIR); return s.bavail * s.bsize; } catch { return Infinity; } };
const usedBytes = () => db.prepare("SELECT file FROM bank_media WHERE job_id IS NOT NULL AND file IS NOT NULL").all().reduce((n, m) => { try { return n + fs.statSync(path.join(BANK, m.file)).size; } catch { return n; } }, 0);
const full = () => usedBytes() >= Number(kv('store_gb')) * 1024 ** 3;
// اللي متوافقش عليه بقاله كام يوم (لو الإعداد مفتوح). اللي اتوافق عليه مبيتمسحش أبدًا
function cleanup() {
  const d = Number(kv('review_days')); if (!d) return;
  for (const m of db.prepare("SELECT m.* FROM bank_media m JOIN montage_jobs j ON j.id=m.job_id WHERE m.review=1 AND j.status='done' AND j.finished_at < datetime('now', ?)").all(`-${d} days`)) { db.prepare('DELETE FROM bank_media WHERE id=?').run(m.id); rm(BANK, m.file); rm(BANK, m.thumb); }
}
const say = (t) => telegram.send(t, { cat: 'review' }).catch((e) => log('warn', 'مونتاج — تليجرام: ' + e.message));

// 4 مقطوعات هادية أصلية (متألفة بالكود للمشروع — من غير حقوق لحد). بتتضاف مرة واحدة، واللي يتمسح مبيرجعش
if (!kv('music_seeded')) {
  try {
    for (const [f, name] of [['calm-morning', 'هادية — صباح رايق'], ['soft-home', 'هادية جدًا — بيانو للبيت'], ['light-steps', 'هادية وخفيفة — خطوات'], ['warm-evening', 'دافية — مساء هادي']]) {
      const to = crypto.randomBytes(6).toString('hex') + '.mp3';
      fs.copyFileSync(path.join(__dirname, '..', 'music', f + '.mp3'), path.join(MUSIC, to));
      db.prepare('INSERT INTO montage_music (name, file) VALUES (?,?)').run(name, to);
    }
    setKv('music_seeded', '1');
  } catch (e) { log('warn', 'موسيقى المونتاج: ' + e.message); }
}

// ───── التعليق الصوتي (ElevenLabs) ─────
const EL = process.env.ELEVENLABS_BASE_URL || 'https://api.elevenlabs.io';
const MODELS = ['eleven_v4', 'eleven_v4_turbo', 'eleven_v3', 'eleven_multilingual_v2', 'eleven_flash_v2_5'];
const VOICE_MODES = ['off', 'female', 'male', 'mix', 'auto'];
const JOB_CHARS = 6000; // أقصى حروف صوت للمنتج الواحد — علشان غلطة متاكلش الرصيد
// الأوضاع اللي ليها أصوات متسجلة فعلًا
function voiceMode(m = kv('voice_mode')) {
  const f = !!kv('voice_f'), l = !!kv('voice_m');
  if (m === 'off' || !kv('el_key')) return 'off';
  if (m === 'female') return f ? m : 'off';
  if (m === 'male') return l ? m : 'off';
  return f && l ? m : f ? 'female' : l ? 'male' : 'off';
}
async function speak(who, text) {
  const id = kv(who === 'male' ? 'voice_m' : 'voice_f'), model = kv('el_model'), key = kv('el_key');
  if (!key) throw new Error('مفتاح ElevenLabs مش متسجل');
  if (!id) throw new Error(who === 'male' ? 'كود صوت الولد مش متسجل' : 'كود صوت البنت مش متسجل');
  const r = await fetch(`${EL}/v1/text-to-speech/${encodeURIComponent(id)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ text, model_id: model, ...(model === 'eleven_multilingual_v2' ? {} : { language_code: 'ar' }) }),
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok && d.audio_base64) return { audio: d.audio_base64, alignment: d.alignment || null };
  const det = d.detail, code = String(det?.status || det?.code || ''), msg = str(det?.message || (typeof det === 'string' ? det : ''), 200);
  const stop = (t) => Object.assign(new Error(t), { stop: true }); // مشكلة مش هتتحل بالتكرار: نوقف الدور
  if (/quota|credit/i.test(code + msg)) throw stop('رصيد ElevenLabs خلص (أو حد المفتاح)');
  if (r.status === 401 || r.status === 403) throw stop(`ElevenLabs رفض المفتاح أو الصلاحية${msg ? ': ' + msg : ''}`);
  if (r.status === 404 || /voice/i.test(code)) throw stop(`كود الصوت مش موجود في حسابك على ElevenLabs${msg ? ': ' + msg : ''}`);
  throw Object.assign(new Error(`ElevenLabs (${r.status}): ${msg || 'مردش بصوت'}`), { http: r.status === 429 || r.status >= 500 ? 502 : 400 });
}
async function jobVoice(jobId, b) {
  const j = working(jobId), who = b?.who === 'male' ? 'male' : 'female', text = str(b?.text, 1500).trim();
  if (!text) throw new Error('مفيش كلام');
  if (j.voice_chars + text.length > JOB_CHARS) throw new Error('المنتج ده عدّى حد حروف الصوت');
  try {
    const out = await speak(who, text);
    db.prepare('UPDATE montage_jobs SET voice_chars=voice_chars+? WHERE id=?').run(text.length, j.id);
    return out;
  } catch (e) {
    if (!e.stop) throw e;
    if (kv('voice_problem') !== e.message) say(`🎙 المونتاج واقف: ${e.message}\nصلّحها من «🤖 مونتاج كلود» ودوس «جرّب الصوت»`);
    setKv('voice_problem', e.message);
    return { stop: e.message };
  }
}
async function testVoice(who) {
  const r = await speak(who === 'male' ? 'male' : 'female', 'لسه بتتعب في المطبخ كل يوم؟ المنتج ده هيريّحك، وبسعر مية وخمسين جنيه بس. اطلبه دلوقتي!');
  setKv('voice_problem', '');
  return { audio: r.audio };
}

// ───── الدور ─────
const lastJob = (bankId) => db.prepare('SELECT * FROM montage_jobs WHERE bank_id=? ORDER BY id DESC LIMIT 1').get(bankId);
const PICS = ['none', 'use', 'gen'];
const jobOpts = (j) => { try { return JSON.parse(j.opts) || {}; } catch { return {}; } };
const srcMedia = (bankId) => db.prepare('SELECT id, kind, file, added_by FROM bank_media WHERE bank_id=? AND gone=0 AND file IS NOT NULL AND job_id IS NULL ORDER BY added_by IS NULL, ord').all(bankId);
// اختيارات النافذة ← بتتراجع هنا قبل ما تتسجل
function checkOpts(bankId, o) {
  if (!o || typeof o !== 'object') return null;
  const all = srcMedia(bankId), out = {};
  for (const [k, kind] of [['videos', 'video'], ['images', 'image']]) if (Array.isArray(o[k])) { const ok = new Set(all.filter((m) => m.kind === kind).map((m) => m.id)); out[k] = [...new Set(o[k].map(Number))].filter((x) => ok.has(x)); }
  if (o.voice != null) {
    if (!VOICE_MODES.includes(o.voice)) throw new Error('اختيار الصوت غلط');
    if (o.voice !== 'off' && voiceMode(o.voice) !== o.voice) throw new Error(kv('el_key') ? 'كود الصوت اللي اخترته مش متسجل — ضيفه من «🤖 مونتاج كلود»' : 'مفتاح ElevenLabs مش متسجل — ضيفه من «🤖 مونتاج كلود»');
    out.voice = o.voice;
  }
  if (o.pics != null) { if (!PICS.includes(o.pics)) throw new Error('اختيار الصور غلط'); out.pics = o.pics; }
  if (o.gen_n != null) out.gen_n = Math.min(4, Math.max(1, Math.round(Number(o.gen_n)) || 2));
  if (o.count != null) out.count = Math.min(5, Math.max(1, Math.round(Number(o.count)) || 1));
  const pics = out.pics || kv('pics'), imgs = out.images || all.filter((m) => m.kind === 'image').map((m) => m.id), vids = out.videos || all.filter((m) => m.kind === 'video').map((m) => m.id);
  if (pics === 'gen' && !imgs.length) throw new Error('علشان نولّد صور لازم تختار صورة واحدة للمنتج على الأقل');
  if (!vids.length && (pics === 'none' || !imgs.length)) throw new Error('اختار فيديو واحد أو صورة على الأقل');
  return out;
}
function enqueue(bankId, note = '', opts = null) {
  const b = db.prepare('SELECT id, name FROM bank_products WHERE id=?').get(Number(bankId));
  if (!b) throw new Error('المنتج مش موجود في البنك');
  const j = lastJob(b.id);
  if (j && ['queued', 'working'].includes(j.status)) throw new Error(j.status === 'queued' ? 'المنتج ده في الدور بالفعل' : 'المنتج ده بيتمنتج دلوقتي');
  if (!db.prepare('SELECT 1 FROM bank_media WHERE bank_id=? AND gone=0 AND file IS NOT NULL AND job_id IS NULL').get(b.id)) throw new Error('مفيش صور ولا فيديوهات مرفوعة للمنتج ده');
  const o = checkOpts(b.id, opts);
  db.prepare('INSERT INTO montage_jobs (bank_id, note, opts) VALUES (?,?,?)').run(b.id, str(note, 1000).trim() || null, o ? JSON.stringify(o) : null);
  return { ok: true, message: '🎬 دخل دور المونتاج' };
}
// بيتنادى من البنك مع كل تغيير حالة: «هنجربه» يدخل الدور مرة واحدة، والخروج منها يشيله لو لسه مبدأش
function onStatus(ids, status) {
  for (const id of ids.map(Number)) {
    if (status !== 'yes') { db.prepare("UPDATE montage_jobs SET status='cancelled' WHERE bank_id=? AND status='queued'").run(id); continue; }
    if (kv('auto') !== '1' || !kv('token')) continue;
    const j = lastJob(id);
    if (j && j.status !== 'cancelled') continue;
    try { enqueue(id); } catch { /* من غير ملفات: مفيش حاجة تتمنتج */ }
  }
}

const dropOutputs = (jobId) => {
  for (const m of db.prepare('SELECT * FROM bank_media WHERE job_id=? AND review=1').all(jobId)) { db.prepare('DELETE FROM bank_media WHERE id=?').run(m.id); rm(BANK, m.file); rm(BANK, m.thumb); }
};
// شغل اتقطع (السيرفر وقف في النص): يرجع الدور، وبعد 3 مرات يتحسب فشل
function revive() {
  for (const j of db.prepare("SELECT * FROM montage_jobs WHERE status='working' AND seen_at < datetime('now','-20 minutes')").all()) {
    if (j.tries >= 3) fail(j, 'السيرفر وقف في نص الشغل 3 مرات');
    else db.prepare("UPDATE montage_jobs SET status='queued', step=NULL WHERE id=?").run(j.id);
  }
}
function fail(j, error) {
  dropOutputs(j.id);
  db.prepare("UPDATE montage_jobs SET status='failed', error=?, step=NULL, finished_at=datetime('now') WHERE id=?").run(str(error, 500), j.id);
  const b = db.prepare('SELECT name FROM bank_products WHERE id=?').get(j.bank_id);
  log('error', `مونتاج «${b?.name}»: ${error}`);
  say(`⚠️ المونتاج فشل — «${b?.name || ''}»\n${str(error, 300)}`);
}
const next = db.transaction(() => {
  revive(); cleanup();
  if (full()) return null;
  // شغلانة واحدة في المرة
  if (db.prepare("SELECT 1 FROM montage_jobs WHERE status='working'").get()) return null;
  const today = db.prepare("SELECT COUNT(*) n FROM montage_jobs WHERE started_at >= datetime('now','-24 hours') AND status IN ('done','failed')").get().n;
  if (today >= Number(kv('daily'))) return null;
  // مشكلة في الصوت بتوقف المنتجات اللي محتاجة صوت بس
  const voiceOf = (x) => voiceMode(jobOpts(x).voice || kv('voice_mode'));
  const j = db.prepare("SELECT * FROM montage_jobs WHERE status='queued' ORDER BY id").all().find((x) => !kv('voice_problem') || voiceOf(x) === 'off');
  if (!j) return null;
  dropOutputs(j.id);
  db.prepare("UPDATE montage_jobs SET status='working', tries=tries+1, voice_chars=0, error=NULL, step='بينزّل الملفات', started_at=datetime('now'), seen_at=datetime('now') WHERE id=?").run(j.id);
  const b = require('./bank').forMontage(j.bank_id);
  const o = jobOpts(j), chosen = (m) => { const l = m.kind === 'video' ? o.videos : o.images; return !l || l.includes(m.id); }, all = srcMedia(j.bank_id).filter(chosen);
  // «فيديوهات بس»: الصور مبتتبعتش، إلا لو مفيش فيديو خالص
  const pics = PICS.includes(o.pics) ? o.pics : kv('pics'), noPics = pics === 'none' && all.some((m) => m.kind === 'video');
  const pick = (k, n) => all.filter((m) => m.kind === k).slice(0, n).map((m) => ({ id: m.id, kind: k, ext: path.extname(m.file).toLowerCase() }));
  return {
    id: j.id, note: j.note || '', product: b,
    media: [...pick('video', 8), ...(noPics ? [] : pick('image', 10))],
    music: db.prepare('SELECT id, name, file FROM montage_music ORDER BY id').all().map((m) => ({ id: m.id, name: m.name, ext: path.extname(m.file) })),
    opts: { count: o.count || Number(kv('count')), pics, gen_n: pics === 'gen' ? o.gen_n || Number(kv('gen_n')) : 0, sec_min: Number(kv('sec_min')), sec_max: Number(kv('sec_max')), brief: kv('brief'), voice: voiceOf(j) },
  };
});
const working = (id) => { const j = db.prepare("SELECT * FROM montage_jobs WHERE id=? AND status='working'").get(Number(id)); if (!j) throw new Error('الشغلانة دي مش شغالة'); return j; };

const up = multer({
  storage: multer.diskStorage({ destination: BANK, filename: (q, f, cb) => cb(null, `m_${crypto.randomBytes(6).toString('hex')}${f.fieldname === 'video' ? '.mp4' : '.jpg'}`) }),
  limits: { fileSize: 95 * 1024 * 1024, files: 2 },
  fileFilter: (q, f, cb) => cb(null, ['video', 'thumb'].includes(f.fieldname)),
});
// ───── صور جديدة للمنتج من Gemini (بنفس مفتاح اللوحة) — واحدة في كل طلب، ومحفوظة للشغلانة علشان الإعادة متدفعش تاني ─────
const GEN = path.join(DATA_DIR, 'montage-gen');
const SCENES = [
  'the product in use or placed naturally in a bright, tidy modern Egyptian home, in the room where it is normally used, soft daylight from a window',
  'a clean hero shot of the product on a simple surface with a soft warm backdrop and gentle shadow, premium studio lighting',
  'a close-up three-quarter view of the product that shows its material and details, shallow depth of field, softly blurred home background',
  'the product seen from slightly above in a real everyday setting with a few relevant everyday objects around it, warm evening light',
];
async function genImage(jobId, n) {
  const j = working(jobId), o = jobOpts(j), max = o.gen_n || Number(kv('gen_n')), i = Math.round(Number(n)) || 0;
  if ((o.pics || kv('pics')) !== 'gen' || i < 1 || i > max) throw new Error('الصورة دي مش مطلوبة');
  fs.mkdirSync(GEN, { recursive: true });
  const f = path.join(GEN, `${j.id}_${i}`);
  if (fs.existsSync(f)) return { image: fs.readFileSync(f).toString('base64') };
  const refs = srcMedia(j.bank_id).filter((m) => m.kind === 'image' && (!o.images || o.images.includes(m.id))).slice(0, 3).map((m) => ({ mime: { '.png': 'image/png', '.webp': 'image/webp' }[path.extname(m.file).toLowerCase()] || 'image/jpeg', data: fs.readFileSync(path.join(BANK, m.file)) }));
  if (!refs.length) throw new Error('مفيش صورة للمنتج نولّد منها');
  const b = require('./bank').forMontage(j.bank_id);
  const { buffer } = await require('../clients/gemini').generateImage({ refImages: refs, aspectRatio: '9:16', prompt: `Photorealistic vertical advertising photo of the exact product shown in the reference images (${str(b.name, 150)}${b.category ? ', ' + str(b.category, 60) : ''}).
Scene: ${SCENES[(i - 1) % SCENES.length]}.
Keep the product identical to the references: same shape, proportions, colors, material, parts and printed details. Do not add, remove or redesign any part, and do not show features that are not visible in the references. Realistic size compared to its surroundings.
Show one product only. No text, no captions, no prices, no logos or watermarks, no phone numbers, and no supplier branding from the background. No faces.` });
  fs.writeFileSync(f, buffer);
  return { image: buffer.toString('base64') };
}
const dropGen = (jobId) => { for (let i = 1; i <= 4; i++) fs.rmSync(path.join(GEN, `${jobId}_${i}`), { force: true }); };
function saveVideo(jobId, files, title) {
  const v = files?.video?.[0], t = files?.thumb?.[0];
  try {
    const j = working(jobId);
    if (!v) throw new Error('الفيديو موصلش');
    const ord = db.prepare('SELECT COALESCE(MAX(ord),0) n FROM bank_media WHERE bank_id=?').get(j.bank_id).n + 1;
    const src = db.prepare('SELECT source FROM bank_products WHERE id=?').get(j.bank_id).source;
    const r = db.prepare("INSERT INTO bank_media (bank_id, source, key, kind, ord, file, thumb, added_by, review, job_id) VALUES (?,?,?,'video',?,?,?,?,1,?)").run(j.bank_id, src, 'm:' + v.filename, ord, v.filename, t?.filename || null, BY, j.id);
    log('info', `مونتاج: فيديو وصل «${str(title, 80)}»`);
    return { ok: true, id: r.lastInsertRowid, size: v.size };
  } catch (e) { rm(BANK, v?.filename); rm(BANK, t?.filename); throw e; }
}
function finish(jobId) {
  const j = working(jobId), n = db.prepare('SELECT COUNT(*) n FROM bank_media WHERE job_id=?').get(j.id).n;
  if (!n) { fail(j, 'مفيش ولا فيديو طلع'); return { ok: true }; }
  db.prepare("UPDATE montage_jobs SET status='done', step=NULL, finished_at=datetime('now') WHERE id=?").run(j.id); dropGen(j.id);
  const b = db.prepare('SELECT name FROM bank_products WHERE id=?').get(j.bank_id);
  say(`🎬 «${b.name}»: ${n} فيديو جاهز ومستني موافقتك\nبنك المنتجات ← فلتر «🎬 مونتاج مستني موافقتك»`);
  return { ok: true };
}

// ───── الموافقة ─────
function approve(mid) {
  const m = db.prepare('SELECT * FROM bank_media WHERE id=? AND review=1').get(Number(mid));
  if (!m) throw new Error('الفيديو ده اتوافق عليه أو اتمسح قبل كده');
  const p = db.prepare('SELECT p.id FROM bank_products b JOIN products p ON p.id=b.product_id WHERE b.id=?').get(m.bank_id);
  let to = null;
  if (p) { // المنتج اتنقل للرئيسية قبل ما المونتاج يخلص ← الفيديو يروحله هناك
    const name = `v${p.id}_montage${m.id}_${Date.now()}.mp4`;
    to = path.join(DATA_DIR, 'media', 'products', name);
    try { fs.linkSync(path.join(BANK, m.file), to); } catch { fs.copyFileSync(path.join(BANK, m.file), to); }
    db.prepare('INSERT INTO product_videos (product_id, file) VALUES (?,?)').run(p.id, name);
  }
  db.prepare('UPDATE bank_media SET review=0 WHERE id=?').run(m.id);
  return { ok: true, message: p ? '✅ اتوافق عليه واتضاف للمنتج في الرئيسية' : '✅ اتوافق عليه' };
}
function reject(mid) {
  const m = db.prepare('SELECT * FROM bank_media WHERE id=? AND review=1').get(Number(mid));
  if (!m) throw new Error('الفيديو ده اتوافق عليه أو اتمسح قبل كده');
  db.prepare('DELETE FROM bank_media WHERE id=?').run(m.id); rm(BANK, m.file); rm(BANK, m.thumb);
  return { ok: true, message: '🗑 اتمسح' };
}

function status() {
  const seen = kv('seen');
  return {
    ...Object.fromEntries(Object.keys(DEF).map((k) => [k, kv(k)])),
    voices: ['female', 'male', 'mix', 'auto'].filter((m) => voiceMode(m) === m), can_gen: !!require('../settings').get('gemini_key'),
    el_key: kv('el_key') ? '••••' + kv('el_key').slice(-4) : '', voice_on: voiceMode(), voice_problem: kv('voice_problem'),
    linked: !!kv('token'), seen, online: !!seen && Date.now() - new Date(seen).getTime() < 3 * 60000, problem: kv('problem'),
    counts: Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM montage_jobs GROUP BY 1').all().map((x) => [x.status, x.n])),
    review: db.prepare('SELECT COUNT(*) n FROM bank_media WHERE review=1').get().n,
    music: db.prepare('SELECT id, name FROM montage_music ORDER BY id').all(),
    used: usedBytes(), full: full(), panel_free: free(), server: (() => { try { return JSON.parse(kv('stat')); } catch { return null; } })(),
  };
}
function saveSettings(b) {
  const n = (k, t, min, max) => { if (!(k in b)) return; const v = Number(b[k]); if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${t}: من ${min} لـ ${max}`); setKv(k, v); };
  if (Number(b.sec_min ?? kv('sec_min')) > Number(b.sec_max ?? kv('sec_max'))) throw new Error('المدة «من» أكبر من «لحد»');
  n('count', 'عدد الفيديوهات', 1, 5); n('sec_min', 'المدة من', 8, 60); n('sec_max', 'المدة لحد', 8, 60); n('daily', 'منتجات في اليوم', 1, 50);
  n('store_gb', 'أقصى مساحة على اللوحة (جيجا)', 1, 1000); n('review_days', 'مسح غير الموافق عليه (يوم)', 0, 365); n('keep_hours', 'مسح ملفات سيرفر المونتاج (ساعة)', 1, 720); n('min_free_gb', 'المساحة الفاضية (جيجا)', 2, 500);
  if (b.server_ip && !/^[\w.:-]{3,100}$/.test(String(b.server_ip).trim())) throw new Error('عنوان السيرفر: أرقام الـ IP بس');
  const vid = (k, t) => { if (!(k in b)) return; const v = String(b[k] || '').trim(); if (v && !/^[A-Za-z0-9]{10,40}$/.test(v)) throw new Error(`${t}: الكود حروف إنجليزي وأرقام بس (Voice ID)`); };
  vid('voice_f', 'صوت البنت'); vid('voice_m', 'صوت الولد');
  const ek = String(b.el_key || '').trim();
  if (ek && !/^[A-Za-z0-9_-]{20,200}$/.test(ek)) throw new Error('مفتاح ElevenLabs مش مظبوط — انسخه تاني');
  if ('el_model' in b && !MODELS.includes(b.el_model)) throw new Error('موديل الصوت مش معروف');
  if ('voice_mode' in b) {
    if (!VOICE_MODES.includes(b.voice_mode)) throw new Error('اختيار الصوت غلط');
    const F = String(b.voice_f ?? kv('voice_f')).trim(), M = String(b.voice_m ?? kv('voice_m')).trim(), m = b.voice_mode;
    if (m !== 'off' && !ek && !kv('el_key')) throw new Error('حط مفتاح ElevenLabs الأول');
    if ((['female', 'mix', 'auto'].includes(m) && !F) || (['male', 'mix', 'auto'].includes(m) && !M)) throw new Error('حط كود الصوت اللي اخترته');
  }
  for (const k of ['voice_f', 'voice_m', 'el_model', 'voice_mode']) if (k in b) setKv(k, String(b[k]).trim());
  if (ek) setKv('el_key', ek);
  if (ek || 'voice_f' in b) setKv('voice_problem', '');
  for (const k of ['server_name', 'server_ip']) if (k in b) setKv(k, str(b[k], 100).trim());
  n('gen_n', 'عدد الصور المولّدة', 1, 4);
  if ('pics' in b) { if (!PICS.includes(b.pics)) throw new Error('اختيار الصور غلط'); setKv('pics', b.pics); }
  if ('ask' in b) setKv('ask', b.ask === '1' ? '1' : '0');
  if ('auto' in b) setKv('auto', b.auto === '1' || b.auto === true ? '1' : '0');
  if ('brief' in b) setKv('brief', str(b.brief, 3000).trim());
  return { ok: true, message: 'اتحفظ ✅' };
}
const musicUp = multer({
  storage: multer.diskStorage({ destination: MUSIC, filename: (q, f, cb) => cb(null, crypto.randomBytes(6).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (q, f, cb) => cb(null, /\.(mp3|m4a|wav|aac)$/i.test(f.originalname)),
}).array('music', 10);

function mount(app, { wrap }) {
  app.get('/api/montage', wrap(() => status()));
  app.post('/api/montage', wrap((q) => saveSettings(q.body || {})));
  // اللوحة بتسأل كل كام ثانية على الكروت اللي ليها شغل ماشي بس
  app.get('/api/montage/states', wrap((q) => Object.fromEntries(String(q.query.ids || '').split(',').map(Number).filter(Number.isSafeInteger).slice(0, 60).map((id) => [id, cardState(id)]))));
  app.post('/api/montage/voice-test', wrap((q) => testVoice(q.body?.who)));
  app.post('/api/montage/token', wrap(() => { // بيظهر مرة واحدة بس — المحفوظ بصمته
    const t = 'hm_' + crypto.randomBytes(24).toString('hex');
    setKv('token', sha(t)); setKv('seen', ''); setKv('problem', '');
    return { token: t, url: (process.env.PUBLIC_URL || '').replace(/\/$/, '') };
  }));
  app.post('/api/montage/music', (q, r, nx) => musicUp(q, r, (e) => (e ? r.status(400).json({ error: 'الملف مترفعش: ' + e.message }) : nx())), wrap((q) => {
    if (!q.files?.length) throw new Error('اختار ملف صوت (mp3 / m4a / wav)');
    for (const f of q.files) db.prepare('INSERT INTO montage_music (name, file) VALUES (?,?)').run(str(Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/\.\w+$/, ''), 100), f.filename);
    return { ok: true, message: `اتضاف ${q.files.length} 🎵` };
  }));
  app.get('/api/montage/music/:id', (q, r) => { const m = db.prepare('SELECT file FROM montage_music WHERE id=?').get(Number(q.params.id)); return m ? r.sendFile(path.join(MUSIC, m.file)) : r.status(404).end(); });
  app.delete('/api/montage/music/:id', wrap((q) => { const m = db.prepare('SELECT * FROM montage_music WHERE id=?').get(Number(q.params.id)); if (m) { db.prepare('DELETE FROM montage_music WHERE id=?').run(m.id); rm(MUSIC, m.file); } return { ok: true }; }));
  app.post('/api/bank/:id/montage', wrap((q) => enqueue(q.params.id, q.body?.note, q.body?.opts)));
  app.post('/api/bank/media/:mid/approve', wrap((q) => approve(q.params.mid)));
  app.post('/api/bank/media/:mid/reject', wrap((q) => reject(q.params.mid)));
}

// ───── سيرفر المونتاج: المفتاح في Authorization، وميقدرش يعمل غير اللي هنا ─────
function mountWorker(app) {
  const key = (q, r, nx) => {
    const a = Buffer.from(sha(String(q.get('authorization') || '').replace(/^Bearer /, ''))), b = Buffer.from(kv('token'));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return r.status(401).json({ error: 'مفتاح سيرفر المونتاج غلط' });
    setKv('seen', new Date().toISOString());
    nx();
  };
  const w = (fn) => async (q, r) => { try { r.json(await fn(q) ?? {}); } catch (e) { r.status(e.http || 400).json({ error: e.message }); } };
  app.use('/worker', key);
  app.get('/worker/ping', w(() => ({ ok: true })));
  app.post('/worker/hello', w((q) => {
    const x = q.body || {}; setKv('stat', JSON.stringify({ free: Number(x.free) || 0, total: Number(x.total) || 0 }));
    return { keep_hours: Number(kv('keep_hours')), min_free_gb: Number(kv('min_free_gb')) };
  }));
  app.post('/worker/problem', w((q) => { const t = str(q.body?.text, 300); if (t && t !== kv('problem')) say(`⚠️ سيرفر المونتاج: ${t}`); setKv('problem', t); return { ok: true }; }));
  app.post('/worker/next', w(() => ({ job: next() })));
  app.get('/worker/media/:id', (q, r) => {
    const m = db.prepare("SELECT m.file FROM bank_media m JOIN montage_jobs j ON j.bank_id=m.bank_id AND j.status='working' WHERE m.id=? AND m.file IS NOT NULL").get(Number(q.params.id));
    if (!m) return r.status(404).json({ error: 'الملف مش موجود' });
    r.sendFile(path.join(BANK, m.file));
  });
  app.get('/worker/music/:id', (q, r) => {
    const m = db.prepare('SELECT file FROM montage_music WHERE id=?').get(Number(q.params.id));
    if (!m) return r.status(404).json({ error: 'الملف مش موجود' });
    r.sendFile(path.join(MUSIC, m.file));
  });
  app.post('/worker/jobs/:id/beat', w((q) => { const j = working(q.params.id); db.prepare("UPDATE montage_jobs SET seen_at=datetime('now'), step=COALESCE(?, step) WHERE id=?").run(q.body?.step ? str(q.body.step, 100) : null, j.id); return { ok: true }; }));
  app.post('/worker/jobs/:id/image', w((q) => genImage(q.params.id, q.body?.n)));
  app.post('/worker/jobs/:id/voice', w((q) => jobVoice(q.params.id, q.body)));
  app.post('/worker/jobs/:id/video', (q, r, nx) => {
    if (free() - Number(q.get('content-length') || 0) < RESERVE) return r.status(507).json({ error: 'المساحة على سيرفر اللوحة قربت تخلص' });
    up.fields([{ name: 'video', maxCount: 1 }, { name: 'thumb', maxCount: 1 }])(q, r, (e) => (e ? r.status(400).json({ error: e.message }) : nx()));
  }, w((q) => saveVideo(q.params.id, q.files, q.body?.title)));
  app.post('/worker/jobs/:id/done', w((q) => finish(q.params.id)));
  app.post('/worker/jobs/:id/fail', w((q) => { fail(working(q.params.id), str(q.body?.error, 500) || 'سبب مش معروف'); return { ok: true }; }));
  // حد الاشتراك خلص أو تسجيل الدخول انتهى: يرجع الدور من غير ما يتحسب محاولة
  app.post('/worker/jobs/:id/release', w((q) => { const j = working(q.params.id); dropOutputs(j.id); db.prepare("UPDATE montage_jobs SET status='queued', step=NULL, tries=MAX(0,tries-1) WHERE id=?").run(j.id); return { ok: true }; }));
}

// حالة المونتاج على كارت البنك
const cardState = (bankId) => {
  const j = lastJob(bankId); if (!j || j.status === 'cancelled') return null;
  const before = j.status === 'queued' ? db.prepare("SELECT COUNT(*) n FROM montage_jobs WHERE status='working' OR (status='queued' AND id<?)").get(j.id).n : 0;
  return { job: j.id, status: j.status, step: j.step, error: j.error, before, started: j.started_at };
};
module.exports = { mount, mountWorker, onStatus, cardState, BY };
