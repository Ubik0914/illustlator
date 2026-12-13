/**
 * オートアクション（記録した操作の並び）とクイックアクセス（並べておく操作）の、
 * 画面にも保存にも依らない部分。操作は id の文字列だけで持つ
 */

export interface AutoAction {
  id: string;
  name: string;
  steps: string[];
}

/** クイックアクセスに置いたオートアクションは、この接頭辞＋オートアクションの id で表す */
export const AUTO_ACTION_PREFIX = 'auto:';

/** 道具の切り替えの操作 id の接頭辞。続けて切り替えたときは最後の 1 回だけ残す */
export const TOOL_COMMAND_PREFIX = 'tool:';

export const AUTO_ACTION_NAME_MAX = 40;
export const AUTO_ACTION_STEP_MAX = 200;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function normalizeAutoActions(raw: unknown): AutoAction[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: AutoAction[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== 'string' || seenIds.has(record.id)) {
      continue;
    }
    if (typeof record.name !== 'string' || record.name.trim() === '') {
      continue;
    }
    if (!isStringArray(record.steps)) {
      continue;
    }
    seenIds.add(record.id);
    result.push({
      id: record.id,
      name: record.name.trim().slice(0, AUTO_ACTION_NAME_MAX),
      steps: record.steps.slice(0, AUTO_ACTION_STEP_MAX),
    });
  }
  return result;
}

/** 文字列だけを、重なりを除いて残す */
export function normalizeQuickAccess(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

/** 記録中の並びに 1 つ足す。道具の切り替えが続くときは、後のほうで置き換える */
export function appendStep(steps: string[], id: string): string[] {
  if (id.startsWith(AUTO_ACTION_PREFIX) || steps.length >= AUTO_ACTION_STEP_MAX) {
    return steps;
  }
  const last = steps[steps.length - 1];
  if (last !== undefined && last.startsWith(TOOL_COMMAND_PREFIX) && id.startsWith(TOOL_COMMAND_PREFIX)) {
    return [...steps.slice(0, -1), id];
  }
  return [...steps, id];
}

/**
 * 並びを順に実行する。見つからない操作は飛ばして数える。
 * オートアクションの中からオートアクションは呼ばない（自分を呼んで止まらなくなるため）
 */
export function runSteps(
  steps: string[],
  resolve: (id: string) => (() => void) | undefined,
): { ran: number; skipped: string[] } {
  let ran = 0;
  const skipped: string[] = [];
  for (const id of steps) {
    const run = id.startsWith(AUTO_ACTION_PREFIX) ? undefined : resolve(id);
    if (!run) {
      skipped.push(id);
      continue;
    }
    run();
    ran += 1;
  }
  return { ran, skipped };
}

/** 一覧にあれば外し、無ければ末尾に足す */
export function toggleItem(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/** index の項目を 1 つ前（-1）か後ろ（1）へ動かす。端では動かさない */
export function moveItem<T>(list: T[], index: number, direction: 1 | -1): T[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
