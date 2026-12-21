// フォーム定義を DOM に描く。編集画面のプレビューと公開フォームで共用。
// 利用者が入れた文字は必ず textContent / value / 属性として入れる（innerHTML は使わない）。

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const TYPE_INFO = {
  text: { name: '1行の文字', hint: '名前・メールなど短い答え', icon: '―' },
  textarea: { name: '複数行の文字', hint: 'ご意見・ご要望など長い答え', icon: '≡' },
  radio: { name: '1つだけ選ぶ（ボタン）', hint: '選択肢を並べて1つ選んでもらう', icon: '◉' },
  select: { name: '1つだけ選ぶ（プルダウン）', hint: '選択肢が多いときに', icon: '▾' },
  checkbox: { name: 'いくつでも選ぶ（チェック）', hint: '当てはまるものを全部選んでもらう', icon: '☑' },
};

// def を container に描く。戻り値の collect() で回答を集め、showErrors() でエラーを出す。
export function renderForm(container, def, { preview = false } = {}) {
  container.replaceChildren();
  const uid = Math.random().toString(36).slice(2, 8);
  container.append(el('h1', { class: 'f-title', text: def.title || '（タイトル未入力）' }));
  if (def.description) container.append(el('p', { class: 'f-desc', text: def.description }));

  const errorNodes = {};
  const getters = {};

  if (!def.fields.length) {
    container.append(el('p', { class: 'f-empty', text: '項目がまだありません。左の「＋ 項目を追加」から足してください。' }));
  }

  for (const f of def.fields) {
    const inputId = `${uid}-${f.id}`;
    const wrap = el('div', { class: 'f-field', 'data-field': f.id });
    const labelText = [f.label || '（項目名未入力）'];
    const labelChildren = [el('span', { text: labelText[0] })];
    if (f.required) labelChildren.push(el('span', { class: 'f-req', text: '必須' }));

    const err = el('p', { class: 'f-error', role: 'alert' });
    errorNodes[f.id] = err;

    if (f.type === 'text' || f.type === 'textarea') {
      wrap.append(el('label', { class: 'f-label', for: inputId }, labelChildren));
      const input = f.type === 'text'
        ? el('input', { type: 'text', id: inputId, name: f.id, class: 'f-input', maxlength: '500' })
        : el('textarea', { id: inputId, name: f.id, class: 'f-input', rows: '4', maxlength: '5000' });
      wrap.append(input);
      getters[f.id] = () => input.value;
    } else if (f.type === 'select') {
      wrap.append(el('label', { class: 'f-label', for: inputId }, labelChildren));
      const select = el('select', { id: inputId, name: f.id, class: 'f-input' },
        el('option', { value: '', text: '選んでください' }),
        f.options.map((o) => el('option', { value: o, text: o })));
      wrap.append(select);
      getters[f.id] = () => select.value;
    } else {
      const multi = f.type === 'checkbox';
      const fs = el('fieldset', { class: 'f-group' }, el('legend', { class: 'f-label' }, labelChildren));
      const inputs = f.options.map((o, i) => {
        const input = el('input', { type: multi ? 'checkbox' : 'radio', name: `${uid}-${f.id}`, value: o, id: `${inputId}-${i}` });
        fs.append(el('label', { class: 'f-choice', for: `${inputId}-${i}` }, input, el('span', { text: o || '（空の選択肢）' })));
        return input;
      });
      wrap.append(fs);
      getters[f.id] = multi
        ? () => inputs.filter((i) => i.checked).map((i) => i.value)
        : () => (inputs.find((i) => i.checked) || { value: '' }).value;
    }
    wrap.append(err);
    container.append(wrap);
  }

  if (preview) {
    container.append(el('button', { type: 'button', class: 'btn btn-primary f-submit', disabled: true, text: '送信する' }));
  }

  return {
    collect() {
      const out = {};
      for (const [id, get] of Object.entries(getters)) out[id] = get();
      return out;
    },
    showErrors(errors = {}) {
      for (const [id, node] of Object.entries(errorNodes)) {
        node.textContent = errors[id] || '';
        node.closest('.f-field').classList.toggle('has-error', !!errors[id]);
      }
    },
  };
}
