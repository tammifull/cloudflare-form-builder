import { el } from './render.js';

function fmt(iso) {
  return new Date(iso).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
}

async function load() {
  const res = await fetch('/api/admin/forms');
  const { forms } = await res.json();
  const list = document.querySelector('#form-list');
  list.replaceChildren(...forms.map((f) => el('li', { class: 'form-row' },
    el('a', { class: 'form-row-title', href: `/admin/edit?id=${encodeURIComponent(f.id)}`, text: f.title || '（無題）' }),
    el('span', { class: f.published ? 'badge on' : 'badge', text: f.published ? '公開中' : '下書き' }),
    el('span', { class: 'muted', text: `回答 ${f.response_count}件 ・ ${fmt(f.expires_at)} に消えます` }),
    el('a', { class: 'btn btn-small', href: `/admin/responses?id=${encodeURIComponent(f.id)}`, text: '回答を見る' }))));
  document.querySelector('#list-empty').hidden = forms.length > 0;
}

document.querySelector('#new-form').addEventListener('click', async () => {
  const res = await fetch('/api/admin/forms', { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { alert(body.error || '作成できませんでした'); return; }
  const { id } = body;
  location.href = `/admin/edit?id=${encodeURIComponent(id)}`;
});

load();
