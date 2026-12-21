import { el, renderForm, TYPE_INFO } from './render.js';

const formId = new URLSearchParams(location.search).get('id');
const api = `/api/admin/forms/${encodeURIComponent(formId || '')}`;

const $ = (s) => document.querySelector(s);
const state = { def: null, published: null, publishedAt: null };

const titleInput = $('#title');
const descInput = $('#description');
const fieldList = $('#fields');
const previewBox = $('#preview');
const saveStatus = $('#save-status');
const publishBox = $('#publish-box');
const errorBox = $('#errors');

function fieldId() {
  return 'f_' + Math.random().toString(36).slice(2, 10);
}

function newField(type) {
  const f = { id: fieldId(), type, label: '', required: false };
  if (type === 'radio' || type === 'select' || type === 'checkbox') f.options = ['選択肢1', '選択肢2'];
  return f;
}

// ---------- 保存 ----------
let saveTimer = null;
let saving = Promise.resolve();

function scheduleSave() {
  saveStatus.textContent = '保存待ち…';
  saveStatus.dataset.state = 'pending';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 600);
  renderPublishBox();
}

function saveNow() {
  clearTimeout(saveTimer);
  saving = saving.then(async () => {
    const res = await fetch(api, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(state.def),
    });
    if (res.ok) {
      saveStatus.textContent = '保存しました';
      saveStatus.dataset.state = 'saved';
    } else {
      const body = await res.json().catch(() => ({}));
      saveStatus.textContent = '保存できませんでした';
      saveStatus.dataset.state = 'error';
      showErrors(body.errors || ['保存に失敗しました']);
    }
  });
  return saving;
}

function showErrors(list) {
  errorBox.replaceChildren();
  if (!list || !list.length) { errorBox.hidden = true; return; }
  errorBox.hidden = false;
  errorBox.append(el('p', { class: 'errors-head', text: '公開する前に直してください' }),
    el('ul', {}, list.map((m) => el('li', { text: m }))));
}

// ---------- 公開 ----------
function isDirty() {
  if (!state.published) return true;
  return JSON.stringify(normalize(state.def)) !== JSON.stringify(state.published);
}

function normalize(def) {
  // サーバーの公開版と比べるため、同じ整え方をする
  return {
    title: def.title.trim(),
    description: def.description.trim(),
    fields: def.fields.map((f) => {
      const o = { id: f.id, type: f.type, label: f.label.trim(), required: !!f.required };
      if (f.options) o.options = f.options.map((s) => s.trim()).filter(Boolean);
      return o;
    }),
  };
}

function renderPublishBox() {
  publishBox.replaceChildren();
  if (!state.published) {
    publishBox.append(el('p', { class: 'muted', text: 'まだ公開していません。できあがったら「公開する」を押してください。' }));
    return;
  }
  const url = new URL(`/f/${formId}`, location.origin).href;
  const urlInput = el('input', { class: 'url-input', readonly: true, value: url, id: 'public-url', 'aria-label': '公開URL' });
  publishBox.append(
    el('p', { class: 'publish-label', text: '公開中のURL（このURLを回答者に送ります）' }),
    el('div', { class: 'url-row' },
      urlInput,
      el('button', { type: 'button', class: 'btn', text: 'コピー', onclick: async (e) => {
        try { await navigator.clipboard.writeText(url); e.target.textContent = 'コピーしました'; }
        catch { urlInput.select(); }
      } }),
      el('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener', text: '開く' })),
  );
  if (isDirty()) {
    publishBox.append(el('p', { class: 'warn', text: '公開後に変更があります。回答者に見せるには、もう一度「公開する」を押してください。' }));
  }
}

async function publish() {
  await saveNow();
  const res = await fetch(`${api}/publish`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { showErrors(body.errors || ['公開できませんでした']); return; }
  showErrors([]);
  state.published = body.published;
  state.publishedAt = body.published_at;
  renderPublishBox();
  $('#publish-toast').hidden = false;
  setTimeout(() => { $('#publish-toast').hidden = true; }, 2500);
}

// ---------- 項目の編集 ----------
let dragIndex = null;

function move(from, to) {
  if (to < 0 || to >= state.def.fields.length || from === to) return;
  const [f] = state.def.fields.splice(from, 1);
  state.def.fields.splice(to, 0, f);
  renderAll();
  scheduleSave();
}

function fieldCard(f, index) {
  const info = TYPE_INFO[f.type];
  const card = el('li', { class: 'card', 'data-index': String(index), 'data-field-id': f.id });

  const handle = el('span', { class: 'handle', title: 'ドラッグで並べ替え', 'aria-hidden': 'true', text: '⋮⋮' });
  handle.addEventListener('mousedown', () => { card.draggable = true; });
  card.addEventListener('dragstart', (e) => {
    dragIndex = index;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  });
  card.addEventListener('dragend', () => { card.draggable = false; card.classList.remove('dragging'); });
  card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drop-target'); });
  card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
  card.addEventListener('drop', (e) => {
    e.preventDefault();
    card.classList.remove('drop-target');
    if (dragIndex !== null) move(dragIndex, index);
    dragIndex = null;
  });

  const typeSelect = el('select', { class: 'type-select', 'aria-label': '項目の種類' },
    Object.entries(TYPE_INFO).map(([k, v]) => el('option', { value: k, text: `${v.icon} ${v.name}`, selected: k === f.type })));
  typeSelect.addEventListener('change', () => {
    f.type = typeSelect.value;
    if (['radio', 'select', 'checkbox'].includes(f.type)) { if (!f.options) f.options = ['選択肢1', '選択肢2']; }
    else delete f.options;
    renderAll();
    scheduleSave();
  });

  const label = el('input', { class: 'label-input', type: 'text', value: f.label, placeholder: '項目名（例：お名前）', maxlength: '200', 'aria-label': '項目名' });
  label.addEventListener('input', () => { f.label = label.value; renderPreview(); scheduleSave(); });

  const req = el('input', { type: 'checkbox', checked: f.required });
  req.addEventListener('change', () => { f.required = req.checked; renderPreview(); scheduleSave(); });

  const head = el('div', { class: 'card-head' },
    handle,
    el('span', { class: 'card-num', text: `${index + 1}` }),
    typeSelect,
    el('div', { class: 'card-tools' },
      el('button', { type: 'button', class: 'icon-btn', title: '上へ', 'aria-label': '上へ', text: '↑', disabled: index === 0, onclick: () => move(index, index - 1) }),
      el('button', { type: 'button', class: 'icon-btn', title: '下へ', 'aria-label': '下へ', text: '↓', disabled: index === state.def.fields.length - 1, onclick: () => move(index, index + 1) }),
      el('button', { type: 'button', class: 'icon-btn danger', title: 'この項目を消す', 'aria-label': 'この項目を消す', text: '✕', onclick: () => {
        if (!confirm(`「${f.label || 'この項目'}」を消しますか？`)) return;
        state.def.fields.splice(index, 1); renderAll(); scheduleSave();
      } })));

  card.append(head, label, el('label', { class: 'req-toggle' }, req, el('span', { text: '必須にする（空のままでは送れない）' })));

  if (f.options) {
    const list = el('ul', { class: 'options' });
    f.options.forEach((o, i) => {
      const input = el('input', { type: 'text', value: o, placeholder: `選択肢${i + 1}`, maxlength: '100', 'aria-label': `選択肢${i + 1}` });
      input.addEventListener('input', () => { f.options[i] = input.value; renderPreview(); scheduleSave(); });
      list.append(el('li', {},
        el('span', { class: 'opt-mark', text: f.type === 'checkbox' ? '☐' : f.type === 'radio' ? '○' : `${i + 1}.` }),
        input,
        el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'この選択肢を消す', title: 'この選択肢を消す', text: '✕', disabled: f.options.length <= 1, onclick: () => {
          f.options.splice(i, 1); renderAll(); scheduleSave();
        } })));
    });
    card.append(list, el('button', { type: 'button', class: 'link-btn add-option', text: '＋ 選択肢を追加', onclick: () => {
      f.options.push(`選択肢${f.options.length + 1}`); renderAll(); scheduleSave();
      const inputs = fieldList.querySelectorAll(`[data-field-id="${f.id}"] .options input`);
      inputs[inputs.length - 1]?.select();
    } }));
  }
  return card;
}

function renderFields() {
  fieldList.replaceChildren(...state.def.fields.map(fieldCard));
  $('#empty-hint').hidden = state.def.fields.length > 0;
}

function renderPreview() {
  renderForm(previewBox, state.def, { preview: true });
}

function renderAll() {
  renderFields();
  renderPreview();
}

// ---------- 追加メニュー ----------
function buildAddMenu() {
  const menu = $('#add-menu');
  for (const [type, info] of Object.entries(TYPE_INFO)) {
    menu.append(el('button', { type: 'button', class: 'add-item', 'data-type': type, onclick: () => {
      state.def.fields.push(newField(type));
      menu.hidden = true;
      renderAll();
      scheduleSave();
      const cards = fieldList.querySelectorAll('.card');
      const last = cards[cards.length - 1];
      last.scrollIntoView({ behavior: 'smooth', block: 'center' });
      last.querySelector('.label-input').focus();
    } }, el('span', { class: 'add-icon', text: info.icon }),
      el('span', { class: 'add-text' }, el('strong', { text: info.name }), el('small', { text: info.hint }))));
  }
  $('#add-btn').addEventListener('click', () => { menu.hidden = !menu.hidden; });
}

async function init() {
  if (!formId) { location.href = '/admin/'; return; }
  const res = await fetch(api);
  if (!res.ok) { document.body.replaceChildren(el('p', { class: 'page-msg', text: 'フォームが見つかりません。' })); return; }
  const data = await res.json();
  state.def = data.draft;
  state.published = data.published;
  state.publishedAt = data.published_at;

  titleInput.value = state.def.title;
  descInput.value = state.def.description;
  titleInput.addEventListener('input', () => { state.def.title = titleInput.value; renderPreview(); scheduleSave(); });
  descInput.addEventListener('input', () => { state.def.description = descInput.value; renderPreview(); scheduleSave(); });
  $('#publish-btn').addEventListener('click', publish);
  $('#responses-link').href = `/admin/responses?id=${encodeURIComponent(formId)}`;
  buildAddMenu();
  renderAll();
  renderPublishBox();
  saveStatus.textContent = '保存済み';
  saveStatus.dataset.state = 'saved';
  // 読み込み前に打った文字が上書きされないよう、読み終わってから画面を出す
  $('#editor-main').hidden = false;
}

init();
