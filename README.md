# turtle-soup-web

水平思考クイズ（ウミガメのスープ）の静的Webサイト（GitHub Pages）と、判定APIプロキシ（Cloudflare Workers + `gemini-decision-2`）です。

## 構成

- `frontend/`: Vite + TypeScript（フレームワークなし）の静的フロントエンド
- `worker/`: Cloudflare Workers 判定プロキシ（APIキー・真相・プロンプトを隔離）

## 開発・ビルド

### フロントエンド

```bash
cd frontend
npm install

# UIモック確認（API不要）
VITE_USE_MOCK=true npm run dev

# 本番ビルド（GitHub Pages サブパス配信）
VITE_API_BASE=[https://turtle-soup-judge-proxy.yuu625581.workers.dev](https://turtle-soup-judge-proxy.yuu625581.workers.dev) VITE_BASE=/turtle-soup-web/ npm run build

## 問題データ管理

- 公開用（問題文・難易度・ID）: `frontend/src/data/questions.json`（`frontend/src/data/puzzles.ts` 経由で読み込み）
- 判定・真相用: `worker/src/questions.secret.json`（`worker/src/puzzles-secret.ts` 経由で読み込み）

### 問題追加時の手順

1. `frontend/src/data/questions.json` と `worker/src/questions.secret.json` の両方に同一の `id` で追加する。
2. `worker/` で `npx wrangler deploy` を実行し、Workers 側の判定・真相データを更新する。
3. 公開リポジトリで真相を隠したい場合は、`worker/src/questions.secret.json` を `.gitignore` に追加して管理対象から外し、KV / R2 等へ移す。
