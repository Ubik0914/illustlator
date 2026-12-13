/**
 * セリフ（story.md）の読み取りと集計。
 *
 * セリフをテキストで持つと、書き換えが Git の差分としてそのまま読める。
 * 「今日は帰らない。」→「今日は、帰らない。」のような直しが 1 行の差分になり、
 * Pull Request でそのままやり取りできる。
 *
 * セリフはページの id で結びつける。ページ番号だと並び替えたとたんに全部ずれるが、
 * id は並び替えても変わらないため。
 *
 * 書き方（Markdown）:
 *
 *   ## page-001
 *
 *   A: ……
 *   B: 行こう。
 *   夕暮れの教室
 *
 * 「名前: セリフ」の形なら発言者付き、そうでなければト書きとして扱う。
 * 最初の見出しより前は、その file 自身の説明を書く場所として読み飛ばす
 */

import type { PageEntry, ValidationIssue } from './schema';

export interface StoryLine {
  /** どのページのセリフか */
  pageId: string;
  /** 発言者。ト書きなど発言者のない行は null */
  character: string | null;
  text: string;
  /** story.md の何行目か。誤りの位置を示すために持つ */
  line: number;
}

export interface StoryDocument {
  lines: StoryLine[];
  /** 書き方そのものの誤り。ページとの照合は validateStory が受け持つ */
  issues: ValidationIssue[];
}

// 発言者と見なす部分の決まり。長い文や句読点を含むものは、
// 「夕方、教室: 誰もいない」のようなト書きなので発言者にしない
const MAX_CHARACTER_LENGTH = 20;
const NOT_IN_CHARACTER = /[、。「」（）]/;

/** 「名前: セリフ」を分ける。分けられなければ発言者なしとして返す */
function splitSpeaker(text: string): { character: string | null; text: string } {
  const matched = /^([^:：]+)[:：][ 　]*(.*)$/.exec(text);
  if (!matched) {
    return { character: null, text };
  }
  const name = matched[1].trim();
  if (name === '' || name.length > MAX_CHARACTER_LENGTH || NOT_IN_CHARACTER.test(name)) {
    return { character: null, text };
  }
  return { character: name, text: matched[2].trim() };
}

/** 見出しの行なら、そこに書かれたページ id を返す */
function pageHeading(raw: string): string | null {
  const matched = /^##\s+(.+?)\s*$/.exec(raw);
  return matched ? matched[1] : null;
}

/** その行がセリフ・ト書きとして扱われるか */
function isBody(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed !== '' && !trimmed.startsWith('#');
}

/** story.md を読み取る */
export function parseStory(markdown: string): StoryDocument {
  const lines: StoryLine[] = [];
  const issues: ValidationIssue[] = [];
  const seenHeadings = new Map<string, number>();
  let pageId: string | null = null;

  markdown.split('\n').forEach((raw, index) => {
    const at = index + 1;
    const heading = pageHeading(raw);
    if (heading !== null) {
      const previous = seenHeadings.get(heading);
      if (previous !== undefined) {
        issues.push({
          path: `story.md:${at}`,
          // 同じページの見出しが離れて 2 回あると、読む順と実際の順がずれる
          message: `${heading} の見出しが ${previous} 行目にもあります。ひとまとめにしてください`,
        });
      } else {
        seenHeadings.set(heading, at);
      }
      pageId = heading;
      return;
    }
    if (!isBody(raw)) {
      return;
    }
    if (pageId === null) {
      // 最初の見出しより前は、その file 自身の説明を書く場所として読み飛ばす
      return;
    }
    const { character, text } = splitSpeaker(raw.trim());
    lines.push({ pageId, character, text, line: at });
  });

  return { lines, issues };
}

/** セリフが実在するページを指しているかを確かめる */
export function validateStory(lines: StoryLine[], pages: PageEntry[]): ValidationIssue[] {
  const known = new Set(pages.map((page) => page.id));
  const issues: ValidationIssue[] = [];
  const reported = new Set<string>();
  for (const line of lines) {
    if (known.has(line.pageId) || reported.has(line.pageId)) {
      continue;
    }
    reported.add(line.pageId);
    issues.push({
      path: `story.md:${line.line}`,
      message: `pages.yaml に無いページを指しています: ${line.pageId}`,
    });
  }
  return issues;
}

export interface StoryPage {
  pageId: string;
  lines: StoryLine[];
}

/** ページごとにまとめる。並びは pages の順に合わせる */
export function groupByPage(lines: StoryLine[], pages?: PageEntry[]): StoryPage[] {
  const grouped = new Map<string, StoryLine[]>();
  for (const line of lines) {
    const list = grouped.get(line.pageId);
    if (list) {
      list.push(line);
    } else {
      grouped.set(line.pageId, [line]);
    }
  }
  if (!pages) {
    return [...grouped.entries()].map(([pageId, entries]) => ({ pageId, lines: entries }));
  }
  const ordered: StoryPage[] = [];
  for (const page of [...pages].sort((a, b) => a.order - b.order)) {
    ordered.push({ pageId: page.id, lines: grouped.get(page.id) ?? [] });
    grouped.delete(page.id);
  }
  // pages.yaml に無いページのぶんも落とさずに後ろへ付ける
  for (const [pageId, entries] of grouped) {
    ordered.push({ pageId, lines: entries });
  }
  return ordered;
}

export interface CharacterSummary {
  /** 発言者。ト書きは null */
  character: string | null;
  /** セリフの数 */
  count: number;
  /** 文字数の合計。空白は数えない */
  characters: number;
}

/** 発言者ごとの数をまとめる。多い順に並べる */
export function listCharacters(lines: StoryLine[]): CharacterSummary[] {
  const summary = new Map<string | null, CharacterSummary>();
  for (const line of lines) {
    const entry = summary.get(line.character) ?? {
      character: line.character,
      count: 0,
      characters: 0,
    };
    entry.count += 1;
    entry.characters += textLength(line.text);
    summary.set(line.character, entry);
  }
  return [...summary.values()].sort((a, b) => b.count - a.count);
}

/** 文字数。吹き出しに入るかの目安なので、空白は数えない */
export function textLength(text: string): number {
  return [...text.replace(/[\s　]/g, '')].length;
}

export interface PageTextCount {
  pageId: string;
  lines: number;
  characters: number;
  /** いちばん長いセリフの文字数。吹き出しに入るかを見るときに使う */
  longest: number;
}

export function countByPage(lines: StoryLine[], pages?: PageEntry[]): PageTextCount[] {
  return groupByPage(lines, pages).map((page) => {
    const lengths = page.lines.map((line) => textLength(line.text));
    return {
      pageId: page.pageId,
      lines: page.lines.length,
      characters: lengths.reduce((total, length) => total + length, 0),
      longest: lengths.length > 0 ? Math.max(...lengths) : 0,
    };
  });
}

/** セリフを探す。発言者名も探す対象にする */
export function searchStory(lines: StoryLine[], query: string): StoryLine[] {
  if (query === '') {
    return [];
  }
  return lines.filter(
    (line) => line.text.includes(query) || (line.character ?? '').includes(query),
  );
}

/**
 * セリフの中の語を置き換える。
 *
 * 読み取った結果ではなく元の文章を書き換える。見出しや空行、書き方の説明を
 * そのまま残すため。置き換えるのはセリフ・ト書きの本文だけで、発言者名は変えない
 */
export function replaceInStory(
  markdown: string,
  from: string,
  to: string,
): { text: string; replaced: number } {
  if (from === '') {
    return { text: markdown, replaced: 0 };
  }
  let replaced = 0;
  let pageStarted = false;

  const output = markdown.split('\n').map((raw) => {
    if (pageHeading(raw) !== null) {
      pageStarted = true;
      return raw;
    }
    if (!pageStarted || !isBody(raw)) {
      return raw;
    }
    // 行頭の空白は書き手が付けた見た目なので、崩さずに戻す
    const indent = raw.slice(0, raw.length - raw.trimStart().length);
    const body = raw.trimStart();
    const matched = /^([^:：]+[:：][ 　]*)(.*)$/.exec(body);
    const speaker = matched && splitSpeaker(body).character !== null ? matched[1] : '';
    const text = speaker === '' ? body : matched![2];
    const parts = text.split(from);
    replaced += parts.length - 1;
    return `${indent}${speaker}${parts.join(to)}`;
  });

  return { text: output.join('\n'), replaced };
}
