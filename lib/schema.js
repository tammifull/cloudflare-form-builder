// schema.sql と同じ内容。ローカルや新しい D1 で最初の1回だけテーブルを作る（IF NOT EXISTS なので何度流しても同じ）。
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS forms ( id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, draft_json TEXT NOT NULL, published_json TEXT, published_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS idx_forms_owner ON forms(owner_id, updated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_forms_created ON forms(created_at)`,
  `CREATE TABLE IF NOT EXISTS responses ( id INTEGER PRIMARY KEY AUTOINCREMENT, form_id TEXT NOT NULL REFERENCES forms(id), answers_json TEXT NOT NULL, created_at TEXT NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS idx_responses_form ON responses(form_id, id)`,
  `CREATE TABLE IF NOT EXISTS rate_events ( key TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS idx_rate ON rate_events(key, kind, at)`,
  `CREATE TABLE IF NOT EXISTS settings ( name TEXT PRIMARY KEY, value TEXT NOT NULL )`,
];

let ready = null;
export function ensureSchema(db) {
  ready ??= db.batch(STATEMENTS.map((s) => db.prepare(s))).catch((e) => { ready = null; throw e; });
  return ready;
}
