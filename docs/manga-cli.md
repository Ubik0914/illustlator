# manga コマンド

作品プロジェクト（漫画・イラストの複数ページ作品）を扱うコマンド。

描画そのものは既存のソフト（Krita など）に任せ、このコマンドは**構成・メタデータ・書き出し・検証**を受け持つ。原稿は Git LFS、構成とセリフは Git に置く。

## 使い方

```bash
npm run manga -- <コマンド> [指定...]
```

### コマンド

| コマンド | 内容 |
| --- | --- |
| `init <題名>` | 作品リポジトリのひな形を作る |
| `validate` | `project.yaml` / `pages.yaml` と原稿の有無を確かめる |
| `check` | 入稿できる形かを、印刷所プリセットに照らして確かめる |
| `printers` | 同梱の印刷所プリセットを一覧する |
| `export images` | ページを順に並べ、決めた名前で書き出す |
| `export pdf` | ページをまとめて PDF にする |
| `export epub` | 固定レイアウトの EPUB にする |
| `export webtoon` | 縦につないで、決めた高さで分けて書き出す |
| `pages <操作>` | ページ一覧を編集する（下記） |
| `story <操作>` | セリフ（`story.md`）を見る・書き換える（下記） |
| `kra info <file>` | Krita の原稿（`.kra`）の中身を見る（Krita は要りません） |
| `locks` | ページの占有（ロック）の様子を一覧する |
| `lock <ページid>` | ページを占有して、自分だけが直せるようにする |
| `unlock <ページid>` | 占有を手放す（`--force` で他人のものも外す） |

### `pages` の操作

| 操作 | 内容 |
| --- | --- |
| `pages list` | ページを順に並べて表示する |
| `pages summary` | ページ数と進み具合をまとめて表示する |
| `pages numbers` | ノンブル（通し番号）の割り当てを表示する |
| `pages add [id]` | ページを足す（`--at` で位置、`--spread` で見開き） |
| `pages remove <id>` | ページを一覧から外す（**原稿ファイルは残す**） |
| `pages duplicate <id> [新id]` | ページの設定を写して次の位置に足す |
| `pages move <id> <位置>` | ページを指定の位置へ移す |
| `pages spread <id> <on\|off>` | 見開きの入り切りを変える |
| `pages status <id> <状態\|none>` | ページの状態を変える |
| `pages assign <id> <担当\|none>` | ページの担当を変える |

`id` を省くと `page-001` の形で空いている番号を割り当てる。位置は 1 から数える。並びを変えたあとは `order` を 1 から振り直す（`order` は実質そのままページ番号なので、間が飛んでいるとノンブルや書き出しの計算がややこしくなるため）。

書き戻すときは元の `pages.yaml` を読み込んでから `pages` の部分だけを差し替えるので、ファイル先頭の説明書きは消えない。未設定の項目（`status` / `assignee` が無い、`spread` が `false`）は書かないので、差分に本当の変更だけが残る。

### `story` の操作

| 操作 | 内容 |
| --- | --- |
| `story list [ページid]` | セリフをページごとに表示する |
| `story characters` | 発言者ごとのセリフ数と文字数を表示する |
| `story count` | ページごとの文字数を表示する |
| `story search <語>` | セリフを探す（発言者名も対象） |
| `story replace <前> <後>` | セリフの中の語を置き換える |
| `story check` | `pages.yaml` に無いページを指していないか確かめる |

### 指定

| 指定 | 内容 |
| --- | --- |
| `--project <場所>` | 作品プロジェクトの場所（既定: 現在のディレクトリ） |
| `--printer <名前>` | `check` で使うプリセット（`project.printer` より優先） |
| `--purpose <用途>` | PDF の用途。`view`（閲覧用・既定）か `print`（印刷用） |
| `--spreads <扱い>` | 見開きの扱い。`split` か `keep`（省くと用途に合わせる） |
| `--at <位置>` | `pages add` でページを差し込む位置（1 から数える） |
| `--spread` | `pages add` で足すページを見開きにする |
| `--json` | 結果を機械が読める形で出す |
| `--dry-run` | 書き込まず、何をするつもりかだけ表示する |
| `--force` | すでにファイルがあっても上書きする |
| `--strict` | `locks` で、気をつけてほしいことがあれば失敗として扱う |
| `--against <参照>` | `locks` で、手元の変更ではなく指定の参照との差分を見る |
| `-h, --help` | 使い方を表示する |
| `-v, --version` | 版を表示する |

### 終了コード

CI から使うため、成功以外は必ず 0 以外を返す。

| コード | 意味 |
| --- | --- |
| 0 | 成功 |
| 1 | 原稿・設定に不備がある（検証で見つかった） |
| 2 | 使い方の誤り（知らないコマンド、引数不足） |
| 3 | 実行できなかった（ファイルが読めない、書けない） |

## 例

```bash
# ひな形を作る（まず --dry-run で確認するとよい）
npm run manga -- init "夏の話" --project ../natsu --dry-run
npm run manga -- init "夏の話" --project ../natsu

# ページを組み立てる
npm run manga -- pages add --project ../natsu          # page-001 を足す
npm run manga -- pages add --spread --project ../natsu # 見開きで足す
npm run manga -- pages move page-002 1 --project ../natsu
npm run manga -- pages status page-001 line-art --project ../natsu
npm run manga -- pages assign page-001 aya --project ../natsu

# 進み具合を見る
npm run manga -- pages summary --project ../natsu
npm run manga -- story count --project ../natsu

# セリフを直す
npm run manga -- story replace "帰らない" "帰らないよ" --project ../natsu

# 確認する
npm run manga -- validate --project ../natsu          # 構成そのものの不備
npm run manga -- check --project ../natsu             # 入稿できる形か
npm run manga -- check --printer sample-a5-mono --project ../natsu
```

`pages remove` は一覧から外すだけで、原稿ファイルは消さない。取り違えて消すと元に戻せないため、削除は利用者の手に残してある。

不備があると、どこの何が問題かを位置付きで出す。

```text
2 件の不備が見つかりました

  ✗ pages[1].order: order が page-001 と重複しています（順序が決まりません）
  ✗ pages[2].file: 原稿ファイルが見つかりません: pages/page-003/source.kra
```

`--json` を付けると同じ内容を機械が読める形で出す。GitHub Actions のログ整形で使う。

```json
{
  "ok": false,
  "command": "validate",
  "issues": [
    { "path": "pages[1].order", "message": "order が page-001 と重複しています（順序が決まりません）" }
  ]
}
```

## Krita の原稿（.kra）

`.kra` は ZIP に XML と画像を入れたもので、中に `mergedimage.png`（画面で見て
いるとおりの絵）が入っている。**Krita を動かさずに**ページ画像として取り出せる。

```bash
npm run manga -- kra info pages/page-001/source.kra
```

`export images` は、使える順に見る。

1. 原稿がそのまま画像なら、それを写す
2. 隣に書き出し済みの画像（`export.png`）があれば、それを使う
3. `.kra` の中の `mergedimage.png` を取り出す
4. 中の絵が無ければ、Krita がいるときだけ描き直してもらう

`manga check` も `.kra` の中を開き、原稿の実寸と解像度を設定と突き合わせる。

Krita の場所は `KRITA_PATH` で渡せる。詳しくは
[manga-krita.md](./manga-krita.md) にまとめてある。

## 占有（ロック）

原稿は画像なので、同じページを 2 人が同時に直すと後から出した方の絵で
上書きされる。テキストのように混ぜられないため、**直す前に占有する**。

```bash
npm run manga -- locks            # いま誰が何を持っているか
npm run manga -- lock page-012    # 直す前に占有する
npm run manga -- unlock page-012  # 直し終えたら手放す
```

占有そのものは Git LFS のファイルロック（`git lfs lock`）に任せている。
`manga` 側はページ id をファイルのパスに置き換え、`pages.yaml` の担当や
手元の変更と突き合わせて見せるところを受け持つ。

```text
占有の様子（自分: taro-example）

  page-001   taro-example（自分）  [担当 太郎]
  page-002   空き  [手元に変更あり / 担当 花子]

気をつけてください
  ! page-002: 占有せずに直しています。manga lock で先に占有してください
```

**気をつけてください** はそのまま出すと誰かの絵が消えるもの（他人が持っている
ページを直している／占有せずに直している）で、`--strict` を付けると失敗になる。
**お知らせ** は止めるほどではないもの（占有したまま、担当と持ち主の食い違い）で、
`--strict` でも止めない。占有したままが「直す前」か「直し終えた後」かは、
手元の変更だけでは見分けられないため。

CI では手元に未コミットの変更が無いので、`--against` で比べる相手を渡す。

```bash
npm run manga -- locks --against origin/main --strict
```

担当名（`pages.yaml` の `assignee`）と GitHub のユーザー名が違うときは、
`project.yaml` の `members` で対応付ける。

```yaml
project:
  members:
    - 花子
    - name: 太郎
      github: taro-example
```

自分が誰かは `git config github.user`（無ければ `user.name`）から拾う。

運用の決めごとは [manga-team.md](./manga-team.md) にまとめてある。

## 作品リポジトリの構成

```text
project.yaml      作品情報・製本設定（判型・解像度・綴じ位置・塗り足し・状態一覧・ノンブル）
pages.yaml        ページ一覧（id / file / order / spread / status / assignee）
story.md          セリフ
printers/         入稿仕様（manga check の基準）
.github/          Pull Request での原稿チェックと、タグでの書き出し
.gitattributes    原稿は Git LFS、設定とセリフは Git
pages/<id>/       ページごとの原稿
out/              書き出したもの（Git には入れない）
```

### ページの並び替え

`pages.yaml` の `order` を書き換える。**原稿ファイルの名前は変えない。**

ファイル名を振り直すと、Git からは大量のバイナリの削除と追加に見えてしまい、履歴として追えなくなる。`order` だけを変えれば、構成の変更が 1 行の差分になる。

```diff
- order: 3
+ order: 5
```

## ノンブル（通し番号）

番号は原稿に描き込まず、`project.yaml` の設定として持ち、書き出しのときに合成する。開始番号や位置を変えても原稿ファイルには触らずに済む。

```yaml
pagination:
  enabled: true
  start_number: 3
  # outer は綴じの反対側、inner は綴じ側
  position: bottom-outer
  font_size: 10
```

`manga pages numbers` で割り当てを確かめられる。

```text
ノンブル: 有効（右綴じ・冊子として 4 ページ）

  page-001     1 (bottom-right)
  page-002     2 (bottom-left)  3 (bottom-right)
  page-003     4 (bottom-left)
```

**見開きは 2 番号を消費する。** 冊子としては 2 ページぶんの紙面を占めているので、ここで 1 番号にすると以降のページ番号が実物とずれる。番号は左右それぞれの外側に 1 つずつ置く。

右綴じなら 1 ページ目が右、以降は左右交互（`start_page` で決まる）。`pagination.enabled` が `false` でも割り当ての計算はするので、設定を変える前に何が起きるかを確かめられる。

## セリフ（story.md）

セリフをテキストで持つと、書き換えが Git の差分としてそのまま読める。

```diff
- A: 今日は帰らない。
+ A: 今日は、帰らない。
```

見出しは**ページ番号ではなくページ id** にする。ページ番号だと並び替えたとたんに全部ずれるが、id は並び替えても変わらない。

```markdown
## page-001

A: 今日は帰らない。
B: どうして？
夕暮れの教室
```

「名前: セリフ」の形なら発言者付き、そうでなければト書きとして扱う。「夕方、教室: 誰もいない」のように句読点を含む長い前置きは、発言者ではなくト書きとして読む。最初の見出しより前は、その file 自身の説明を書く場所として読み飛ばす。

`manga validate` はセリフが実在するページを指しているかも確かめる。`story replace` は元の文章を書き換えるので、見出しや説明はそのまま残る。置き換わるのはセリフ・ト書きの本文だけで、発言者名は変わらない。

画像ソフト内のテキストレイヤーとの双方向同期はしない。難易度が跳ね上がるため、テキストを正として一方向で運用する。

## 入稿チェック

`manga check` が、入稿前に落ちがちなところを機械的に調べる。判定の基準はすべて印刷所プリセットから取るので、**プリセットを差し替えれば基準ごと変わる。**

```text
$ manga check --project ../natsu
入稿チェック  夏の話  基準: my-printer（printers/sample.yaml）

  ✓ 仕上がりサイズ       B5 182×257mm
  ✓ 塗り足し             3mm
  ✓ 解像度               600dpi
  ✓ 色                   グレースケール
  ✗ ページ数             あと 1 ページ足すか、3 ページ減らしてください（3 ページ → 4 の倍数）
  ✓ ページの並び         抜けなく並んでいます
  ✗ 原稿ファイル         page-002: 原稿ファイルが見つかりません
  ! 入稿の形式           3 ページは作業ファイルのままです（書き出したものを入稿してください）
  ✓ ファイルの置き場所   決まりどおりに置かれています
  - 原稿の実寸・解像度   原稿ファイルの中身は開いていません（project.yaml の設定だけを見ています）

✗ 2 件の問題があります（注意 1 件）
```

印は `✓` 問題なし / `✗` 誤り / `!` 注意 / `-` 見ていない項目。誤りが 1 件でもあれば終了コード 1 で終わるので、そのまま CI に載せられる。

判定の考え方:

- **塗り足しと解像度は、足りないときだけ誤りにする。** 多いぶんには断ち落とせる・落とせるため
- **色は、指定より情報量が少ないぶんには通す。** カラー入稿にモノクロ二値は入れられるが、逆はできない
- **見開きは 2 ページとして数える。** ページ数が 4 の倍数か、といった判定を実物に合わせるため
- **作業ファイルのままなのは注意に留める。** `pages.yaml` が指すのは描いている最中のファイルで、入稿するのはそれを書き出したもの。ここで誤りにすると必ず赤くなる検査になってしまう
- **原稿ファイルの中身は開かない。** `.kra` や `.psd` の中の実寸・解像度を読むのは書き出しの実装（#85）が入ってから。見ていない項目は `-` として結果に必ず出す。中途半端に読んで「チェックを通ったのに入稿で落ちる」状態を作るほうが困るため

## 印刷所プリセット（入稿仕様）

入稿の条件はコードではなく YAML に置く。`project.yaml` の `project.printer` に、同梱プリセットの名前か YAML ファイルの場所を書く。

```yaml
project:
  printer: printers/sample.yaml   # または printer: sample-b5-mono
```

```yaml
printer:
  name: my-printer
  trim_size: B5
  bleed_mm: 3
  resolution: 600
  color_mode: monochrome
  page_count_multiple: 4   # ページ数がこの倍数であること（中綴じなら 4）
  min_pages: 4
  file_extensions: [psd, tif, tiff, png]
```

同梱プリセットは `manga printers` で見られる。

> **同梱ぶんは「よくある条件」のサンプルであって、どこかの印刷所の公式仕様ではない。**
> 「印刷所◯◯社公式対応」相当は目指していない。仕様は商品ごとに違ううえ予告なく変わるので、追いかけ続けるのは実装の問題ではなく保守と関係の問題になる。汎用スキーマと、利用者が自分で書ける形にとどめてある。プリセット名に印刷所名を使っていないのも、公式仕様だと誤解されないようにするため。

`manga init` は `printers/sample.yaml` を書き出す。入稿先の案内を見てこれを書き換えるのが本筋の使い方。

## 書き出し

```bash
manga export images
```

ページを order の順に並べ、決めた名前で `out/` へ書き出す。

```text
$ manga export images --project ../natsu
out へ書き出しました  作成 4 / そのまま 0

  ✓ out/001_page-001.png      ← pages/page-001/export.png
  ✓ out/002-003_page-002.png  ← pages/page-002/export.png
  ✓ out/004_page-003.png      ← pages/page-003/export.png
  ✓ out/005_page-004.png      ← pages/page-004/export.png

  ノンブルの位置は out/pagination.json に出しました
```

### 名前の付け方

```yaml
export:
  dir: out
  naming: "{n:3}_{id}"
  format: png
```

| 差し込み | 内容 |
| --- | --- |
| `{n}` | ページ番号。**見開きは `002-003` のようにつなぐ** |
| `{n:3}` | 桁数をそろえる |
| `{id}` | ページの id |
| `{order}` | 一覧での順番 |
| `{title}` | 作品の題名 |

`{n}` `{id}` `{order}` のどれも入っていない指定は**拒否する**。全ページが同じ名前になり、あとのページが前のページを上書きしてしまうため。知らない差し込み（`{nope}` など）はそのまま残すので、書き間違いに気づける。

### 変えていないページは作り直さない

元の画像より出力のほうが新しければ、そのページは飛ばす。ページ数が増えても待ち時間が伸びないようにするため。

```text
$ manga export images --project ../natsu   # 2 回目
out へ書き出しました  作成 0 / そのまま 4
```

### 原稿から画像への変換について

**このコマンドは原稿ファイル（`.kra` など）を画像へ変換しない。** 変換には外部のソフトが要り、環境によって使えたり使えなかったりするため。いまは次の形で受け持つ。

- 原稿がそのまま使える画像（png / jpg / tif / psd / webp）なら、それを使う
- そうでなければ、同じ場所に置かれた `export.<形式>` を探す
- 見つからなければ「どこへ置けばよいか」を添えて止める

```text
✗ pages[0].file: 書き出した画像がありません: pages/page-001/export.png
  （pages/page-001/source.kra から書き出してここに置いてください）
```

**ノンブルの文字も焼き込まない。** 位置の計算だけを行い、`out/pagination.json` に出す。画像へ文字を描くには描画の手立てが要り、それは出力の種類（PDF など）ごとに違うため、そちらの実装と一緒に入れる。

## PDF

```bash
manga export pdf                      # 閲覧用
manga export pdf --purpose print      # 印刷用
```

```text
$ manga export pdf --purpose print --project ../natsu
out/夏の話-print.pdf を作りました（4 ページ）

  用途        印刷用（塗り足し・トンボ付き）
  見開き      単ページに分ける
  読む向き    右から左（右綴じ）
  仕上がり    182×257mm
  紙面        188×263mm
```

PDF はオープンな仕様で扱えるライブラリも揃っているので、自前でエンジンを書かずに `pdf-lib` を使う。印刷もプリンタを直接制御せず、印刷用 PDF を作って OS や PDF ビューアに任せる。

### 閲覧用と印刷用

| | 紙面 | 塗り足し | トンボ | 見開き（既定） |
| --- | --- | --- | --- | --- |
| `view` | 仕上がりサイズちょうど | 紙面の外へ追い出す | 無し | そのまま |
| `print` | 仕上がり + 塗り足し | 紙面に含む | 四隅に付く | 単ページに分ける |

原稿は仕上がりの外側にも塗り足しぶんの絵がある前提で置く。閲覧用では、その塗り足しを紙面の外へはみ出させて見る側に切り落とさせる。**切り抜いた画像を別に作らずに済むので、原稿は 1 つのままでよい。**

印刷用は仕上がり位置を `TrimBox` として PDF 自身にも持たせる。印刷所の面付けソフトはここを見る。

見開きの既定は用途に合わせる（印刷所へは単ページで渡すのが普通、画面では見開きのまま読みたい）。`--spreads` で上書きできる。分けるときは、原稿を横へずらして使わない半分を紙面の外へ追い出す。これも切り抜いた画像を作らずに済ませるため。

### 綴じ方向

**ページの並びは物理的な順のまま**にして、読む向きは PDF の設定（`ViewerPreferences /Direction /R2L`）で伝える。並べ替えてしまうと通し番号と食い違うため。右綴じの作品では対応した PDF ビューアが右から左へめくる。

### まだやっていないこと

**PDF からページ画像を取り出す**（取り込み用）は入れていない。PDF の中の画像は圧縮のかけ方が何通りもあり、確実に取り出すには描画し直す仕組みが要る。中途半端に対応すると「取り込めたが中身が違う」状態を作りかねないので、扱いを決めてから入れる。

**ノンブルの文字はまだ焼き込んでいない。** 位置の計算は済んでいて `out/pagination.json` にある。

## EPUB

```bash
manga export epub
```

```text
$ manga export epub --project ../natsu
out/夏の話.epub を作りました（3 ページ）

  書名        夏の話
  著者        ノールック魔ージ
  言語        ja
  読む向き    右から左（右綴じ）
  組み方      固定レイアウト
  識別子      urn:manga:夏の話
```

漫画は**固定レイアウト**（`pre-paginated`）で出す。文字を流し込むのではなく、1 ページ 1 枚の絵をそのまま見せるものなので。1 ページごとの表示領域を画像の画素数に合わせて書く。

右綴じは `page-progression-direction="rtl"` で伝える。見開きのどちら側に置くかは、ノンブルの割り当て（#83）から借りて `page-spread-left` / `page-spread-right` に書く。

書名・著者・言語は `project.yaml` から取る。

```yaml
project:
  title: "夏の話"
  author: "ノールック魔ージ"
  language: ja
```

**識別子は題名と話数から決める。** 作り直すたびに変わる値を使うと、電子書籍の側では毎回「別の本」に見えてしまうため。更新日時も決め打ちにしてあるので、**同じ原稿からは何度作っても同じファイルになる。**

EPUB は決まった名前の XML と画像をまとめた ZIP なので、専用のライブラリを使わずに中身を組み立てている。何が入るかがそのまま見えるほうが、うまく開けないときに追いやすいため。`mimetype` は必ず先頭に圧縮せずに入れる（開く側がここを見て中身を判断する）。

生成した EPUB は **epubcheck 5.1.0 で「No errors or warnings detected」** を確認済み。

## Webtoon（縦スクロール）

```bash
manga export webtoon
manga export webtoon --at 1200                  # 1 枚あたりの高さ
manga export webtoon --printer sample-800       # 配信先の決まりに照らす
```

```text
$ manga export webtoon --project ../natsu
out/webtoon へ書き出しました  800×2700px を 2 枚に分けました
  場面 3 / 1 枚あたり 1500px

  out/webtoon/001.png  0〜1600px（1600px）  場面の変わり目
  out/webtoon/002.png  1600〜2700px（1100px）  場面の変わり目

  切った位置は out/webtoon/slices.json に出しました
```

巨大な 1 枚で持たず、`pages.yaml` の各ページを「場面」として扱い、書き出すときに縦へつなぐ。直したい場面だけを差し替えられて、Git とも相性がよい。

**幅がそろっていなければ止める。** 勝手に伸ばしたり縮めたりすると、絵の細かいところが変わってしまうため。

### 切れ目が絵の上に来ないようにする

指定した高さの前後（既定で 10%）を探して、次の順に切れ目を寄せる。

1. **場面の変わり目** — いちばん自然な切れ目
2. **横 1 行が同じ色の行** — 余白なら絵を割らない
3. 見つからなければ指定どおりの高さ

切った位置は必ず `out/webtoon/slices.json` に残す。あとから確かめられないと、絵が途中で切れていても気づけないため。

### 形式について

**出力は PNG のみ。** 「連結 → 分割の往復でピクセルが欠けない」ことを確かめたいので、目減りする形式は使えない。JPEG や WebP での配布は、目減りを許す前提の別の工程になるため、符号化の道具立てを決めてから入れる。

### 配信先の決まり

`--printer` に同梱プリセットの名前を渡すと、幅・1 枚あたりの高さ・ファイルの大きさを照らして、外れていれば終了コード 1 で終わる。

> 印刷所プリセットと同じく、**同梱ぶんはサンプルであって実在の配信先の公式仕様ではない。** プリセット名にも配信先の名前を使っていない。

## GitHub Actions

`manga init` は作品リポジトリへ 2 つのワークフローを置く。

| ファイル | いつ | 何を |
| --- | --- | --- |
| `.github/workflows/manuscript-ci.yml` | Pull Request | `validate` と `check` を実行し、結果をサマリに出す |
| `.github/workflows/release.yml` | `v*` タグ | 確かめてから書き出し、Release に添える |

**原稿チェックでは Git LFS の中身を取ってこない**（`lfs: false`）。検証で見ているのは設定と一覧、そして原稿ファイルが「在るかどうか」だけで、中身までは開かないため。毎回すべてのページを取ると、転送量がそのまま費用になる。書き出しには中身が要るので、Release のほうは `lfs: true` にしてある。

コマンドは npm へ公開していないので、ワークフローは道具の側を取ってきて動かす。

```yaml
- name: manga コマンドを用意する
  run: |
    git clone --depth 1 https://github.com/Ubik0914/abr-paint.git "$RUNNER_TEMP/manga-tool"
    npm --prefix "$RUNNER_TEMP/manga-tool" ci
```

## 作りの方針

読み書きと検証を切り離してある。

- `src/manga/schema.ts` … 値の検証だけ。ファイルを触らないのでテストしやすい
- `src/manga/load.ts` … YAML の読み取りと組み立て
- `src/manga/scaffold.ts` … ひな形の中身を組み立てて返す（書き込みはしない）
- `src/manga/pages.ts` … ページ一覧の操作。配列を受け取って新しい配列を返すだけ
- `src/manga/serialize.ts` … ページ一覧を `pages.yaml` へ書き戻す（説明書きを残す）
- `src/manga/pagination.ts` … ノンブルの番号と置き場所を決める（文字を描くのは書き出し側）
- `src/manga/story.ts` … セリフの読み取り・集計・置き換え
- `src/manga/printer.ts` … 印刷所プリセットの検証と読み込み、同梱サンプル
- `src/manga/inspect.ts` … 入稿チェック。判定の基準はプリセットからしか取らない
- `src/manga/export.ts` … 書き出しの計画（どのページを、どの順で、どの名前で）
- `src/manga/pdf.ts` … PDF の面付け。寸法と置き場所を数値で決めるだけ
- `src/manga/pdfWriter.ts` … 面付けから PDF を組み立てる（ライブラリを呼ぶ薄い層）
- `src/manga/epub.ts` … EPUB に入れる XML と画像を組み立てる
- `src/manga/webtoon.ts` … 縦の連結と分割、切る位置の決め方
- `src/manga/imageSize.ts` … 画像の幅と高さだけを先頭の数バイトから読む
- `src/manga/zip.ts` … ZIP へまとめる（EPUB の決まりもここで守る）
- `src/manga/cli/run.ts` … コマンドの中身。読み書きの手段を受け取るので、ディスクなしでテストできる
- `src/manga/cli/index.ts` … 実際のファイルと画面を触る唯一の層

検証は最初の誤りで止めず、見つかったものをすべて集めて返す。入稿チェックでは「どこが何件おかしいのか」をまとめて知りたいことがほとんどのため。
