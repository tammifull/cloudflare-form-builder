CREATE TABLE IF NOT EXISTS forms (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,            -- 作った人のブラウザ cookie（デモの砂場）
  draft_json TEXT NOT NULL,
  published_json TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_forms_owner ON forms(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_forms_created ON forms(created_at);

CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id TEXT NOT NULL REFERENCES forms(id),
  answers_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_responses_form ON responses(form_id, id);

-- レート制限用（IP はハッシュにして保存）
CREATE TABLE IF NOT EXISTS rate_events (
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate ON rate_events(key, kind, at);

-- RATE_SALT が未設定のときに使うソルト（初回にランダムに作って保存する）
CREATE TABLE IF NOT EXISTS settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
