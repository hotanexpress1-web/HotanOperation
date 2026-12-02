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

module.exports = { ask, extractJson };
