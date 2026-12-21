import { cleanup } from '../../lib/demo.js';
import { ensureSchema } from '../../lib/schema.js';

// すべての API：古いデータの掃除・別サイトからの書き込みを拒否・noindex
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'content-type': 'application/json' } });
    }
  }
  await ensureSchema(env.DB);
  await cleanup(env.DB);
  const res = await context.next();
  const out = new Response(res.body, res);
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return out;
}
