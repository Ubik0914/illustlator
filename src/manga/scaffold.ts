/**
 * 作品リポジトリのひな形。
 *
 * ここではファイルの中身を組み立てるだけで、書き込みはしない。
 * 出来上がりをそのままテストで確かめられるようにするため、
 * 実際にディスクへ置く処理は呼び出し側（CLI）に任せる
 */

export interface ScaffoldFile {
  path: string;
  content: string;
}

export interface ScaffoldOptions {
  title: string;
  episode?: number;
  /** 判型。PAGE_SIZE_PRESETS の名前 */
  pageSize?: string;
  /** 綴じ位置。日本語の漫画は右綴じ */
  binding?: 'right' | 'left';
  resolution?: number;
  colorMode?: 'monochrome' | 'grayscale' | 'color';
}

/** ページの原稿を置く場所。並び替えても動かさないので、id をそのまま folder 名に使う */
export const PAGES_DIR = 'pages';

export function pageDir(pageId: string): string {
  return `${PAGES_DIR}/${pageId}`;
}

export function pageSourcePath(pageId: string, extension = 'kra'): string {
  return `${pageDir(pageId)}/source.${extension}`;
}

// 原稿や素材は Git ではなく Git LFS へ置く。テキストと同じ扱いにすると
// 履歴が肥大化し、取得も遅くなるため
const LFS_PATTERNS = [
  '*.kra',
  '*.psd',
  '*.psb',
  '*.clip',
  '*.blend',
  '*.tif',
  '*.tiff',
  '*.png',
  '*.jpg',
  '*.jpeg',
  '*.webp',
];

function gitattributes(): string {
  const lines = [
    '# 原稿・素材は Git LFS で管理する。テキストと同じ扱いにすると履歴が肥大化するため。',
    '# lockable を付けると、占有していないファイルは読み取り専用で置かれる。',
    '# 画像は途中で混ぜられないので、直す前に manga lock で占有する',
    ...LFS_PATTERNS.map((pattern) => `${pattern} filter=lfs diff=lfs merge=lfs -text lockable`),
    '',
    '# 設定・メタデータは Git のまま置き、差分を読めるようにする',
    '*.yaml text',
    '*.yml text',
    '*.md text',
    '',
  ];
  return lines.join('\n');
}

function projectYaml(options: ScaffoldOptions): string {
  const episode = options.episode === undefined ? '' : `\n  episode: ${options.episode}`;
  return `# 作品情報と製本設定。ページの中身ではなく、作品全体にかかる設定を置く
project:
  title: ${JSON.stringify(options.title)}${episode}

  # 綴じ位置。日本語の漫画は right（右綴じ）
  binding: ${options.binding ?? 'right'}
  # 1 ページ目が左右どちら側から始まるか
  start_page: ${options.binding ?? 'right'}

  # 判型。A3 / A4 / A5 / B4 / B5 / B6 か、実寸で指定する
  #   page_size:
  #     width_mm: 182
  #     height_mm: 257
  page_size: ${options.pageSize ?? 'B5'}

  resolution: ${options.resolution ?? 600}
  color_mode: ${options.colorMode ?? 'grayscale'}
  # 塗り足し（ミリメートル）
  bleed_mm: 3

  # 入稿チェック（manga check）の基準にする印刷所プリセット。
  # 同梱プリセットの名前か、YAML ファイルの場所を書く。
  # 同梱ぶんはサンプルなので、入稿先の条件に合わせて printers/ の中を書き換える
  printer: printers/sample.yaml

  # 作り手の一覧。pages.yaml の assignee に書く名前と、GitHub のユーザー名を
  # 結びつける。同じなら名前だけでよい
  #   members:
  #     - 花子
  #     - name: 太郎
  #       github: taro-example

  # ページの進み具合として使える名前。増減してよい
  statuses:
    - draft
    - name
    - line-art
    - background
    - finish
    - review
    - done

# ノンブル（通し番号）。原稿には描き込まず、書き出すときに合成する。
# 見開きは 2 番号を消費する（冊子としては 2 ページぶんの紙面のため）
pagination:
  enabled: false
  start_number: 1
  # 置き場所。outer は綴じの反対側、inner は綴じ側
  #   bottom-center / bottom-outer / bottom-inner
  #   top-center / top-outer / top-inner
  position: bottom-center
  font_size: 10
  # 書体。省くと書き出し側の既定に任せる
  # font_family: "Noto Sans JP"

# 書き出しの設定。PDF や Webtoon でも共通で使う
export:
  dir: out
  # 出力ファイル名の作り方。
  #   {n}   ページ番号（見開きは 003-004 のようにつなぐ）
  #   {n:3} 桁数をそろえる
  #   {id} ページの id / {order} 一覧での順番 / {title} 作品の題名
  # ページごとに違う名前になるよう、{n} {id} {order} のどれかを必ず入れる
  naming: "{n:3}_{id}"
  format: png
  # 省くと上の project.resolution / project.color_mode に従う
  # resolution: 600
  # color_mode: monochrome
`;
}

function pagesYaml(): string {
  return `# ページの一覧。
#
# 並び替えは order を書き換えるだけで済ませ、原稿ファイルはリネームしない。
# ファイル名を振り直すと、Git からは大量のバイナリの削除と追加に見えてしまい、
# 履歴として追えなくなるため。
#
# pages:
#   - id: page-001
#     file: pages/page-001/source.kra
#     order: 1
#     spread: false
#     status: draft
#     assignee: null

pages: []
`;
}

function readme(options: ScaffoldOptions): string {
  return `# ${options.title}

作品リポジトリ。原稿は Git LFS、構成とセリフは Git で管理する。

## 構成

\`\`\`text
project.yaml      作品情報・製本設定
pages.yaml        ページ一覧（順序・見開き・状態）
story.md          セリフ
printers/         入稿仕様（manga check の基準）
pages/<id>/       ページごとの原稿
out/              書き出したもの（Git には入れない）
.github/          Pull Request での原稿チェックと、タグでの書き出し
\`\`\`

## 書き出し

\`\`\`bash
manga export images
\`\`\`

\`pages/<id>/\` に書き出し済みの画像（\`export.png\`）を置くと、\`out/\` へ
ページ順・決めた名前で並べ直す。変えていないページは作り直さない。

## ページの並び替え

\`pages.yaml\` の \`order\` を書き換える。原稿ファイルの名前は変えない。

## 複数人で作るとき

原稿は画像なので、同じページを 2 人が同時に直すと後から出した方の絵が消える。
直す前に占有し、出し終えたら手放す。

\`\`\`bash
manga locks          # いま誰が何を持っているか
manga lock page-001  # 直す前に占有する
manga unlock page-001
\`\`\`
`;
}

function storyMarkdown(): string {
  return `# セリフ

見出しは pages.yaml のページ id にする。ページ番号だと並び替えたときに
全部ずれるが、id は並び替えても変わらないため。

行は「名前: セリフ」の形で書く。名前を書かなければト書きとして扱う。
テキストなので、変更は Git の差分としてそのまま読める。

## page-001

`;
}

/**
 * 入稿仕様のひな形。
 *
 * 同梱プリセットをそのまま使わずファイルとして書き出すのは、入稿先の条件が
 * 商品ごとに違い、予告なく変わるため。手元に置いて書き換えられる形にしておく
 */
function printerYaml(options: ScaffoldOptions): string {
  return `# 入稿仕様。manga check がこの条件で原稿を確かめる。
#
# これは「よくある条件」のサンプルであって、どこかの印刷所の公式仕様ではない。
# 入稿先の案内を見て書き換えること。仕様は商品ごとに違い、予告なく変わる

printer:
  name: my-printer
  # 仕上がりサイズ。A3 / A4 / A5 / B4 / B5 / B6 か、実寸で指定する
  trim_size: ${options.pageSize ?? 'B5'}
  # 必要な塗り足し（ミリメートル）。作品側はこれ以上あればよい
  bleed_mm: 3
  # 必要な解像度（dpi）。作品側はこれ以上あればよい
  resolution: ${options.resolution ?? 600}
  color_mode: ${options.colorMode ?? 'grayscale'}

  # ページ数がこの倍数であること（中綴じなら 4）。0 なら見ない
  page_count_multiple: 4
  min_pages: 4
  # max_pages: 100

  # 受け付ける原稿の形式。省くと形式を見ない
  file_extensions: [psd, tif, tiff, png]
`;
}

// 作品リポジトリから manga コマンドを呼ぶための道具立て。
// このコマンドは npm へ公開していないので、道具の側を取ってきて動かす
const TOOL_REPO = 'https://github.com/Ubik0914/abr-paint.git';

/**
 * Pull Request のたびに原稿を検証する仕組み。
 *
 * 原稿の中身（Git LFS）は取ってこない。検証で見ているのは設定と一覧、
 * そして原稿ファイルが「在るかどうか」だけで、中身までは開かないため。
 * 毎回すべてのページを取ると、転送量がそのまま費用になる
 */
function manuscriptCiWorkflow(): string {
  return `name: 原稿チェック

on:
  pull_request:

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          # 原稿の中身は取ってこない。検証は設定と一覧、ファイルの有無しか見ない。
          # 毎回すべてのページを取ると転送量がそのまま費用になる
          lfs: false
          # 取り込み先との差分を見るので、1 コミットだけでは足りない
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: manga コマンドを用意する
        run: |
          git clone --depth 1 ${TOOL_REPO} "\$RUNNER_TEMP/manga-tool"
          npm --prefix "\$RUNNER_TEMP/manga-tool" ci

      - name: 構成を確かめる
        shell: bash
        run: |
          set -o pipefail
          {
            echo '## 構成の確認'
            echo '\`\`\`text'
          } >> "\$GITHUB_STEP_SUMMARY"
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            validate --project "\$GITHUB_WORKSPACE" | tee -a "\$GITHUB_STEP_SUMMARY"
          echo '\`\`\`' >> "\$GITHUB_STEP_SUMMARY"

      - name: 入稿できる形か確かめる
        shell: bash
        run: |
          set -o pipefail
          {
            echo '## 入稿チェック'
            echo '\`\`\`text'
          } >> "\$GITHUB_STEP_SUMMARY"
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            check --project "\$GITHUB_WORKSPACE" | tee -a "\$GITHUB_STEP_SUMMARY"
          echo '\`\`\`' >> "\$GITHUB_STEP_SUMMARY"

      # 画像は途中で混ぜられない。占有していないページを直した Pull Request は
      # 誰かの絵を消しかねないので、取り込む前に気づけるようにする
      - name: 占有を確かめる
        shell: bash
        continue-on-error: true
        run: |
          set -o pipefail
          git fetch --no-tags --depth=50 origin "\$GITHUB_BASE_REF"
          {
            echo '## 占有の確認'
            echo '\`\`\`text'
          } >> "\$GITHUB_STEP_SUMMARY"
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            locks --project "\$GITHUB_WORKSPACE" \\
            --against "origin/\$GITHUB_BASE_REF" --strict | tee -a "\$GITHUB_STEP_SUMMARY"
          echo '\`\`\`' >> "\$GITHUB_STEP_SUMMARY"
`;
}

/**
 * タグを打つと書き出して Release に添える仕組み。
 *
 * こちらは原稿の中身が要るので Git LFS も取ってくる
 */
function releaseWorkflow(): string {
  return `name: 書き出して Release にする

on:
  push:
    tags:
      - 'v*'

permissions:
  contents: write

jobs:
  export:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          # 書き出しには原稿の中身が要る
          lfs: true

      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: manga コマンドを用意する
        run: |
          git clone --depth 1 ${TOOL_REPO} "\$RUNNER_TEMP/manga-tool"
          npm --prefix "\$RUNNER_TEMP/manga-tool" ci

      - name: 確かめてから書き出す
        run: |
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            validate --project "\$GITHUB_WORKSPACE"
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            check --project "\$GITHUB_WORKSPACE"
          npm --prefix "\$RUNNER_TEMP/manga-tool" run --silent manga -- \\
            export images --project "\$GITHUB_WORKSPACE"

      - name: まとめる
        run: cd out && zip -r "\$RUNNER_TEMP/pages.zip" .

      - uses: softprops/action-gh-release@v2
        with:
          files: \${{ runner.temp }}/pages.zip
`;
}

/** 作品リポジトリのひな形を組み立てて返す */
export function createScaffold(options: ScaffoldOptions): ScaffoldFile[] {
  return [
    { path: 'project.yaml', content: projectYaml(options) },
    { path: 'pages.yaml', content: pagesYaml() },
    { path: 'story.md', content: storyMarkdown() },
    { path: 'printers/sample.yaml', content: printerYaml(options) },
    { path: '.github/workflows/manuscript-ci.yml', content: manuscriptCiWorkflow() },
    { path: '.github/workflows/release.yml', content: releaseWorkflow() },
    { path: '.gitattributes', content: gitattributes() },
    // 書き出したものは原稿から作り直せる。Git に入れると LFS の転送量が増えるだけ
    { path: '.gitignore', content: 'out/\n' },
    { path: 'README.md', content: readme(options) },
    // 空のままだと Git が folder を残さないので、置き場所だけ先に作っておく
    { path: `${PAGES_DIR}/.gitkeep`, content: '' },
  ];
}
