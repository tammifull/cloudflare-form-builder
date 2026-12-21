import { json, notFound } from '../../../../../lib/http.js';
import { loadOwned } from '../../../../../lib/owned.js';

export async function onRequestGet({ env, params, data }) {
  const form = await loadOwned(env, data, params.id, 'id, draft_json, published_json');
  if (!form) return notFound();
  const { results } = await env.DB.prepare(
    'SELECT id, answers_json, created_at FROM responses WHERE form_id = ? ORDER BY id DESC LIMIT 1000'
  ).bind(form.id).all();
  return json({
    definition: JSON.parse(form.published_json || form.draft_json),
    responses: results.map((r) => ({ id: r.id, created_at: r.created_at, answers: JSON.parse(r.answers_json) })),
  });
}
