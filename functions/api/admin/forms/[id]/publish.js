import { json, notFound, now } from '../../../../../lib/http.js';
import { validateDefinition } from '../../../../../lib/validate.js';
import { loadOwned } from '../../../../../lib/owned.js';
import { takeRate } from '../../../../../lib/demo.js';

// 下書きを厳しめに検証してから公開版として写す
export async function onRequestPost({ env, params, data, request }) {
  const row = await loadOwned(env, data, params.id, 'id, draft_json');
  if (!row) return notFound();
  if (!(await takeRate(env, request, 'write'))) return json({ errors: ['操作が続いたため、少し時間をおいてください'] }, 429);
  const r = validateDefinition(JSON.parse(row.draft_json), { strict: true });
  if (!r.ok) return json({ errors: r.errors }, 400);
  const t = now();
  await env.DB.prepare('UPDATE forms SET published_json = ?, published_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
    .bind(JSON.stringify(r.value), t, t, row.id, data.owner).run();
  return json({ ok: true, url: `/f/${row.id}`, published: r.value, published_at: t });
}
