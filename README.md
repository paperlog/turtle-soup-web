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
