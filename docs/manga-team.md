# 複数人で作るときの決めごと

作品リポジトリを何人かで触るときの手順。ページの占有（ロック）と、
担当・レビューの回し方をまとめる。

## なぜ占有が要るのか

原稿は画像なので、**テキストのように混ぜられない**。

```text
花子 ──→ page-001/source.kra
              ↑ ここで衝突
太郎 ──→ page-001/source.kra
```

同じページを 2 人が同時に直すと、後から出した方の絵で上書きされ、
先に出した方の作業は消える。差分を見て手で直す、ということができない。

だから「あとで合わせる」のではなく、**直す前に「いま自分が持つ」と宣言する**。

```text
占有する → 直す → 出す → 手放す
```

## 下ごしらえ

`manga init` で作ったリポジトリなら、`.gitattributes` に `lockable` が
付いている。占有していないファイルは読み取り専用で置かれるので、
うっかり直し始めることがない。

```text
*.kra filter=lfs diff=lfs merge=lfs -text lockable
```

各自の手元では、一度だけ次を実行する。

```bash
git lfs install
git config github.user <GitHub のユーザー名>
```

`github.user` は、`manga locks` が「自分が持っているか」を見分けるのに使う。
設定していなければ `user.name` を見る。

### 担当名と GitHub ユーザー名の対応

`pages.yaml` の `assignee` は人が読む名前で書くので、占有の持ち主
（GitHub のユーザー名）と一致しないことがある。`project.yaml` で結びつける。

```yaml
project:
  members:
    - 花子              # 名前がそのまま GitHub のユーザー名なら 1 行でよい
    - name: 太郎
      github: taro-example
```

## 日々の手順

```bash
manga locks            # いま誰が何を持っているか
manga lock page-012    # 直す前に占有する
# …作業…
git add pages/page-012 && git commit -m "page-012 ペン入れ"
git push
manga unlock page-012  # 手放す
```

`manga lock` はページ id で指定する。ファイルのパスは `pages.yaml` から
引くので、原稿の置き場所を変えても手順は変わらない。まとめて指定もできる。

```bash
manga lock page-012 page-013 page-014
```

### 一覧の見方

```text
占有の様子（自分: taro-example）

  page-001   taro-example（自分）  [担当 太郎]
  page-002   空き  [手元に変更あり / 担当 花子]

気をつけてください
  ! page-002: 占有せずに直しています。manga lock で先に占有してください
```

- **気をつけてください** — そのまま出すと誰かの絵が消えるもの。`--strict` で失敗になる
- **お知らせ** — 止めるほどではないもの。占有したままのページ、担当と持ち主の食い違いなど

占有したままかどうかは「これから直す」のか「直し終えた」のかを手元の変更だけでは
見分けられないので、お知らせに留めてある。

### 手放してもらえないとき

締め切り間際に持ち主と連絡が取れない、といったときだけ。

```bash
manga unlock page-012 --force
```

外す前に必ず声をかける。相手が手元で直している最中なら、その作業は行き場を失う。

## Pull Request の流れ

1. ページごと、または場面ごとに枝を切る（`page-012-pen` など）
2. 直すページを `manga lock` で占有する
3. 作業して Pull Request を出す
4. 原稿チェック（`manuscript-ci.yml`）が通ることを確かめる
5. 取り込まれたら `manga unlock` で手放す

`manga init` が作る原稿チェックには、占有の確認が入っている。

```bash
manga locks --against "origin/$GITHUB_BASE_REF" --strict
```

CI では手元に未コミットの変更が無いので、`--against` で「取り込み先との差分」を
直したものとして見る。占有せずに直したページ、他人が持っているページを直した
Pull Request はここで気づける。

このステップは `continue-on-error: true` にしてある。占有を取り忘れただけで
Pull Request 全体を止めたいことは少ないため。必ず止めたいなら外す。

## レビュー

絵のレビューは差分では読めないので、**書き出した画像を見て**行う。

- Pull Request の本文に、直したページの書き出し画像を貼る
- 直したところを言葉でも書く（「3 コマ目の手を描き直し」など）
- 通ったら取り込み、占有を手放す

## 担当の決め方

`pages.yaml` の `assignee` に書く。`manga pages assign` で変えられる。

```bash
manga pages assign page-012 太郎
manga pages assign page-012 none   # 外す
```

進み具合は `status` で表す。`manga pages summary` でまとめて見える。

```bash
manga pages status page-012 line-art
manga pages summary
```

## やらないこと

**CELSYS のチーム制作（クラウド）との互換は対象外。** 独自のチーム制作は
上のとおり組めるが、サービスとの互換は公開されている接続口に依存する。
