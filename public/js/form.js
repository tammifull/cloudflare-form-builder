import { el, renderForm } from './render.js';

const id = location.pathname.split('/').filter(Boolean)[1] || '';
const api = `/api/public/forms/${encodeURIComponent(id)}`;
const form = document.querySelector('#form');

async function init() {
  const res = await fetch(api);
  if (!res.ok) {
    form.replaceChildren(el('h1', { text: 'このフォームは見つかりません' }), el('p', { class: 'muted', text: 'URLが正しいか、送り主にご確認ください。' }));
    return;
  }
  const { definition } = await res.json();
  document.title = definition.title || 'フォーム';
  const view = renderForm(form, definition);
  const formError = el('p', { class: 'f-error form-error', role: 'alert' });
  const submit = el('button', { type: 'submit', class: 'btn btn-primary f-submit', text: '送信する' });
  form.append(formError, submit);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true;
    submit.textContent = '送信中…';
    try {
      const r = await fetch(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers: view.collect() }),
      });
      if (r.ok) {
        form.hidden = true;
        document.querySelector('#done').hidden = false;
        window.scrollTo(0, 0);
        return;
      }
      const body = await r.json().catch(() => ({}));
      const errors = body.errors || {};
      view.showErrors(errors);
      formError.textContent = errors._form || '入力内容を確認してください。';
      form.querySelector('.has-error')?.scrollIntoView({ block: 'center' });
    } catch {
      formError.textContent = '通信に失敗しました。もう一度お試しください。';
    } finally {
      submit.disabled = false;
      submit.textContent = '送信する';
    }
  });
}

init();
