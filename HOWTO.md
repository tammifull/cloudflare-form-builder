# Cloudflare Pages + Functions + D1 で「ノーコードのフォームづくり」を作る

エンジニアでない人が、Google フォームのように画面だけでフォームを作れて、回答を一覧・CSV で受け取れる仕組みを、Cloudflare Pages / Pages Functions / D1 だけで作った記録です。フロントは素の HTML/CSS/JS で、npm の依存は wrangler だけです。

- 編集画面: 「＋ 項目を追加」で種類を選び、項目名・必須・選択肢を入れる。ドラッグ（または ↑↓ ボタン）で並べ替え、右側にプレビュー。「公開する」で `/f/<id>` ができる
- 公開フォーム: D1 に保存した JSON 定義から描画する。送信は Functions が定義どおりに検証してから保存する
- 回答一覧: 表で見るほか、CSV（UTF-8 BOM 付き）でダウンロードできる

動作確認は wrangler 4.176.0（ローカル・本番とも）と Playwright（Python 版 1.58.0）で行いました。

---

## 1. 構成

```
            ┌──────────── Cloudflare Pages ─────────────────────────────┐
ブラウザ ──▶│ 静的ファイル public/                                       │
            │   /admin/            フォーム一覧（編集側）                 │
            │   /admin/edit        編集画面＋プレビュー                   │
            │   /admin/responses   回答一覧・CSV ボタン                   │
            │   /form              公開フォームの器（/f/<id> から返す）   │
            │                                                            │
            │ Pages Functions functions/                                 │
            │   /api/_middleware      全 API: 掃除・Origin 確認・noindex  │
            │   /api/admin/_middleware 編集 API: 持ち主の判定             │
            │   /api/admin/forms...   作成・保存・公開・回答・CSV          │
            │   /api/public/forms/:id 公開定義の取得・回答の送信          │
            │   /f/:id                器の HTML を返す                    │
            └───────────────┬────────────────────────────────────────────┘
                            │ binding: DB
                            ▼
                     D1（SQLite）: forms / responses / rate_events
```

境目はパスで切っています。**編集側は `/admin/*` と `/api/admin/*`、公開側は `/f/*` と `/api/public/*` だけ**です。本番ではこの編集側を Cloudflare Access で丸ごと守ります（6章）。

ファイル構成:

```
public/            静的ファイル
  admin/           index.html / edit.html / responses.html
  form.html        公開フォームの器
  js/render.js     定義 → DOM（プレビューと公開フォームで共用）
  js/editor.js     編集画面
  _headers         CSP・noindex など
  _redirects       / → /admin/
functions/         Pages Functions（ファイルの置き場所がそのまま URL になる）
lib/               検証・レート制限・掃除など（functions から import）
schema.sql         D1 のテーブル
wrangler.toml
tests/e2e.py       Playwright の通し確認
```

Pages Functions はファイルの置き場所がそのままルートになり、`[id].js` のように角かっこを付けたファイル名は動的なパラメータになります（`context.params.id` で取れる）。
出典: https://developers.cloudflare.com/pages/functions/routing/

`_middleware.js` は、置いたディレクトリ以下のリクエストに対して動きます。
出典: https://developers.cloudflare.com/pages/functions/middleware/

---

## 2. D1 のテーブル

```sql
CREATE TABLE IF NOT EXISTS forms (
  id TEXT PRIMARY KEY,               -- 推測されにくいランダム16文字
  owner_id TEXT NOT NULL,            -- 作った人（デモではブラウザの cookie）
  draft_json TEXT NOT NULL,          -- 編集中の定義
  published_json TEXT,               -- 公開中の定義（公開ボタンで draft を写す）
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_forms_owner ON forms(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_forms_created ON forms(created_at);

CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id TEXT NOT NULL REFERENCES forms(id),
  answers_json TEXT NOT NULL,        -- { 項目ID: 値 }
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
```

設計で決めたこと:

- **下書きと公開版を分ける。** 編集は `draft_json` に自動保存し、「公開する」を押したときだけ `published_json` に写します。回答者が見るのも、送信の検証に使うのも公開版だけです。編集途中の壊れた状態が回答者に見えることはありません
- **回答は項目名ではなく項目 ID で持つ。** 項目名を後から直しても、過去の回答とのつながりは切れません
- フォームの定義は1行の JSON に入れています。項目ごとにテーブルを分けるより読み書きが単純で、このくらいの規模なら困りません

---

## 3. フォーム定義の JSON

```json
{
  "title": "イベント参加申込",
  "description": "12月のイベントの参加申込です。",
  "fields": [
    { "id": "f_k2j9x0aa", "type": "text",     "label": "お名前",       "required": true },
    { "id": "f_p81mzq3b", "type": "textarea", "label": "ご質問",       "required": false },
    { "id": "f_c7u2v9dd", "type": "radio",    "label": "参加のしかた", "required": true,  "options": ["会場", "オンライン"] },
    { "id": "f_9wq0e1ff", "type": "select",   "label": "人数",         "required": false, "options": ["1人", "2人", "3人"] },
    { "id": "f_t5r4y3gg", "type": "checkbox", "label": "興味のある話題", "required": true, "options": ["料金", "使い方", "事例"] }
  ]
}
```

| type | 画面での名前 | 回答の型 |
|---|---|---|
| `text` | 1行の文字 | 文字列（500文字まで） |
| `textarea` | 複数行の文字 | 文字列（5000文字まで） |
| `radio` | 1つだけ選ぶ（ボタン） | 文字列（選択肢のどれか） |
| `select` | 1つだけ選ぶ（プルダウン） | 文字列（選択肢のどれか） |
| `checkbox` | いくつでも選ぶ（チェック） | 文字列の配列（選択肢の部分集合） |

送信の形は `{"answers": {"f_k2j9x0aa": "山田", "f_t5r4y3gg": ["料金", "事例"], ...}}` です。

---

## 4. Functions のエンドポイント

| メソッド・パス | ファイル | 役割 |
|---|---|---|
| (全 API) | `functions/api/_middleware.js` | テーブルの初回作成、24時間より古いデータの掃除、別オリジンからの書き込みを 403、`X-Robots-Tag: noindex` |
| (編集 API) | `functions/api/admin/_middleware.js` | 持ち主 ID を `context.data.owner` に入れる（デモでは cookie。本番では Access の利用者に置き換える） |
| `GET /api/admin/forms` | `functions/api/admin/forms/index.js` | 自分のフォーム一覧（回答数つき） |
| `POST /api/admin/forms` | 同上 | 新しいフォームを作る（数とレートに上限あり） |
| `GET /api/admin/forms/:id` | `functions/api/admin/forms/[id]/index.js` | 下書きと公開版を返す |
| `PUT /api/admin/forms/:id` | 同上 | 下書きを保存（定義を検証してから） |
| `POST /api/admin/forms/:id/publish` | `.../[id]/publish.js` | 下書きを厳しめに検証して公開版に写す |
| `GET /api/admin/forms/:id/responses` | `.../[id]/responses.js` | 回答一覧（JSON） |
| `GET /api/admin/forms/:id/export` | `.../[id]/export.js` | CSV ダウンロード |
| `GET /api/public/forms/:id` | `functions/api/public/forms/[id].js` | 公開版の定義だけを返す（未公開は 404） |
| `POST /api/public/forms/:id` | 同上 | 回答を検証して保存 |
| `GET /f/:id` | `functions/f/[id].js` | 器の HTML（`/form`）を `env.ASSETS.fetch` で返す |

編集 API はすべて `WHERE id = ? AND owner_id = ?` で引きます。持ち主が違えば「無い」と同じ 404 を返し、他人のフォームがあるかどうかも分からないようにしています。

`/f/:id` で返すのは中身の入っていない器の HTML だけです。サーバー側で利用者の文字を HTML に埋め込む場所を作らないためです（5章）。

---

## 5. 入力チェックと XSS・SQL の対策

### サーバー側の入力チェック（`lib/validate.js`）

ブラウザ側のチェックは使い勝手のためのもので、守りにはなりません。API は curl からでも叩けるので、**判定はすべてサーバーで、公開中の定義を正として行います**。このデモでは画面の入力欄に `required` を付けず、空欄のエラー表示もサーバーの返答をそのまま項目の下に出しています。判定する場所が1つで済み、画面とサーバーで基準がずれません。

回答を受けたときに見ること:

1. `answers` がオブジェクトであること
2. **定義にない項目 ID が来たら弾く**（勝手な列を保存させない）
3. 項目ごとに型を確かめる: 文字の項目は文字列、`checkbox` は配列
4. 必須の項目が空でないこと（前後の空白は除いて判定）
5. `radio` / `select` は値が**選択肢のどれかと完全一致**すること
6. `checkbox` は全要素が選択肢に含まれ、重複がないこと
7. 文字数の上限
8. 通ったら、**検証済みの値だけを組み立て直して**保存する（受け取った JSON をそのまま入れない）

エラーは `{ "errors": { "項目ID": "選択肢にない値です" } }` の形で 400 を返し、画面は項目ごとに表示します。

定義の保存にも同じ考え方の検証をかけています（type は5種類のどれか、項目 ID は `^[a-z0-9_]{1,32}$`、項目は50個まで、選択肢は50個まで、文字数の上限）。下書きの保存は作りかけを許してゆるく、公開のときは「項目名が空」「選択肢が0個」「選択肢の重複」も弾きます。

### XSS

- 利用者が入れた文字（タイトル・項目名・選択肢・回答）は、**`textContent`・`value`・属性**でしか DOM に入れません。`innerHTML` は1か所も使っていません
- 定義から DOM を組み立てる処理は `public/js/render.js` の1か所にまとめ、編集画面のプレビューと公開フォームで共用しています。守るべき場所が1つで済みます
- 追加の守りとして `_headers` で CSP を付けています（`script-src 'self'`、インラインスクリプトなし）

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  X-Robots-Tag: noindex, nofollow
```

確認では、タイトルを `イベント申込 <img src=x onerror=alert(1)>`、項目名を `<script>alert(1)</script>メモ`、回答を `<img src=x onerror=alert("xss")>こんにちは` にして、プレビュー・公開フォーム・回答一覧のどれでも文字のまま表示され、`img` 要素ができず alert も出ないことを Playwright で確かめました。

### CSV インジェクション

回答を Excel で開いたときに数式として動かないよう、`= + - @` タブ・CR で始まるセルの先頭に `'` を付けています。全セルをダブルクォートで囲み、中の `"` は `""` にします。Excel で文字化けしないよう UTF-8 BOM を付け、改行は CRLF です。

### SQL

すべて `env.DB.prepare('... WHERE id = ? AND owner_id = ?').bind(id, owner)` のプレースホルダで渡します。文字列の連結で SQL を作る場所はありません（列名リストだけは固定の文字列をコードから渡しています）。

### CSRF

編集 API の書き込みは JSON（`content-type: application/json`）で受けます。cookie は `SameSite=Lax; HttpOnly; Secure` にしています。さらに全 API の middleware で、`Origin` ヘッダーが自分のオリジンと違う書き込みは 403 にしています。

---

## 6. 本番では編集画面を Cloudflare Access で守る

このデモの編集画面にはログインがありません。取引先に実際に使ってもらうときは、Cloudflare Access（Zero Trust）のセルフホストアプリケーションを Pages のドメインの前に置き、次のパスを守ります。

- `<ドメイン>/admin/*`
- `<ドメイン>/api/admin/*`

公開側（`/f/*`・`/api/public/*`）は守らずに開けておきます。Access のセルフホストアプリケーションには、ドメインに加えてパスを指定でき、ワイルドカードも使えます（自分のゾーンのドメインを前提にした説明です。`*.pages.dev` のままパスを絞って置けるかは確かめていないので、独自ドメインを付けてから設定する想定です）。
出典: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/

Access を通ったリクエストには `Cf-Access-Jwt-Assertion` ヘッダーで JWT が付きます。Cloudflare のドキュメントは、この JWT の署名を公開鍵（`https://<チーム名>.cloudflareaccess.com/cdn-cgi/access/certs`）で確かめ、さらに `aud` が自分のアプリケーションの AUD タグと一致するかも確かめるよう求めています。
出典: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/

置き換えるのは `functions/api/admin/_middleware.js` だけです。cookie を読む代わりに JWT を検証し、その中の利用者（メールアドレスなど）を `context.data.owner` に入れれば、ほかの API は `owner_id` で絞り込んだまま動きます。

> この試作では Access の設定と JWT の検証はまだ実装していません。

---

## 7. 公開デモ用の守り（砂場・24時間削除・レート制限）

誰でも触れるデモとして出すために、次の守りを足しています。設定値は `lib/demo.js` にまとめてあります。

### 訪問者ごとの砂場

`functions/api/admin/_middleware.js` が、cookie `fb_owner` が無ければランダムな32文字を作って `Set-Cookie` します（`HttpOnly; SameSite=Lax; Max-Age=172800`、https のときは `Secure`）。この値を `owner_id` として保存・照合するので、**同じブラウザの人だけが、自分の作ったフォームを編集し、回答を見られます**。公開フォームの URL を知っている人は回答できますが、回答一覧は見られません。

```js
export async function onRequest(context) {
  let owner = readCookie(context.request);
  let fresh = false;
  if (!owner || !/^[a-z0-9]{32}$/.test(owner)) { owner = newId(32); fresh = true; }
  context.data.owner = owner;
  const res = await context.next();
  if (!fresh) return res;
  const out = new Response(res.body, res);
  const secure = new URL(context.request.url).protocol === 'https:' ? '; Secure' : '';
  out.headers.append('Set-Cookie', `fb_owner=${owner}; Path=/; HttpOnly; SameSite=Lax; Max-Age=172800${secure}`);
  return out;
}
```

### 24時間で自動削除

定期実行の仕組みは使わず、**API へのリクエストのたびに古い行を消す**形にしました。条件に合う行が無ければ何も消えません。

```js
export async function cleanup(db) {
  const cutoffIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  await db.batch([
    db.prepare('DELETE FROM responses WHERE created_at < ? OR form_id IN (SELECT id FROM forms WHERE created_at < ?)').bind(cutoffIso, cutoffIso),
    db.prepare('DELETE FROM forms WHERE created_at < ?').bind(cutoffIso),
    db.prepare('DELETE FROM rate_events WHERE at < ?').bind(Date.now() - 24 * 3600 * 1000),
  ]);
}
```

ローカルで、フォーム1件の `created_at` を2日前に書き換えてから API を1回呼び、フォームとその回答2件が消えることを確かめました。

### レート制限

IP（`CF-Connecting-IP`）をソルト付きで SHA-256 にかけたものをキーにして、D1 の `rate_events` に1行ずつ記録し、時間枠内の件数を数えます。

| 種類 | 上限 |
|---|---|
| フォームの作成 | 1 IP あたり 10件 / 1時間 |
| 回答の送信 | 1 IP あたり 20件 / 10分 |
| 保存・公開 | 1 IP あたり 600回 / 1時間 |
| 1人が持てるフォーム | 10個 |
| 1フォームの回答 | 200件 |

ローカルで作成 API を続けて呼び、1時間の作成数が10件に達したところから 429 が返ることを確かめました（それまでのテストで8件使っていたので、続けて呼んだ3回目から 429 になり、D1 の `rate_events` の create は10行でした）。

数えてから記録するまでの間に別のリクエストが割り込めるので、厳密な上限にはなりません。また、同じ会場のネットワークから大勢で触ると、IP が同じなので作成の上限にすぐ届きます。

### noindex

全ページの `<meta name="robots" content="noindex, nofollow">`、`_headers` と API の `X-Robots-Tag: noindex, nofollow`、`robots.txt` の `Disallow: /` を付けています。

### 画面の表示

全ページの上部に「デモ：作ったフォームと回答は24時間で消えます」の帯を出し、公開フォームには「デモ用のフォームです。個人情報は入れないでください。」と出しています。

---

## 8. ローカルで動かす

```sh
cd form-builder-demo   # このリポジトリ
npm install
npm run dev            # = wrangler pages dev --port 8788 --d1 DB
# → http://localhost:8788/admin/
```

テーブルは最初の API 呼び出しのときに `CREATE TABLE IF NOT EXISTS` で作られます（`lib/schema.js`）。ローカルの D1 は `.wrangler/state/` の SQLite ファイルです。

`--d1` を付けている理由: 手元の wrangler 4.176.0 では、`wrangler.toml` の `database_id` を仮の値（`00000000-0000-0000-0000-000000000000` と `local-form-builder-demo`）にしていたとき、`pages dev` の起動ログに D1 のバインディングが出ず、`env.DB` が `undefined` で API が 500 になりました。`--d1 DB` を付けると `env.DB (local-DB)` が出て動きました。あとで `wrangler d1 create` が返した本物の ID を入れてからは、`--d1` なしでも `env.DB (form-builder-demo)` が出ました（原因は突き止めていません）。アカウントが無くても動くよう、`npm run dev` は `--d1 DB` 付きにしています。`pages dev` に `--d1 <BINDING_NAME>=<DATABASE_ID>` で渡すやり方は公式ドキュメントに載っていて、設定ファイルと両方あるときはコマンドラインが優先されます。
出典: https://developers.cloudflare.com/pages/functions/bindings/

Pages は `/contact.html` を `/contact` にリダイレクトします。画面の中のリンクは `.html` なし（`/admin/edit?id=...`）で書いています。
出典: https://developers.cloudflare.com/pages/configuration/serving-pages/

### 通しの確認

```sh
pip install playwright
playwright install chromium
python3 tests/e2e.py http://localhost:8788 local
```

作る → ドラッグと ↑↓ で並べ替え → 公開 → 空のまま送る（必須3項目にサーバーのエラー）→ 正しく送る → API に直接おかしな値を送る（必須漏れ・選択肢外 3種・チェックに文字列・定義にない項目・文字数超過がすべて 400、保存件数は増えない）→ 回答一覧 → CSV（BOM・行数・数式の無効化）→ 別のブラウザからは 404 → 別オリジンの書き込みは 403 → noindex、の 27項目を確かめます。

---

## 9. デプロイ（wrangler）

```sh
npx wrangler login

# D1 を作る。表示された database_id を wrangler.toml の <YOUR_D1_DATABASE_ID> に入れる
# （手元のファイルに残したくなければ、.deploy.env に D1_DATABASE_ID=... と書いて scripts/deploy.sh を使う）
npx wrangler d1 create form-builder-demo

# テーブルを作る（API が初回に作るので省いてもよい）
npx wrangler d1 execute form-builder-demo --remote --file=schema.sql

# Pages のプロジェクトを作ってデプロイ
npx wrangler pages project create form-builder-demo --production-branch main
npx wrangler pages deploy --branch main
# または: ./scripts/deploy.sh（一時フォルダに写したコピーにだけ ID を差し込み、--branch main でデプロイする）
```

`wrangler.toml`:

```toml
name = "form-builder-demo"
pages_build_output_dir = "public"
compatibility_date = "2025-01-01"

[[d1_databases]]
binding = "DB"
database_name = "form-builder-demo"
database_id = "<YOUR_D1_DATABASE_ID>"   # wrangler d1 create が返した ID を入れる
```

`wrangler pages deploy` のときは `wrangler.toml` の D1 バインディングが効いて、本番で `env.DB` が使えました（デプロイ後に同じ 27項目の確認を本番 URL で流して全部通ったことで確かめています）。

レート制限のソルトは、環境変数 `RATE_SALT` を入れればそれを使います。無いときは、最初のリクエストでランダムな値を作って D1 の `settings` テーブルに置き、以後はそれを使います（ログに警告を出します）。コードに固定の既定値は持たせていません。本番では Pages のシークレットとして入れます。値は画面に出さずに直接渡します。

```sh
openssl rand -hex 32 | npx wrangler pages secret put RATE_SALT --project-name form-builder-demo
```

シークレットは次のデプロイから効きます。このデモの本番にも入れてあります。

---

## 10. 無料枠について

- Pages Functions へのリクエストは Workers Free プランの1日のリクエスト数（100,000）に含まれます。静的ファイルへのリクエストは無料・無制限です。
  出典: https://developers.cloudflare.com/pages/functions/pricing/
- D1 の Workers Free プランは、読み取り 500万行/日、書き込み 10万行/日、ストレージは合計 5GB です。
  出典: https://developers.cloudflare.com/d1/platform/pricing/
- D1 の Free プランでは、1データベースは 500MB まで、データベースは 10個までです。
  出典: https://developers.cloudflare.com/d1/platform/limits/

このデモは API を1回呼ぶたびに、掃除の DELETE とレート制限の COUNT を流します。リクエストが多い環境では、掃除を毎回ではなく間引いて流すほうが読み取り行数を節約できます。

---

## 11. 残っている課題

- Access の設定と JWT の検証（6章）はまだ入れていない
- 公開した後で項目を消すと、その項目の過去の回答は一覧と CSV に出なくなる（データは残っている）。版の管理を持つかどうかは決めていない
- 公開フォームのスパム対策は IP のレート制限だけ。Turnstile などのボット対策は入れていない
- 項目の種類は5つだけ（日付・数値・メール形式・ファイル添付・条件分岐はない）
- 回答が届いたときのメール通知はない
- スマホでのドラッグ並べ替えは確かめていない（↑↓ ボタンでは並べ替えられる）
