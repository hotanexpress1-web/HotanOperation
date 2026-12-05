// بنك أفكار الكريتف: كل صورة بتاخد «بريف» مختلف (مكان + كادر + إضاءة + نوع هوك)
// والاختيار بيتجنب اللي اتستخدم قبل كده للمنتج نفسه — عشان كل نشر يطلع صور وأفكار جديدة ومفيش تكرار
const { db } = require('../db');

// أماكن/مشاهد للصور اللي فيها موديلز
const MODEL_SCENES = [
  ['m_street_cairo', 'busy downtown Cairo street with old European-style buildings, natural daylight'],
  ['m_cafe', 'cozy modern café terrace, friends hanging out around a small table'],
  ['m_rooftop', 'city rooftop at golden hour with a skyline behind'],
  ['m_campus', 'university campus stairs and walkways, young students vibe'],
  ['m_metro', 'modern metro / train station platform, urban commute mood'],
  ['m_corniche', 'Nile corniche walkway at sunset, river and bridge in background'],
  ['m_mall', 'bright modern shopping mall corridor with shop windows'],
  ['m_home_sofa', 'warm living room, relaxing on a sofa with soft cushions'],
  ['m_winter_night', 'cold winter night street with warm shop lights and light mist'],
  ['m_studio_color', 'clean photo studio with a bold solid color backdrop'],
  ['m_studio_white', 'minimal white cyclorama studio, editorial fashion look'],
  ['m_park', 'green park with trees and benches, morning light'],
  ['m_car', 'leaning on a car in a quiet parking street, lifestyle shot'],
  ['m_stairs', 'outdoor concrete stairs with strong architectural lines'],
  ['m_gym_casual', 'casual athleisure setting outside a gym / sports court'],
  ['m_bookstore', 'indie bookstore aisle with warm wooden shelves'],
  ['m_desert_road', 'open road near the desert with wide sky, adventurous mood'],
  ['m_beach_winter', 'empty winter beach boardwalk in Alexandria, windy and moody'],
  ['m_friends_group', 'group of friends walking together toward the camera in a wide street'],
  ['m_home_morning', 'bright bedroom by a window in the morning, getting ready'],
];
// مشاهد المنتج لوحده (من غير ناس)
const PRODUCT_SCENES = [
  ['p_flatlay_wood', 'flat lay on warm wooden floor with a few lifestyle props (sneakers, cap, phone)'],
  ['p_flatlay_color', 'flat lay on a bold single-color paper background, graphic and clean'],
  ['p_hanger_rail', 'hanging on wooden hangers on a minimal clothing rail'],
  ['p_folded_stack', 'neatly folded stack on a shelf / table, premium store display'],
  ['p_mannequin_store', 'on a mannequin inside a chic boutique with soft spotlights'],
  ['p_floating', 'floating mid-air like a ghost mannequin in a studio, soft shadow below'],
  ['p_macro', 'extreme close-up of fabric texture, stitching and print details'],
  ['p_bed', 'casually laid on a neatly made bed with soft daylight'],
  ['p_chair', 'draped over a modern designer chair in a bright room'],
  ['p_unboxing', 'coming out of a branded delivery box / shopping bag on a table'],
  ['p_concrete', 'laid on raw concrete with hard sunlight and strong shadows, streetwear vibe'],
  ['p_door_hook', 'hanging on a hook on a wooden door, cozy home feel'],
  ['p_pedestal', 'displayed on a geometric pedestal in a minimal studio set'],
  ['p_window_light', 'next to a window with light and shadow patterns (blinds) across it'],
  ['p_outdoor_bench', 'placed on an outdoor bench in a quiet street, lifestyle still life'],
  ['p_split_compare', 'clean split layout showing the front and back of the garment'],
  ['p_grid', 'neat grid arrangement of the pieces from above, catalog style'],
  ['p_motion', 'garment tossed in motion with fabric flowing, high-speed studio shot'],
];
const CAMERA = [
  ['c_low', 'low angle hero shot'], ['c_eye', 'eye-level medium shot'], ['c_top', 'top-down overhead shot'],
  ['c_wide', 'wide shot with lots of environment'], ['c_close', 'tight close-up framing'], ['c_45', 'three-quarter 45° angle'],
  ['c_candid', 'candid, documentary style, slightly off-center'], ['c_symmetric', 'centered symmetrical composition'],
];
const LIGHT = [
  ['l_golden', 'warm golden-hour light'], ['l_soft', 'soft diffused daylight'], ['l_hard', 'hard direct sunlight with crisp shadows'],
  ['l_studio', 'clean studio softbox lighting'], ['l_night', 'night lights with neon / warm street lamps'], ['l_moody', 'moody low-key lighting'],
  ['l_bright', 'bright high-key airy light'], ['l_window', 'natural window side light'],
];
const PALETTE = [
  ['k_warm', 'warm earthy tones'], ['k_cool', 'cool blue-grey tones'], ['k_neutral', 'neutral beige / cream palette'],
  ['k_bold', 'bold contrasting color pop'], ['k_mono', 'monochrome look'], ['k_pastel', 'soft pastel tones'],
];
// نوع الهوك/الزاوية الكتابية
const HOOKS = [
  'سؤال من الحياة اليومية', 'موقف مضحك خفيف', 'فايدة عملية مباشرة', 'مقارنة سعر وقيمة', 'عرض بوقت محدود (لو فيه عرض)',
  'شكل وستايل (إزاي تلبسه)', 'الخامة والجودة من قريب', 'هدية لحد بتحبه', 'الراحة طول اليوم', 'الموسم والجو (برد/صيف)',
  'اختار لونك', 'لبس الخروج مع الصحاب', 'تجربة العميل (من غير شهادات مزيفة)', 'قبل/بعد في الستايل',
];

const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

// اللي اتستخدم قبل كده للمنتج (مشاهد + هوكات + عناوين + زوايا) — من كل الكريتفات حتى المرفوضة والمسودات
function used(productId, limit = 60) {
  const rows = db.prepare('SELECT id, scene_key, angle, headline, post_text, image_prompt FROM creatives WHERE product_id=? ORDER BY id DESC LIMIT ?').all(productId, limit);
  const keys = new Set();
  for (const r of rows) String(r.scene_key || '').split('|').filter(Boolean).forEach((k) => keys.add(k));
  return {
    keys,
    list: rows.map((r) => ({
      id: `C${r.id}`, angle: r.angle || '', headline: r.headline || '',
      hook: String(r.post_text || '').split('\n')[0].slice(0, 90),
      scene: String(r.image_prompt || '').slice(0, 140),
    })),
  };
}

// يختار عنصر مش مستخدم (ولو كله اتستخدم: الأقل استخدامًا / عشوائي) ومش متكرر في نفس الدفعة
function pickFrom(pool, usedKeys, taken) {
  const fresh = shuffle(pool).filter(([k]) => !usedKeys.has(k) && !taken.has(k));
  const any = shuffle(pool).filter(([k]) => !taken.has(k));
  const it = fresh[0] || any[0] || shuffle(pool)[0];
  taken.add(it[0]);
  return it;
}

// briefs: لكل فكرة (style: model/product) بريف مختلف
function briefs(productId, styles) {
  const u = used(productId);
  const taken = new Set();
  const hooks = shuffle(HOOKS);
  return styles.map((style, i) => {
    const scene = pickFrom(style === 'model' ? MODEL_SCENES : PRODUCT_SCENES, u.keys, taken);
    const cam = pickFrom(CAMERA, u.keys, taken);
    const light = pickFrom(LIGHT, u.keys, taken);
    const pal = pickFrom(PALETTE, u.keys, taken);
    return {
      n: i + 1, style, key: [scene[0], cam[0], light[0], pal[0]].join('|'),
      scene: scene[1], camera: cam[1], light: light[1], palette: pal[1], hook: hooks[i % hooks.length],
    };
  });
}

module.exports = { briefs, used };
