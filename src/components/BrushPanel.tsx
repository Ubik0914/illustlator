'use client';

import { useMemo, useState } from 'react';
import { usePaintStore } from '@/state/store';
import { renderTipThumbnail } from '@/abr/tip';
import { saveBrushes } from '@/storage/persistence';
import { groupByCategory } from '@/engine/brushCategories';
import { tip, hint } from '@/components/tipAttrs';

export function BrushPanel() {
  const brushes = usePaintStore((state) => state.brushes);
  const activeBrushId = usePaintStore((state) => state.activeBrushId);
  const setActiveBrush = usePaintStore((state) => state.setActiveBrush);
  const setBrushes = usePaintStore((state) => state.setBrushes);
  // 閉じたカテゴリだけを覚える。既定はすべて開いた状態
  const [collapsed, setCollapsed] = useState<string[]>([]);

  const thumbnails = useMemo(() => {
    const map = new Map<string, string>();
    for (const brush of brushes) {
      map.set(brush.id, renderTipThumbnail(brush.tip).toDataURL());
    }
    return map;
  }, [brushes]);

  const groups = useMemo(() => groupByCategory(brushes), [brushes]);

  const removeBrush = (id: string) => {
    const remaining = brushes.filter((brush) => brush.id !== id);
    setBrushes(remaining);
    if (activeBrushId === id && remaining.length > 0) {
      setActiveBrush(remaining[0].id);
    }
    void saveBrushes(remaining);
  };

  const toggle = (id: string) => {
    setCollapsed((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  };

  return (
    <div className="panel">
      <div className="brush-list">
        {groups.map((group) => {
          const isCollapsed = collapsed.includes(group.info.id);
          // 閉じたカテゴリの中に選んでいるブラシがあると、何を使っているか
          // 分からなくなる。そのときは見出しに名前を出す
          const activeInside = group.items.find((brush) => brush.id === activeBrushId);
          return (
            <div key={group.info.id} className="brush-group">
              <button
                className={`brush-group-head ${isCollapsed ? 'collapsed' : ''}`}
                onClick={() => toggle(group.info.id)}
                {...hint(group.info.note)}
              >
                <span className="brush-group-arrow" aria-hidden="true">
                  {isCollapsed ? '▶' : '▼'}
                </span>
                <span className="brush-group-label">{group.info.label}</span>
                <span className="brush-group-count">
                  {isCollapsed && activeInside ? activeInside.name : group.items.length}
                </span>
              </button>
              {!isCollapsed &&
                group.items.map((brush) => (
                  <div
                    key={brush.id}
                    className={`brush-item ${brush.id === activeBrushId ? 'active' : ''}`}
                    onClick={() => setActiveBrush(brush.id)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={thumbnails.get(brush.id)} alt="" />
                    <span className="brush-name" {...hint(brush.name)}>
                      {brush.name}
                    </span>
                    {!brush.builtin && (
                      <button
                        className="brush-del"
                        {...tip('このブラシを削除')}
                        onClick={(event) => {
                          event.stopPropagation();
                          removeBrush(brush.id);
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
