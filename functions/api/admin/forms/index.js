// 編集側 API。デモでは cookie の持ち主だけが触れる（本番は Cloudflare Access を前に置く）
import { json, newId, now } from '../../../../lib/http.js';
import { DEMO, takeRate } from '../../../../lib/demo.js';

export async function onRequestGet({ env, data }) {
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.draft_json, f.published_at, f.updated_at, f.created_at,
            (SELECT COUNT(*) FROM responses r WHERE r.form_id = f.id) AS response_count
       FROM forms f WHERE f.owner_id = ? ORDER BY f.updated_at DESC LIMIT 100`
  ).bind(data.owner).all();
  const forms = results.map((r) => ({
    id: r.id,
    title: JSON.parse(r.draft_json).title,
    published: !!r.published_at,
    updated_at: r.updated_at,
    expires_at: new Date(new Date(r.created_at).getTime() + DEMO.ttlMs).toISOString(),
    response_count: r.response_count,
  }));
  return json({ forms });
}

export async function onRequestPost({ env, data, request }) {
  const owned = await env.DB.prepare('SELECT COUNT(*) AS n FROM forms WHERE owner_id = ?').bind(data.owner).first();
  if (owned.n >= DEMO.formsPerOwner) {
    return json({ error: `デモでは1人${DEMO.formsPerOwner}個までです。24時間たつと消えるので、それまでお待ちください。` }, 429);
  }
  if (!(await takeRate(env, request, 'create'))) {
    return json({ error: '作成が続いたため、少し時間をおいてからお試しください。' }, 429);
  }
  const id = newId();
  const t = now();
  const draft = { title: '無題のフォーム', description: '', fields: [] };
  await env.DB.prepare(
    'INSERT INTO forms (id, owner_id, draft_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(id, data.owner, JSON.stringify(draft), t, t).run();
  return json({ id }, 201);
}
