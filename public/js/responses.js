import { el } from './render.js';

const id = new URLSearchParams(location.search).get('id') || '';
const base = `/api/admin/forms/${encodeURIComponent(id)}`;

function fmt(iso) {
  return new Date(iso).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
}

async function init() {
  document.querySelector('#back-link').href = `/admin/edit?id=${encodeURIComponent(id)}`;
  document.querySelector('#csv-link').href = `${base}/export`;
  const res = await fetch(`${base}/responses`);
  if (!res.ok) { document.querySelector('#resp-title').textContent = 'フォームが見つかりません'; return; }
  const { definition, responses } = await res.json();
  document.querySelector('#resp-title').textContent = `回答一覧：${definition.title || '（無題）'}`;
  document.querySelector('#resp-count').textContent = `${responses.length}件の回答`;
  const table = document.querySelector('#resp-table');
  const head = el('thead', {}, el('tr', {}, el('th', { text: '送信日時' }), definition.fields.map((f) => el('th', { text: f.label }))));
  const body = el('tbody', {}, responses.map((r) => el('tr', {},
    el('td', { class: 'nowrap', text: fmt(r.created_at) }),
    definition.fields.map((f) => {
      const v = r.answers[f.id];
      return el('td', { text: Array.isArray(v) ? v.join('、') : (v ?? '') });
    }))));
  if (!responses.length) body.append(el('tr', {}, el('td', { colspan: String(definition.fields.length + 1), class: 'muted', text: 'まだ回答はありません。' })));
  table.replaceChildren(head, body);
}

init();
