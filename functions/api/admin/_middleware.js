import { newId } from '../../../lib/http.js';

// デモの砂場：ブラウザごとのランダムな ID（cookie）を持ち主として扱う。
// 本番運用ではここを Cloudflare Access の利用者（Cf-Access-Authenticated-User-Email）に置き換える。
const NAME = 'fb_owner';

function readCookie(request) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === NAME) return v.join('=');
  }
  return null;
}

export async function onRequest(context) {
  let owner = readCookie(context.request);
  let fresh = false;
  if (!owner || !/^[a-z0-9]{32}$/.test(owner)) { owner = newId(32); fresh = true; }
  context.data.owner = owner;
  const res = await context.next();
  if (!fresh) return res;
  const out = new Response(res.body, res);
  const secure = new URL(context.request.url).protocol === 'https:' ? '; Secure' : '';
  out.headers.append('Set-Cookie', `${NAME}=${owner}; Path=/; HttpOnly; SameSite=Lax; Max-Age=172800${secure}`);
  return out;
}
