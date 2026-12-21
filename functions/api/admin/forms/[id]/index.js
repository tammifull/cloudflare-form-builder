import { json, notFound, readJson, now } from '../../../../../lib/http.js';
import { validateDefinition } from '../../../../../lib/validate.js';
import { loadOwned } from '../../../../../lib/owned.js';
import { takeRate } from '../../../../../lib/demo.js';

export async function onRequestGet({ env, params, data }) {
  const row = await loadOwned(env, data, params.id);
  if (!row) return notFound();
  return json({
    id: row.id,
    draft: JSON.parse(row.draft_json),
    published: row.published_json ? JSON.parse(row.published_json) : null,
    published_at: row.published_at,
  });
}

// 下書きの保存
export async function onRequestPut({ env, params, request, data }) {
  const row = await loadOwned(env, data, params.id, 'id');
  if (!row) return notFound();
  if (!(await takeRate(env, request, 'write'))) return json({ errors: ['保存が続いたため、少し時間をおいてください'] }, 429);
  let body;
  try { body = await readJson(request); } catch { return json({ errors: ['送信内容が読めません'] }, 400); }
  const r = validateDefinition(body);
  if (!r.ok) return json({ errors: r.errors }, 400);
  await env.DB.prepare('UPDATE forms SET draft_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
    .bind(JSON.stringify(r.value), now(), row.id, data.owner).run();
  return json({ ok: true });
}
