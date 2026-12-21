# cloudflare-form-builder

**Demo: https://form-builder-demo-4qg.pages.dev/admin/** — forms and responses in the demo are deleted after 24 hours.
（デモで作ったフォームと回答は24時間で削除されます）

A no-code form builder that runs only on Cloudflare Pages, Pages Functions and D1. Build a form in the browser (add fields, mark them required, reorder by drag and drop), publish it at `/f/<id>`, and view the responses as a table or download them as CSV. The front end is plain HTML/CSS/JS; the only npm dependency is wrangler. Submissions are validated on the server against the stored form definition. MIT licensed.

---

ノーコードのフォームづくり（試作）。Cloudflare Pages + Pages Functions + D1 で動く。

- 編集画面 `/admin/` … 「＋ 項目を追加」で種類を選び、項目名・必須・選択肢を入れ、ドラッグ（または ↑↓）で並べ替え。右にプレビュー。「公開する」で `/f/<id>` ができる
- 公開フォーム `/f/<id>` … D1 に保存した JSON 定義から描く。送信はサーバー側で定義どおりに入力チェックしてから保存
- 回答一覧 `/admin/responses?id=<id>` … 表で見る・CSV（UTF-8 BOM 付き、Excel で開ける）で落とす

作り方の詳しい説明は [HOWTO.md](HOWTO.md)。

## ローカルで動かす

```sh
npm install            # wrangler だけ
npm run dev            # = wrangler pages dev --port 8788 --d1 DB
open http://localhost:8788/admin/
```

テーブルは最初の API 呼び出しで自動で作られる（`lib/schema.js`。中身は `schema.sql` と同じ）。

> `database_id` が仮の値のとき、wrangler 4.176 の `pages dev` に D1 バインディングが渡らなかった（本物の ID を入れた後は渡った。原因は未確認）。
> アカウントが無くても動くよう `--d1 DB` を付けて起動している（`package.json` の `dev`）。

## デプロイ

```sh
npx wrangler login
npx wrangler d1 create form-builder-demo                 # 返ってきた database_id を控える
echo 'D1_DATABASE_ID=<控えた ID>' > .deploy.env           # .gitignore 済み
npx wrangler pages project create form-builder-demo --production-branch main
openssl rand -hex 32 | npx wrangler pages secret put RATE_SALT --project-name form-builder-demo
./scripts/deploy.sh
```

- `wrangler.toml` の `database_id` は `<YOUR_D1_DATABASE_ID>` のままにしてある。`wrangler d1 create` の結果を直接書き込んでもよいが、`scripts/deploy.sh` を使うと、一時フォルダに写したコピーにだけ ID を差し込んでデプロイするので、手元の `wrangler.toml` に本物の ID が残らない
- `RATE_SALT` はレート制限で IP をハッシュにするときのソルト。未設定でも動く（初回にランダムな値を作って D1 の `settings` テーブルに置き、ログに警告を出す）が、本番ではシークレットとして入れておく。シークレットは次のデプロイから効く

## 通しの確認（Playwright）

```sh
pip install playwright && playwright install chromium
python3 tests/e2e.py http://localhost:8788 local
```

作る→並べ替え→公開→空で送信（サーバーが必須漏れを返す）→回答→API に直接おかしな値（必須漏れ・選択肢外・未知の項目・文字数超過）→回答一覧→CSV→別ブラウザから見えないこと→別サイトの Origin を拒否→noindex、を順に確かめる。スクショは `shots/` に出る。

## 編集画面の保護

- **本番運用では Cloudflare Access を前に置く**。Access のアプリケーションとして `/admin/*` と `/api/admin/*` を守る。公開側は `/f/*` と `/api/public/*` だけ
- このリポジトリは公開デモ向けに、ブラウザごとのランダムな cookie を「持ち主」とする砂場にしてある（`functions/api/admin/_middleware.js`）。本番ではここを Access の利用者に置き換える
- デモ用の守り: 24時間で自動削除（リクエスト時に掃除）、IP ごとのレート制限（D1 で数える）、1人10フォーム・1フォーム200回答まで、項目50個・文字数の上限、noindex

## 構成

```
public/          静的ファイル（素の HTML/CSS/JS。依存なし）
  admin/         編集・一覧・回答一覧
  form.html      公開フォームの器（/f/<id> から返す）
  js/render.js   定義→DOM（プレビューと公開フォームで共用。innerHTML 不使用）
functions/       Pages Functions（API）
lib/             入力チェック・レート制限・掃除など
schema.sql       D1 のテーブル
scripts/deploy.sh  本物の D1 ID を手元のファイルに書かずにデプロイする
tests/e2e.py     通しの確認
```

## License

MIT（[LICENSE](LICENSE)）
