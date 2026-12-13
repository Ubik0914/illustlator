'use client';

import { FloatingDialog } from '@/components/FloatingDialog';
import { InfoTip } from '@/components/InfoTip';
import { tip } from '@/components/tipAttrs';
import { usePaintStore } from '@/state/store';
import { alignLayers, distributeLayers } from '@/project/alignActions';
import {
  ALIGN_LABELS,
  DISTRIBUTE_LABELS,
  type AlignKind,
  type DistributeKind,
} from '@/engine/align';

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
};

// 揃える辺を線で、絵を四角で表す
const ALIGN_ICONS: Record<AlignKind, React.ReactNode> = {
  left: (
    <>
      <path d="M2.5 2 V14" {...STROKE} />
      <rect x="4" y="4" width="8" height="3" rx="0.5" fill="currentColor" />
      <rect x="4" y="9" width="5" height="3" rx="0.5" fill="currentColor" />
    </>
  ),
  centerX: (
    <>
      <path d="M8 2 V14" {...STROKE} />
      <rect x="3" y="4" width="10" height="3" rx="0.5" fill="currentColor" opacity="0.85" />
      <rect x="5" y="9" width="6" height="3" rx="0.5" fill="currentColor" opacity="0.85" />
    </>
  ),
  right: (
    <>
      <path d="M13.5 2 V14" {...STROKE} />
      <rect x="4" y="4" width="8" height="3" rx="0.5" fill="currentColor" />
      <rect x="7" y="9" width="5" height="3" rx="0.5" fill="currentColor" />
    </>
  ),
  top: (
    <>
      <path d="M2 2.5 H14" {...STROKE} />
      <rect x="4" y="4" width="3" height="8" rx="0.5" fill="currentColor" />
      <rect x="9" y="4" width="3" height="5" rx="0.5" fill="currentColor" />
    </>
  ),
  centerY: (
    <>
      <path d="M2 8 H14" {...STROKE} />
      <rect x="4" y="3" width="3" height="10" rx="0.5" fill="currentColor" opacity="0.85" />
      <rect x="9" y="5" width="3" height="6" rx="0.5" fill="currentColor" opacity="0.85" />
    </>
  ),
  bottom: (
    <>
      <path d="M2 13.5 H14" {...STROKE} />
      <rect x="4" y="4" width="3" height="8" rx="0.5" fill="currentColor" />
      <rect x="9" y="7" width="3" height="5" rx="0.5" fill="currentColor" />
    </>
  ),
};

const DISTRIBUTE_ICONS: Record<DistributeKind, React.ReactNode> = {
  horizontal: (
    <>
      <rect x="1.5" y="5" width="3" height="6" rx="0.5" fill="currentColor" />
      <rect x="6.5" y="5" width="3" height="6" rx="0.5" fill="currentColor" />
      <rect x="11.5" y="5" width="3" height="6" rx="0.5" fill="currentColor" />
      <path d="M2 2.5 H14" {...STROKE} strokeDasharray="1.5 1.5" />
    </>
  ),
  vertical: (
    <>
      <rect x="5" y="1.5" width="6" height="3" rx="0.5" fill="currentColor" />
      <rect x="5" y="6.5" width="6" height="3" rx="0.5" fill="currentColor" />
      <rect x="5" y="11.5" width="6" height="3" rx="0.5" fill="currentColor" />
      <path d="M2.5 2 V14" {...STROKE} strokeDasharray="1.5 1.5" />
    </>
  ),
};

const ALIGN_ORDER: AlignKind[] = ['left', 'centerX', 'right', 'top', 'centerY', 'bottom'];
const DISTRIBUTE_ORDER: DistributeKind[] = ['horizontal', 'vertical'];

export function AlignDialog({ onClose }: { onClose: () => void }) {
  const notify = (message: string) => usePaintStore.getState().showNotice(message);

  return (
    <FloatingDialog
      className="align-modal"
      title={
        <>
          整列・分布
          <InfoTip>
            レイヤーを 1 枚選んでいるときは、選択範囲（無ければキャンバス）に揃えます。
            フォルダーを選ぶと、中のレイヤーどうしを揃えます。均等配置は 3 枚以上で使えます
          </InfoTip>
        </>
      }
      onCancel={onClose}
    >
      <div className="align-group-label">整列</div>
      <div className="align-grid">
        {ALIGN_ORDER.map((kind) => (
          <button key={kind} {...tip(ALIGN_LABELS[kind])} onClick={() => alignLayers(kind, notify)}>
            <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
              {ALIGN_ICONS[kind]}
            </svg>
          </button>
        ))}
      </div>
      <div className="align-group-label">分布</div>
      <div className="align-grid">
        {DISTRIBUTE_ORDER.map((kind) => (
          <button
            key={kind}
            {...tip(DISTRIBUTE_LABELS[kind])}
            onClick={() => distributeLayers(kind, notify)}
          >
            <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
              {DISTRIBUTE_ICONS[kind]}
            </svg>
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button className="primary" onClick={onClose}>
          閉じる
        </button>
      </div>
    </FloatingDialog>
  );
}
