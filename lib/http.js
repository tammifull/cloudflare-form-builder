export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export function notFound() {
  return json({ error: '見つかりません' }, 404);
}

export async function readJson(request, maxBytes = 200_000) {
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('too large');
  return JSON.parse(text);
}

// 推測されにくいID（英数字16文字・約95bit）
export function newId(len = 16) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = '';
  for (const b of bytes) s += chars[b % chars.length];
  return s;
}

export function now() {
  return new Date().toISOString();
}

// フォームIDの形だけ先に確かめる（SQL にはプレースホルダで渡す）
export function validFormId(id) {
  return typeof id === 'string' && /^[a-z0-9]{8,32}$/.test(id);
}
