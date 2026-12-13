## abr-paint バッチ1 設計: プロジェクト保存・PNG 書き出し・カラーパレット

日付: 2026-08-10
前提: MVP（0694508）実装済み。IndexedDB 自動保存・PSD 入出力・ABR 読み込みは既存。

## スコープ

対象:
  プロジェクトファイル保存・読み込み（.abrpaint）
  PNG 書き出し
  登録式カラーパレット（スウォッチ）

対象にしない:
  レイヤー D&D・ブレンドモード・マスク・色調補正・定規・投げ縄・写真取り込み・プリセット（バッチ2以降）

## UI 共通ルール

- 絵文字は使用禁止。アイコンが必要な箇所はインライン SVG で記述する

## 1. プロジェクトファイル保存（.abrpaint）

### 形式

JSON 1ファイル。拡張子 `.abrpaint`。

```json
{
  "format": "abrpaint",
  "version": 1,
  "width": 1600,
  "height": 1200,
  "activeIndex": 1,
  "layers": [
    { "name": "用紙", "opacity": 1, "visible": true, "png": "<base64>" }
  ]
}
```

- `png` はレイヤーキャンバスの PNG を base64 化した文字列（data URL 接頭辞なし）
- 独自形式とする理由: 往復の完全一致保証、将来のアプリ固有情報（パレット等）の埋め込み余地

### 動作

- TopBar「プロジェクト保存」: 現ドキュメントを直列化しダウンロード（`artwork.abrpaint`）
- TopBar「プロジェクトを開く」: file input（accept=".abrpaint"）→ 解析 → `setDocument` ＋履歴クリア
- エラー処理: `format` 不一致・`version` 未対応・JSON 破損・PNG 復元失敗は alert 表示のみで現ドキュメントを変更しない（fail-closed）

### モジュール

- `src/project/file.ts`（新規）: 直列化・復元のロジック。UI 非依存
  - `serializeProject(width, height, layers, activeIndex): Promise<Blob>`
  - `deserializeProject(text): Promise<RestoredProject>`（persistence.ts の `RestoredProject` を再利用）
  - 純粋な検証部（JSON 構造チェック）は canvas 非依存の関数に分離し vitest（node 環境）でテストする

## 2. PNG 書き出し

- TopBar「PNG 書き出し」: 表示中レイヤーを opacity 適用で上から順に合成 → `artwork.png` をダウンロード
- 合成手順は renderer と同じ（`globalAlpha = layer.opacity` で `drawImage`）。非表示レイヤーは含めない
- 背景は透過のまま（用紙レイヤーが白を担うため追加処理なし）
- 実装先: `src/psd/io.ts` と同列の責務として `src/project/file.ts` に `compositePng(width, height, layers): Promise<Blob>` を置く

## 3. 登録式カラーパレット

### UI（ColorPanel 下部）

- スウォッチグリッド（既存 brush-list と同様の CSS グリッド）
- 追加ボタン: 現在色を末尾に登録。アイコンはインライン SVG のプラス記号
- スウォッチクリック: その色を現在色に設定
- スウォッチ右クリック: そのスウォッチを削除（contextmenu、確認なし）
- 上限 64 色。上限到達時は追加ボタンを無効化

### データ

- store に `palette: string[]`（hex 文字列）と `setPalette(palette)` を追加
- persistence.ts に `palette` キーを追加（`savePalette` / `loadPalette`）。変更のたびに保存、起動時に復元
- 同色の重複登録は許容する（意図的に並べる使い方があるため）

## テスト

- `tests/project.test.ts`: プロジェクトファイルの構造検証（正常 JSON の受理、format/version 不一致・欠損フィールドの拒否）
- canvas 依存部（PNG 合成・base64 復元）は node 環境で実行不可のため手動確認とする

## 手動確認項目

- 保存 → 開くでレイヤー名・不透明度・表示状態・描画内容・アクティブレイヤーが一致する
- PNG 書き出しの見た目がキャンバス表示と一致する
- パレット登録・選択・削除がリロード後も保持される
