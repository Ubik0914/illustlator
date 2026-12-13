import { describe, expect, it, vi } from 'vitest';
import {
  appendStep,
  moveItem,
  normalizeAutoActions,
  normalizeQuickAccess,
  runSteps,
  toggleItem,
} from '@/automation/macro';
import {
  cleanWorkspaceName,
  normalizeWorkspaces,
  removeWorkspace,
  upsertWorkspace,
  type Workspace,
} from '@/automation/workspace';
import { normalizePanelLayout, normalizeSettings } from '@/storage/persistence';
import { DEFAULT_PANEL_LAYOUT, DEFAULT_SETTINGS } from '@/state/store';

describe('appendStep', () => {
  it('操作を末尾に足す', () => {
    expect(appendStep(['edit:undo'], 'select:none')).toEqual(['edit:undo', 'select:none']);
  });

  it('道具の切り替えが続くときは後のほうだけ残す', () => {
    expect(appendStep(['edit:undo', 'tool:brush'], 'tool:eraser')).toEqual([
      'edit:undo',
      'tool:eraser',
    ]);
  });

  it('オートアクションは記録しない', () => {
    expect(appendStep(['edit:undo'], 'auto:abc')).toEqual(['edit:undo']);
  });
});

describe('runSteps', () => {
  it('順に実行し、見つからない操作とオートアクションは飛ばす', () => {
    const calls: string[] = [];
    const known: Record<string, () => void> = {
      a: () => calls.push('a'),
      b: () => calls.push('b'),
    };
    const result = runSteps(['a', 'missing', 'b', 'auto:x', 'a'], (id) => known[id]);
    expect(calls).toEqual(['a', 'b', 'a']);
    expect(result).toEqual({ ran: 3, skipped: ['missing', 'auto:x'] });
  });

  it('オートアクションの id は解決そのものを呼ばない', () => {
    const resolve = vi.fn(() => undefined);
    runSteps(['auto:x'], resolve);
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe('normalizeAutoActions', () => {
  it('形の合わないもの・重なる id を落とす', () => {
    expect(
      normalizeAutoActions([
        { id: '1', name: ' 線画準備 ', steps: ['tool:brush'] },
        { id: '1', name: '重複', steps: [] },
        { id: '2', name: '', steps: [] },
        { id: '3', name: '数字入り', steps: [1] },
        null,
      ]),
    ).toEqual([{ id: '1', name: '線画準備', steps: ['tool:brush'] }]);
  });

  it('配列でなければ空', () => {
    expect(normalizeAutoActions({})).toEqual([]);
  });
});

describe('normalizeQuickAccess', () => {
  it('文字列だけを重なりなく残す', () => {
    expect(normalizeQuickAccess(['a', 1, 'b', 'a'])).toEqual(['a', 'b']);
  });
});

describe('toggleItem / moveItem', () => {
  it('あれば外し、無ければ足す', () => {
    expect(toggleItem(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleItem(['a'], 'b')).toEqual(['a', 'b']);
  });

  it('前後へ入れ替え、端では動かさない', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});

function workspace(id: string, name: string): Workspace {
  return {
    id,
    name,
    panelLayout: DEFAULT_PANEL_LAYOUT,
    settings: DEFAULT_SETTINGS,
    quickAccess: [],
  };
}

describe('workspace', () => {
  it('名前の空白を落とし、空なら null', () => {
    expect(cleanWorkspaceName('  線画用  ')).toBe('線画用');
    expect(cleanWorkspaceName('   ')).toBeNull();
    expect(cleanWorkspaceName('あ'.repeat(50))).toHaveLength(40);
  });

  it('同じ名前は id を保ったまま上書きする', () => {
    const list = [workspace('1', '線画'), workspace('2', '塗り')];
    const next = upsertWorkspace(
      list,
      { ...workspace('x', '線画'), quickAccess: ['tool:brush'] },
      () => 'new',
    );
    expect(next.map((entry) => entry.id)).toEqual(['1', '2']);
    expect(next[0].quickAccess).toEqual(['tool:brush']);
  });

  it('新しい名前は末尾に足す', () => {
    const next = upsertWorkspace([workspace('1', '線画')], workspace('x', '仕上げ'), () => 'new');
    expect(next.map((entry) => [entry.id, entry.name])).toEqual([
      ['1', '線画'],
      ['new', '仕上げ'],
    ]);
  });

  it('削除する', () => {
    expect(removeWorkspace([workspace('1', 'a'), workspace('2', 'b')], '1')).toEqual([
      workspace('2', 'b'),
    ]);
  });

  it('保存データを読める形に直す', () => {
    const restored = normalizeWorkspaces(
      [
        {
          id: '1',
          name: '線画',
          panelLayout: { left: ['layer'], right: ['color'], hidden: ['bogus'] },
          settings: { antialias: false },
          quickAccess: ['tool:brush', 3],
        },
        { id: '1', name: '重複' },
        { name: 'id なし' },
      ],
      normalizePanelLayout,
      normalizeSettings,
    );
    expect(restored).toHaveLength(1);
    expect(restored[0].panelLayout.left[0]).toBe('layer');
    expect(restored[0].panelLayout.hidden).toEqual(['quick']);
    expect(restored[0].settings).toEqual({ ...DEFAULT_SETTINGS, antialias: false });
    expect(restored[0].quickAccess).toEqual(['tool:brush']);
  });
});

describe('normalizePanelLayout', () => {
  it('壊れたデータは既定の並び', () => {
    expect(normalizePanelLayout(null)).toEqual(DEFAULT_PANEL_LAYOUT);
  });

  it('あとから増えたクイックアクセスは隠したまま補う', () => {
    const layout = normalizePanelLayout({
      left: ['color', 'history', 'toolprop'],
      right: ['page', 'brush', 'layer'],
      hidden: [],
    });
    expect(layout.left).toContain('quick');
    expect(layout.hidden).toEqual(['quick']);
  });

  it('保存時に出していたクイックアクセスは出したまま', () => {
    const layout = normalizePanelLayout({
      left: ['color', 'quick'],
      right: ['page', 'brush', 'layer'],
      hidden: [],
    });
    expect(layout.hidden).toEqual([]);
  });
});
