import type { AppSettings, PanelLayout } from '@/state/store';

/**
 * 名前を付けてしまっておく、画面の組み方。
 * パネルの並び・幅・表示と、環境設定・クイックアクセスの並びを持つ
 */
export interface Workspace {
  id: string;
  name: string;
  panelLayout: PanelLayout;
  settings: AppSettings;
  quickAccess: string[];
}

export const WORKSPACE_NAME_MAX = 40;

/** 名前の前後の空白を落とし、長すぎるものは切る。空なら null */
export function cleanWorkspaceName(name: string): string | null {
  const trimmed = name.trim().slice(0, WORKSPACE_NAME_MAX);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 保存されていた一覧を読める形に直す。
 * パネルの並びと設定の直し方は保存の側と同じものを使うため、外から受け取る
 */
export function normalizeWorkspaces(
  raw: unknown,
  normalizeLayout: (value: unknown) => PanelLayout,
  normalizeSettings: (value: unknown) => AppSettings,
): Workspace[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: Workspace[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const name = typeof record.name === 'string' ? cleanWorkspaceName(record.name) : null;
    if (typeof record.id !== 'string' || seenIds.has(record.id) || !name) {
      continue;
    }
    seenIds.add(record.id);
    result.push({
      id: record.id,
      name,
      panelLayout: normalizeLayout(record.panelLayout),
      settings: normalizeSettings(record.settings),
      quickAccess: Array.isArray(record.quickAccess)
        ? record.quickAccess.filter((item): item is string => typeof item === 'string')
        : [],
    });
  }
  return result;
}

/** 同じ名前があれば中身を差し替え、無ければ末尾に足す */
export function upsertWorkspace(
  list: Workspace[],
  entry: Omit<Workspace, 'id'>,
  makeId: () => string,
): Workspace[] {
  const index = list.findIndex((workspace) => workspace.name === entry.name);
  if (index >= 0) {
    return list.map((workspace, position) =>
      position === index ? { ...entry, id: workspace.id } : workspace,
    );
  }
  return [...list, { ...entry, id: makeId() }];
}

export function removeWorkspace(list: Workspace[], id: string): Workspace[] {
  return list.filter((workspace) => workspace.id !== id);
}
