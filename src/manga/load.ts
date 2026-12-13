/**
 * YAML の文字列を読み取り、作品プロジェクトとして組み立てる。
 *
 * 読み取りと検証をここで一本にまとめておくと、呼び出し側は
 * 「文字列を渡して、通ったか誤りの一覧かを受け取る」だけで済む
 */

import { parse as parseYaml } from 'yaml';
import {
  validatePages,
  validateProjectConfig,
  type PageEntry,
  type ProjectConfig,
  type ValidationIssue,
  type ValidationResult,
} from './schema';

export interface MangaProject {
  config: ProjectConfig;
  pages: PageEntry[];
}

function readYaml(path: string, text: string): { value: unknown; issue: ValidationIssue | null } {
  try {
    return { value: parseYaml(text), issue: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { value: null, issue: { path, message: `YAML として読めません: ${message}` } };
  }
}

/**
 * project.yaml と pages.yaml の中身から、作品プロジェクトを組み立てる
 *
 * @param projectYaml project.yaml の中身
 * @param pagesYaml pages.yaml の中身。ファイルが無い場合は undefined を渡す
 */
export function loadProject(
  projectYaml: string,
  pagesYaml?: string,
): ValidationResult<MangaProject> {
  const issues: ValidationIssue[] = [];

  const projectRaw = readYaml('project.yaml', projectYaml);
  if (projectRaw.issue) {
    return { ok: false, value: null, issues: [projectRaw.issue] };
  }
  const config = validateProjectConfig(projectRaw.value);
  issues.push(...config.issues);

  let pages: PageEntry[] = [];
  if (pagesYaml !== undefined) {
    const pagesRaw = readYaml('pages.yaml', pagesYaml);
    if (pagesRaw.issue) {
      issues.push(pagesRaw.issue);
    } else {
      // 状態名の検査には project.yaml の内容が要る。project 側が通らなかった
      // ときは状態名の検査だけ省き、それ以外の誤りは拾えるようにする
      const result = validatePages(pagesRaw.value, config.ok ? config.value.statuses : undefined);
      issues.push(...result.issues);
      if (result.ok) {
        pages = result.value;
      }
    }
  }

  if (issues.length > 0 || !config.ok) {
    return { ok: false, value: null, issues };
  }
  return { ok: true, value: { config: config.value, pages }, issues: [] };
}

/** 見つかった誤りを、人が読める 1 行ずつの文字列にする */
export function formatIssues(issues: ValidationIssue[]): string[] {
  return issues.map((issue) => `${issue.path}: ${issue.message}`);
}
