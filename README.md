# Tact — 高速・高機能タスク管理 Web アプリ

ランタイム依存ゼロ・gzip 約 23 kB の超軽量設計で、即座に応答するモダンなタスク管理アプリです。

## 主な機能

- **マルチビュー**：リスト / カンバンボード（ドラッグ＆ドロップ対応）/ 月間カレンダー
- **スマートクイック追加**：`!1`〜`!4`（優先度）、`#タグ`、`今日` / `明日` / `明後日` を入力と同時に自動解析
- **コマンドパレット (`⌘/Ctrl + K`)**：タスク検索・ビュー切替・テーマ切替・新規作成をキーボードだけで完結
- **詳細スライドドロワー**：ステータス / 優先度 / プロジェクト / 期日 / 見積時間 / タグ / メモ / サブタスク進捗
- **内蔵フォーカス（ポモドーロ）タイマー**：タスクごとに集中タイマーを起動・一時停止・リセット
- **キーボードショートカット**：`J`/`K` 移動、`Space` 完了、`Enter` 詳細、`N` 新規、`/` 検索、`1`/`2`/`3` ビュー切替、`⌘/Ctrl+Z` 元に戻す、`?` ヘルプ
- **ライト / ダークテーマ切替**
- **完全ローカル永続化 & バックアップ**：`localStorage` 自動保存 + JSON エクスポート / インポート

## 開発・ビルド

```bash
npm install
npm run dev
npm run build
```

## GitHub Pages 自動デプロイ

`main` ブランチへ push すると、`.github/workflows/deploy.yml` によって自動でビルド＆公開されます。

- 公開URL: `https://gasmasterjp2026.github.io/tact-task-app/`
- 設定: リポジトリの **Settings → Pages → Source** を **GitHub Actions** に設定

## Cloudflare Pages デプロイ設定（任意）

- **Framework preset**: Vite
- **Build command**: `npm run build`
- **Build output directory**: `dist`
