// フォーム定義と回答の検証。サーバー側（Functions）でだけ信用する。

export const TYPES = ['text', 'textarea', 'radio', 'select', 'checkbox'];
const CHOICE_TYPES = new Set(['radio', 'select', 'checkbox']);

export const LIMITS = {
  title: 100,
  description: 1000,
  label: 200,
  fields: 50,
  options: 50,
  option: 100,
  text: 500,
  textarea: 5000,
};

const FIELD_ID = /^[a-z0-9_]{1,32}$/;

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

// 編集画面から届いた定義を検証し、余計なキーを落とした形で返す。
// draft の保存では空の項目名も許す（作りかけのため）。公開時は strict=true。
export function validateDefinition(input, { strict = false } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: ['定義の形式が正しくありません'] };
  }
  const title = str(input.title);
  const description = str(input.description);
  if (title.length > LIMITS.title) errors.push(`タイトルは${LIMITS.title}文字以内にしてください`);
  if (description.length > LIMITS.description) errors.push(`説明は${LIMITS.description}文字以内にしてください`);
  if (strict && !title) errors.push('フォームのタイトルを入れてください');

  const rawFields = Array.isArray(input.fields) ? input.fields : null;
  if (!rawFields) return { ok: false, errors: ['項目の形式が正しくありません'] };
  if (rawFields.length > LIMITS.fields) errors.push(`項目は${LIMITS.fields}個までです`);
  if (strict && rawFields.length === 0) errors.push('項目を1つ以上追加してください');

  const seen = new Set();
  const fields = [];
  rawFields.slice(0, LIMITS.fields).forEach((f, i) => {
    const n = i + 1;
    if (!f || typeof f !== 'object') { errors.push(`${n}番目の項目の形式が正しくありません`); return; }
    const id = typeof f.id === 'string' ? f.id : '';
    if (!FIELD_ID.test(id) || seen.has(id)) { errors.push(`${n}番目の項目のIDが正しくありません`); return; }
    seen.add(id);
    if (!TYPES.includes(f.type)) { errors.push(`${n}番目の項目の種類が正しくありません`); return; }
    const label = str(f.label);
    if (label.length > LIMITS.label) errors.push(`${n}番目の項目名は${LIMITS.label}文字以内にしてください`);
    if (strict && !label) errors.push(`${n}番目の項目名を入れてください`);
    const field = { id, type: f.type, label, required: f.required === true };
    if (CHOICE_TYPES.has(f.type)) {
      const opts = (Array.isArray(f.options) ? f.options : []).map(str);
      if (opts.length > LIMITS.options) errors.push(`${n}番目の選択肢は${LIMITS.options}個までです`);
      if (opts.some((o) => o.length > LIMITS.option)) errors.push(`${n}番目の選択肢は1つ${LIMITS.option}文字以内にしてください`);
      const cleaned = strict ? opts.filter(Boolean) : opts;
      if (strict) {
        if (cleaned.length === 0) errors.push(`「${label || n + '番目'}」の選択肢を1つ以上入れてください`);
        if (new Set(cleaned).size !== cleaned.length) errors.push(`「${label || n + '番目'}」に同じ選択肢が重なっています`);
      }
      field.options = cleaned.slice(0, LIMITS.options);
    }
    fields.push(field);
  });

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { title, description, fields } };
}

// 公開中の定義に対して回答を検証する。errors は { 項目ID: メッセージ }。
export function validateAnswers(def, input) {
  const errors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: { _form: '送信内容の形式が正しくありません' } };
  }
  const known = new Set(def.fields.map((f) => f.id));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) errors._form = 'フォームにない項目が送られてきました';
  }
  const value = {};
  for (const f of def.fields) {
    const raw = input[f.id];
    if (f.type === 'checkbox') {
      if (raw !== undefined && !Array.isArray(raw)) { errors[f.id] = '形式が正しくありません'; continue; }
      const arr = raw || [];
      if (arr.some((v) => typeof v !== 'string' || !f.options.includes(v))) {
        errors[f.id] = '選択肢にない値です'; continue;
      }
      if (new Set(arr).size !== arr.length) { errors[f.id] = '同じ選択肢が重なっています'; continue; }
      if (f.required && arr.length === 0) { errors[f.id] = '1つ以上選んでください'; continue; }
      // 定義の並び順にそろえる
      value[f.id] = f.options.filter((o) => arr.includes(o));
      continue;
    }
    if (raw !== undefined && typeof raw !== 'string') { errors[f.id] = '形式が正しくありません'; continue; }
    const v = (raw || '').trim();
    if (!v) {
      if (f.required) errors[f.id] = f.type === 'radio' || f.type === 'select' ? '選んでください' : '入力してください';
      value[f.id] = '';
      continue;
    }
    if (f.type === 'radio' || f.type === 'select') {
      if (!f.options.includes(v)) { errors[f.id] = '選択肢にない値です'; continue; }
    } else {
      const max = f.type === 'text' ? LIMITS.text : LIMITS.textarea;
      if (v.length > max) { errors[f.id] = `${max}文字以内で入力してください`; continue; }
    }
    value[f.id] = v;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value };
}
