'use client';

import { useEffect, useRef, useState } from 'react';
import { usePaintStore, createLayerCanvas, type PageDoc } from '@/state/store';
import { compositeLayers } from '@/engine/renderer';
import { history } from '@/history/history';
import {
  addBlankPage,
  deletePage,
  duplicateCurrentPage,
} from '@/project/pageActions';
import { tip, hint } from '@/components/tipAttrs';

const THUMB_LONG_SIDE = 84;

// 全解像度での合成に使う作業用。毎回作り直すと、大きなページでは
// 1 回で数十 MB の確保になるので、1 枚を使い回す
let thumbScratch: HTMLCanvasElement | null = null;

/** ページ 1 枚の見本を作る。長辺を揃えて縮めるので、縦横の比がそのまま出る */
function renderPageThumbnail(page: PageDoc): string {
  const longest = Math.max(page.width, page.height, 1);
  const width = Math.max(1, Math.round((page.width / longest) * THUMB_LONG_SIDE));
  const height = Math.max(1, Math.round((page.height / longest) * THUMB_LONG_SIDE));
  const canvas = createLayerCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  // 用紙のないページでも紙の形が分かるように、まず白を敷く
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  if (page.layers.length > 0) {
    if (!thumbScratch) {
      thumbScratch = createLayerCanvas(page.width, page.height);
    } else if (thumbScratch.width !== page.width || thumbScratch.height !== page.height) {
      thumbScratch.width = page.width;
      thumbScratch.height = page.height;
    }
    const fullCtx = thumbScratch.getContext('2d')!;
    fullCtx.clearRect(0, 0, page.width, page.height);
    compositeLayers(fullCtx, page.layers, page.width, page.height);
    ctx.drawImage(thumbScratch, 0, 0, width, height);
  }
  return canvas.toDataURL();
}

/** 見ているページの中身は store 側が最新なので、そこから見本の元を作る */
function activePageSource(page: PageDoc): PageDoc {
  const state = usePaintStore.getState();
  return {
    ...page,
    width: state.docWidth,
    height: state.docHeight,
    layers: state.layers,
    activeLayerId: state.activeLayerId,
  };
}

// 描き終わりの直後に見本を作り直すと、その分だけ画面が止まり、
// 続けて描き始めた次の線の入力とぶつかる（特に大きなページや遅い端末）。
// 少し待ち、さらに手すきの時間まで譲ってから作り直す
const THUMB_REFRESH_DELAY_MS = 300;
const THUMB_REFRESH_MAX_WAIT_MS = 2000;

/**
 * 手すきの時間に回す。描いている最中は画面の更新で手すきが来ないので、
 * 線とぶつからない。ずっと描き続けていても、上限を過ぎたら実行される。
 * requestIdleCallback の無いブラウザ（Safari など）ではそのまま実行する
 */
function runWhenIdle(task: () => void): () => void {
  if (typeof requestIdleCallback !== 'function') {
    task();
    return () => {};
  }
  const handle = requestIdleCallback(() => task(), { timeout: THUMB_REFRESH_MAX_WAIT_MS });
  return () => cancelIdleCallback(handle);
}

export function PagePanel() {
  const revision = usePaintStore((state) => state.revision);
  const pages = usePaintStore((state) => state.pages);
  const activePageId = usePaintStore((state) => state.activePageId);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 見本は絵が変わるたびに作り直すが、描き終わりと同じフレームではやらない。
  // 全解像度での合成は大きなページだと重く、そこで画面が止まると、
  // 続けて描き始めた次の線の入力とぶつかるため。
  // まだ見本の無いページ（追加・複製・読み込みの直後）だけはすぐ作る
  const thumbCacheRef = useRef<Map<string, string>>(new Map());
  const [thumbnails, setThumbnails] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const cache = thumbCacheRef.current;
    let changed = false;
    for (const id of [...cache.keys()]) {
      if (!pages.some((page) => page.id === id)) {
        cache.delete(id);
        changed = true;
      }
    }
    for (const page of pages) {
      if (!cache.has(page.id)) {
        cache.set(
          page.id,
          renderPageThumbnail(page.id === activePageId ? activePageSource(page) : page),
        );
        changed = true;
      }
    }
    if (changed) {
      setThumbnails(new Map(cache));
    }
    // 見ているページの見本は、手が止まってから作り直す
    let cancelIdle = () => {};
    const timer = window.setTimeout(() => {
      cancelIdle = runWhenIdle(() => {
        const active = pages.find((page) => page.id === activePageId);
        if (!active) {
          return;
        }
        cache.set(active.id, renderPageThumbnail(activePageSource(active)));
        setThumbnails(new Map(cache));
      });
    }, THUMB_REFRESH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      cancelIdle();
    };
  }, [pages, activePageId, revision]);

  // ページを切り替えたら、元に戻す履歴もそのページのものに切り替える
  useEffect(() => {
    if (activePageId) {
      history.switchTo(activePageId);
    }
  }, [activePageId]);

  const onDrop = (targetIndex: number) => {
    if (dragId) {
      usePaintStore.getState().movePage(dragId, targetIndex);
    }
    setDragId(null);
    setDropIndex(null);
  };

  return (
    <div className="panel">
      <div className="page-tools">
        <button onClick={addBlankPage} {...tip('ページを追加')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <rect x="3" y="2" width="10" height="12" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <path d="M8 5.5v5M5.5 8h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </button>
        <button onClick={duplicateCurrentPage} {...tip('ページを複製')}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <rect x="2" y="4" width="8" height="10" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
            <rect x="6" y="2" width="8" height="10" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        <button
          onClick={() => void deletePage(activePageId, (message) => window.confirm(message))}
          disabled={pages.length <= 1}
          {...tip('ページを削除')}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path d="M3 5h10M6.5 5V3.5h3V5M5 5l.8 9h4.4L11 5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        <span className="page-count">{pages.length} ページ</span>
      </div>
      <div className="page-list" ref={listRef}>
        {pages.map((page, index) => (
          <div
            key={page.id}
            className={`page-item ${page.id === activePageId ? 'active' : ''} ${
              page.id === dragId ? 'dragging' : ''
            } ${dropIndex === index ? 'drop-before' : ''}`}
            draggable={renamingId !== page.id}
            onDragStart={() => setDragId(page.id)}
            onDragEnd={() => {
              setDragId(null);
              setDropIndex(null);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDropIndex(index);
            }}
            onDrop={(event) => {
              event.preventDefault();
              onDrop(index);
            }}
            onClick={() => usePaintStore.getState().setActivePage(page.id)}
            onDoubleClick={() => setRenamingId(page.id)}
          >
            <span className="page-no">{index + 1}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={thumbnails.get(page.id)} alt="" />
            <div className="page-meta">
              {renamingId === page.id ? (
                <input
                  className="page-name-input"
                  autoFocus
                  defaultValue={page.name}
                  onClick={(event) => event.stopPropagation()}
                  onBlur={(event) => {
                    const name = event.target.value.trim();
                    if (name) {
                      usePaintStore.getState().renamePage(page.id, name);
                    }
                    setRenamingId(null);
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    } else if (event.key === 'Escape') {
                      setRenamingId(null);
                    }
                  }}
                />
              ) : (
                <span className="page-name" {...hint(`${page.name}（ダブルクリックで名前を変更）`)}>
                  {page.name}
                </span>
              )}
              <span className="page-size">
                {page.id === activePageId ? docWidth : page.width} ×{' '}
                {page.id === activePageId ? docHeight : page.height}
              </span>
            </div>
          </div>
        ))}
        {/* 末尾へ入れるための受け皿。最後のページの下にも落とせるようにする */}
        <div
          className={`page-drop-tail ${dropIndex === pages.length ? 'drop-before' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDropIndex(pages.length);
          }}
          onDrop={(event) => {
            event.preventDefault();
            onDrop(pages.length - 1);
          }}
        />
      </div>
    </div>
  );
}
