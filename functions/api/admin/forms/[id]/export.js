import { notFound } from '../../../../../lib/http.js';
import { loadOwned } from '../../../../../lib/owned.js';

// Excel で数式として動かないよう、先頭が = + - @ タブ CR のセルは ' を付ける
function cell(v) {
  let s = Array.isArray(v) ? v.join('、') : String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function jst(iso) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export async function onRequestGet({ env, params, data }) {
  const form = await loadOwned(env, data, params.id, 'id, draft_json, published_json');
  if (!form) return notFound();
  const def = JSON.parse(form.published_json || form.draft_json);
  const { results } = await env.DB.prepare(
    'SELECT answers_json, created_at FROM responses WHERE form_id = ? ORDER BY id ASC'
  ).bind(form.id).all();
  const lines = [['送信日時', ...def.fields.map((f) => f.label)].map(cell).join(',')];
  for (const r of results) {
    const a = JSON.parse(r.answers_json);
    lines.push([jst(r.created_at), ...def.fields.map((f) => a[f.id] ?? '')].map(cell).join(','));
  }
  const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="responses-${params.id}.csv"`,
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}
