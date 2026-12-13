/**
 * ページ一覧を pages.yaml の文字列に書き戻す。
 *
 * 単に YAML へ変換するのではなく、元のファイルを読み込んでから pages の部分だけを
 * 差し替える。ファイルの先頭に書いてある説明（並び替えの決まりなど）を消さないため。
 *
 * 中身の無い項目（status / assignee が未設定、spread が false）は書かない。
 * 全ページに `status: null` が並ぶと、Git の差分から本当の変更を見つけにくくなるため
 */

import { parseDocument } from 'yaml';
import type { PageEntry } from './schema';

/** pages.yaml がまだ無いときに土台として使う中身 */
const EMPTY_DOCUMENT = `# ページの一覧。
#
# 並び替えは order を書き換えるだけで済ませ、原稿ファイルはリネームしない。
# ファイル名を振り直すと、Git からは大量のバイナリの削除と追加に見えてしまい、
# 履歴として追えなくなるため。

pages: []
`;

/** YAML へ書き出す形。既定値どおりの項目は省く */
function plain(page: PageEntry): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    id: page.id,
    file: page.file,
    order: page.order,
  };
  if (page.spread) {
    entry.spread = true;
  }
  if (page.status !== null) {
    entry.status = page.status;
  }
  if (page.assignee !== null) {
    entry.assignee = page.assignee;
  }
  return entry;
}

/**
 * ページ一覧を pages.yaml の中身にする
 *
 * @param pages 書き出すページ。配列の順ではなく order の順に並べ直して書く
 * @param existingYaml 今の pages.yaml の中身。渡すと説明書きをそのまま残す
 */
export function serializePages(pages: PageEntry[], existingYaml?: string): string {
  let doc;
  try {
    doc = parseDocument(existingYaml ?? EMPTY_DOCUMENT);
    if (doc.errors.length > 0) {
      // 読めないファイルを土台にすると、書き戻したときに中身を壊しかねない
      doc = parseDocument(EMPTY_DOCUMENT);
    }
  } catch {
    doc = parseDocument(EMPTY_DOCUMENT);
  }
  const sorted = [...pages].sort((a, b) => a.order - b.order);
  doc.set('pages', sorted.map(plain));
  return String(doc);
}
