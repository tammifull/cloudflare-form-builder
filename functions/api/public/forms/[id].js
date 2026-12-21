// 公開側 API。公開済みの定義だけを返し、送信はここで検証してから保存する。
import { json, notFound, readJson, now, validFormId } from '../../../../lib/http.js';
import { validateAnswers } from '../../../../lib/validate.js';
import { DEMO, takeRate } from '../../../../lib/demo.js';

async function loadPublished(env, id) {
  if (!validFormId(id)) return null;
  const row = await env.DB.prepare('SELECT published_json FROM forms WHERE id = ? AND published_json IS NOT NULL')
    .bind(id).first();
  return row ? JSON.parse(row.published_json) : null;
}

export async function onRequestGet({ env, params }) {
  const def = await loadPublished(env, params.id);
  if (!def) return notFound();
  return json({ definition: def });
}

export async function onRequestPost({ env, params, request }) {
  const def = await loadPublished(env, params.id);
  if (!def) return notFound();
  let body;
  try { body = await readJson(request, 100_000); } catch { return json({ errors: { _form: '送信内容が読めません' } }, 400); }
  const r = validateAnswers(def, body && body.answers);
  if (!r.ok) return json({ errors: r.errors }, 400);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM responses WHERE form_id = ?').bind(params.id).first();
  if (count.n >= DEMO.responsesPerForm) return json({ errors: { _form: 'このデモフォームは回答数の上限に達しました。' } }, 429);
  if (!(await takeRate(env, request, 'submit'))) return json({ errors: { _form: '送信が続いたため、少し時間をおいてからお試しください。' } }, 429);
  await env.DB.prepare('INSERT INTO responses (form_id, answers_json, created_at) VALUES (?, ?, ?)')
    .bind(params.id, JSON.stringify(r.value), now()).run();
  return json({ ok: true }, 201);
}
