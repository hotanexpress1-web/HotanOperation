const settings = require('../settings');

const API = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';

// ياخد صور المنتج الأساسية + وصف المشهد، ويرجع صورة PNG/JPEG (Buffer)
async function generateImage({ prompt, refImages, aspectRatio = '4:5' }) {
  const key = settings.get('gemini_key');
  if (!key) throw new Error('مفتاح Gemini مش متسجل في الإعدادات');
  const model = settings.get('gemini_model');
  const parts = [{ text: prompt }];
  for (const img of refImages) parts.push({ inline_data: { mime_type: img.mime, data: img.data.toString('base64') } });

  const res = await fetch(`${API}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    const msg = (data.error?.status ? data.error.status + ': ' : '') + (data.error?.message || res.status);
    require('../alerts').check('gemini', res.status, msg);
    throw new Error('Gemini API: ' + msg);
  }
  const out = (data.candidates?.[0]?.content?.parts || []).find((p) => p.inline_data || p.inlineData);
  if (!out) throw new Error('Gemini مرجعش صورة (ممكن يكون رفض المشهد)');
  const d = out.inline_data || out.inlineData;
  return { buffer: Buffer.from(d.data, 'base64'), mime: d.mime_type || d.mimeType || 'image/png' };
}

module.exports = { generateImage };
