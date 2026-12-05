// Stores Empire (empirestores.group) — نفس الطلبات اللي صفحات الموقع بتبعتها لما الموظف يدوس حفظ
// الدخول بيوزر الروبوت اللي صاحب المشروع كتب باسورده في الإعدادات (se_username / se_password)
const settings = require('../settings');

let token = null;

const base = () => (settings.get('se_base_url') || 'https://empirestores.group').replace(/\/$/, '');
const branch = () => Number(settings.get('se_branch') || 3);

function errText(status, data) {
  if (!data) return `HTTP ${status}`;
  if (typeof data === 'string') return `HTTP ${status}: ${data.slice(0, 300)}`;
  if (data.detail) return `HTTP ${status}: ${data.detail}`;
  // أخطاء الحقول بتاعة DRF: {field: ["msg"]}
  return `HTTP ${status}: ` + Object.entries(data).map(([k, v]) => `${k}: ${[].concat(v).map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')}`).join(' | ').slice(0, 600);
}

async function raw(method, path, body, auth = true) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth) headers.authorization = 'Bearer ' + token;
  const r = await fetch(base() + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
  const txt = await r.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  return { ok: r.ok, status: r.status, data };
}

async function login() {
  const username = settings.get('se_username'), password = settings.get('se_password');
  if (!username || !password) throw new Error('يوزر أو باسورد Stores Empire مش متسجلين في الإعدادات');
  let r = await raw('POST', '/api/accounts/token/', { username, password }, false);
  if (!r.ok && /@/.test(username)) r = await raw('POST', '/api/accounts/token/', { email: username, password }, false);
  if (!r.ok) throw new Error('الدخول على Stores Empire فشل — ' + errText(r.status, r.data));
  const d = r.data || {};
  token = d.access || d.token || d.access_token || d.key || null;
  if (!token) throw new Error('الدخول نجح بس مرجعش توكن (الحقول: ' + Object.keys(d).join(', ') + ')');
  return true;
}

async function req(method, path, body) {
  if (!token) await login();
  let r = await raw(method, path, body);
  if (r.status === 401) { await login(); r = await raw(method, path, body); }
  if (!r.ok) { const e = new Error(errText(r.status, r.data)); e.status = r.status; e.data = r.data; throw e; }
  return r.data;
}

const list = (d) => (Array.isArray(d) ? d : d?.results || d?.data || []);

// صفحات DRF: لو فيه next نكمّل
async function all(path) {
  let d = await req('GET', path);
  if (Array.isArray(d)) return d;
  const out = [...list(d)];
  for (let i = 0; i < 50 && d?.next; i++) {
    const u = new URL(d.next);
    d = await req('GET', u.pathname + u.search);
    out.push(...list(d));
  }
  return out;
}

// وصف الحقول اللي الـ API بيقبلها (OPTIONS — ميزة جاهزة في DRF) — للفحص بس
async function describe(path) {
  if (!token) await login();
  const r = await raw('OPTIONS', path);
  if (!r.ok) return { error: errText(r.status, r.data) };
  const post = r.data?.actions?.POST;
  if (!post) return { error: 'مفيش وصف للحقول', name: r.data?.name };
  return Object.fromEntries(Object.entries(post).filter(([, v]) => !v.read_only).map(([k, v]) => [k, `${v.type}${v.required ? '*' : ''}${v.choices ? ' (' + v.choices.slice(0, 8).map((c) => c.value + '=' + c.display_name).join(', ') + ')' : ''}`]));
}

module.exports = { login, req, all, list, describe, branch, reset: () => { token = null; } };
