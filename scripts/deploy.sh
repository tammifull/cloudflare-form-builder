#!/usr/bin/env bash
# Deploy to Cloudflare Pages without writing the real D1 database_id into the tracked wrangler.toml.
#
#   echo 'D1_DATABASE_ID=<id from `wrangler d1 create`>' > .deploy.env   # .gitignore 済み
#   ./scripts/deploy.sh
#
# 手元の wrangler.toml は書き換えず、一時フォルダに必要なファイルを写して、そこで ID を差し込んでデプロイする。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -z "${D1_DATABASE_ID:-}" && -f .deploy.env ]]; then
  # shellcheck disable=SC1091
  source .deploy.env
fi
if [[ -z "${D1_DATABASE_ID:-}" ]]; then
  echo "D1_DATABASE_ID is not set (export it, or put D1_DATABASE_ID=... in .deploy.env)" >&2
  exit 1
fi
PROJECT="${PAGES_PROJECT:-form-builder-demo}"
BRANCH="${PAGES_BRANCH:-main}"

WRANGLER="$ROOT/node_modules/.bin/wrangler"
[[ -x "$WRANGLER" ]] || { echo "run npm install first" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp -R public functions lib package.json "$TMP/"
sed "s|<YOUR_D1_DATABASE_ID>|${D1_DATABASE_ID}|" wrangler.toml > "$TMP/wrangler.toml"
grep -q "<YOUR_D1_DATABASE_ID>" "$TMP/wrangler.toml" && { echo "placeholder not replaced" >&2; exit 1; }

cd "$TMP"
"$WRANGLER" pages deploy --project-name "$PROJECT" --branch "$BRANCH" --commit-dirty=true
