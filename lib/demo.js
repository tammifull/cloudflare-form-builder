// 公開デモ用の守り：24時間で消す・レート制限
export const DEMO = {
  ttlMs: 24 * 3600 * 1000,
  formsPerOwner: 10,
  responsesPerForm: 200,
  rate: {
    create: { max: 10, windowMs: 3600 * 1000 },     // フォーム作成 10件/時/IP
    submit: { max: 20, windowMs: 10 * 60 * 1000 },  // 回答送信 20件/10分/IP
    write: { max: 600, windowMs: 3600 * 1000 },      // 保存・公開など 600回/時/IP
  },
};

// 24時間より古いフォーム・回答・レート記録を消す（Pages には Cron が無いのでリクエスト時に行う）
export async function cleanup(db) {
  const cutoffIso = new Date(Date.now() - DEMO.ttlMs).toISOString();
  await db.batch([
    db.prepare('DELETE FROM responses WHERE created_at < ? OR form_id IN (SELECT id FROM forms WHERE created_at < ?)').bind(cutoffIso, cutoffIso),
    db.prepare('DELETE FROM forms WHERE created_at < ?').bind(cutoffIso),
    db.prepare('DELETE FROM rate_events WHERE at < ?').bind(Date.now() - DEMO.ttlMs),
  ]);
}

async function ipKey(request, salt) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// IP をハッシュにするときのソルト。
// 本番は環境変数（Pages のシークレット）RATE_SALT を使う。
// 無ければ、ランダムな値を1回だけ作って D1 の settings に置き、以後それを使う（全 isolate で同じ値になる）。
let fallbackSalt = null;
async function rateSalt(env) {
  if (env.RATE_SALT) return env.RATE_SALT;
  if (!fallbackSalt) {
    console.warn('RATE_SALT is not set; using a random salt stored in D1 (settings.rate_salt). Set it with `wrangler pages secret put RATE_SALT`.');
    const fresh = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.DB.prepare('INSERT OR IGNORE INTO settings (name, value) VALUES (?, ?)').bind('rate_salt', fresh).run();
    const row = await env.DB.prepare('SELECT value FROM settings WHERE name = ?').bind('rate_salt').first();
    fallbackSalt = row.value;
  }
  return fallbackSalt;
}

// 枠を超えていれば false。超えていなければ1件記録して true。
export async function takeRate(env, request, kind) {
  const rule = DEMO.rate[kind];
  const key = await ipKey(request, await rateSalt(env));
  const since = Date.now() - rule.windowMs;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_events WHERE key = ? AND kind = ? AND at >= ?')
    .bind(key, kind, since).first();
  if (row.n >= rule.max) return false;
  await env.DB.prepare('INSERT INTO rate_events (key, kind, at) VALUES (?, ?, ?)').bind(key, kind, Date.now()).run();
  return true;
}
