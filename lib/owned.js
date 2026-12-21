import { validFormId } from './http.js';

// 持ち主が一致するフォームだけを返す。違えば null（＝404 として扱う）
export async function loadOwned(env, data, id, cols = '*') {
  if (!validFormId(id)) return null;
  return env.DB.prepare(`SELECT ${cols} FROM forms WHERE id = ? AND owner_id = ?`).bind(id, data.owner).first();
}
