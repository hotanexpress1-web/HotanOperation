const settings = require('../settings');

const API = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';

async function ask({ system, messages, maxTokens = 4000 }) {
  const key = settings.get('anthropic_key');
  if (!key) throw new Error('مفتاح Anthropic مش متسجل في الإعدادات');
  const res = await fetch(`${API}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: settings.get('claude_model'), max_tokens: maxTokens, system, messages }),
  });
  const data = await res.json();
  if (!res.ok) {
    const msg = data.error?.message || String(res.status);
    require('../alerts').check('claude', res.status, msg);
    throw new Error('Claude API: ' + msg);
  }
  return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

// يطلع أول JSON من الرد (بين ```json أو أول { ... آخر })
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return JSON.parse(raw);
}

// مراجعة صورة الكريتف: كل ألوان المنتج ظاهرة فيها؟ (Claude بيشوف الصورة + صور المنتج الأصلية)
async function checkColors({ image, mime, colors, refs = [] }) {
  const img = (buf, type) => ({ type: 'image', source: { type: 'base64', media_type: type, data: buf.toString('base64') } });
  const content = [];
  const small = refs.filter((r) => r.data.length < 4.5 * 1024 * 1024 && /png|jpeg|webp/.test(r.mime)).slice(0, 6);
  if (small.length) {
    content.push({ type: 'text', text: 'صور المنتج الأصلية (كل صورة لون):' });
    for (const r of small) content.push(img(r.data, r.mime));
  }
  content.push({ type: 'text', text: 'وده الإعلان اللي اتعمل:' });
  content.push(img(image, mime));
  content.push({ type: 'text', text: `الألوان المطلوبة (${colors.length}): ${colors.join('، ')}.
بص على الإعلان بس: كل لون من دول ظاهر فيه كقطعة من نفس المنتج بشكل واضح؟ عدّ القطع.
رجّع JSON بس: {"present":["..."],"missing":["..."],"ok":true/false}` });
  const text = await ask({ system: 'انت مراجع جودة إعلانات. دقيق وصريح، ومتعتبرش اللون موجود إلا لو القطعة نفسها باينة بوضوح.', messages: [{ role: 'user', content }], maxTokens: 400 });
  const j = extractJson(text);
  return { ok: !!j.ok && !(j.missing || []).length, present: j.present || [], missing: j.missing || [] };
}

module.exports = { ask, extractJson, checkColors };
