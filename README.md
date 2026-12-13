# illust

Tauri v2 製のイラスト・マンガ制作アプリ。[abr-paint](https://github.com/Ubik0914/abr-paint) の描画エンジンと画面を土台にする。
対応の優先順は Linux → Windows → macOS → Android → iOS。

- 入手: https://github.com/Ubik0914/illust-releases/releases/latest
- 仕様: [docs/spec.md](docs/spec.md)
- 段階と作業: このリポジトリの Milestones / Issues

## 開発

```sh
npm install
npm run tauri dev   # アプリ
npm test
```

アプリ固有の処理は `src/platform/` と `src-tauri/` にある。
WebView ではリンクからのダウンロードができず、`window.confirm` は Promise を返すので、
保存は `saveFile` を使い、確認は必ず `await` する。

## リリース

```sh
npm version 0.x.y --no-git-tag-version   # コミットする
git tag v0.x.y && git push origin main v0.x.y
scripts/publish-release.sh v0.x.y        # シークレット RELEASES_TOKEN がない場合のみ
```

更新の署名鍵は `~/.tauri/illust.key` と Actions シークレット `TAURI_SIGNING_PRIVATE_KEY`。
鍵を失うと、インストール済みのアプリに更新を届けられなくなる。
