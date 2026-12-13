'use client';

import { usePaintStore, type LineRulerConfig } from '@/state/store';
import { SliderRow } from '@/components/SliderRow';
import { InfoTip } from '@/components/InfoTip';

const LINE_RULER_KINDS = [
  { kind: null, label: 'なし' },
  { kind: 'line', label: '直線' },
  { kind: 'curve', label: '曲線' },
] as const;

function defaultRulerPoints(kind: LineRulerConfig['kind'], docWidth: number, docHeight: number) {
  const y = docHeight / 2;
  if (kind === 'line') {
    return [
      { x: docWidth * 0.2, y },
      { x: docWidth * 0.8, y },
    ];
  }
  return [
    { x: docWidth * 0.2, y },
    { x: docWidth / 2, y: docHeight * 0.25 },
    { x: docWidth * 0.8, y },
  ];
}

/** 直線定規・曲線定規の設定 */
export function LineRulerProps() {
  const lineRuler = usePaintStore((state) => state.lineRuler);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  const selectKind = (kind: LineRulerConfig['kind'] | null) => {
    if (kind === null) {
      store.setLineRuler(null);
      return;
    }
    if (lineRuler?.kind === kind) {
      return;
    }
    store.setLineRuler({
      kind,
      visible: true,
      points: defaultRulerPoints(kind, docWidth, docHeight),
    });
  };

  return (
    <>
      <div className="tool-name-caption">
        直線・曲線定規
        <InfoTip>
          キャンバス上のハンドルをドラッグして端や曲がり具合を動かせます。定規の近くから描き始めたブラシ・消しゴムのストロークが、定規の上に沿います。離れた場所から描いた線はそのまま描けます。
        </InfoTip>
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {LINE_RULER_KINDS.map((entry) => (
          <button
            key={entry.label}
            className={(lineRuler?.kind ?? null) === entry.kind ? 'active' : ''}
            onClick={() => selectKind(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {lineRuler && (
        <label className="prop-check">
          <input
            type="checkbox"
            checked={lineRuler.visible}
            onChange={(event) => store.updateLineRuler({ visible: event.target.checked })}
          />
          定規を表示
        </label>
      )}
    </>
  );
}

/** 流線定規の設定 */
export function ParallelGuideProps() {
  const guide = usePaintStore((state) => state.parallelGuide);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  const toggle = () => {
    if (guide) {
      store.setParallelGuide(null);
      return;
    }
    store.setParallelGuide({
      visible: true,
      angle: 0,
      center: { x: docWidth / 2, y: docHeight / 2 },
    });
  };

  return (
    <>
      <div className="tool-name-caption">
        流線定規
        <InfoTip>
          ブラシ・消しゴムのストロークが、描き始めた点を通る決まった向きの直線へ拘束されます。どこから描いても平行な線になります。キャンバス上の白いハンドルをドラッグして向きを変えられます。
        </InfoTip>
      </div>
      <label className="prop-check">
        <input type="checkbox" checked={!!guide} onChange={toggle} />
        流線定規を使う
      </label>
      {guide && (
        <>
          <SliderRow
            label="角度"
            min={0}
            max={179}
            value={Math.round(guide.angle)}
            unit="°"
            onChange={(next) => store.updateParallelGuide({ angle: next })}
          />
          <label className="prop-check">
            <input
              type="checkbox"
              checked={guide.visible}
              onChange={(event) => store.updateParallelGuide({ visible: event.target.checked })}
            />
            定規を表示
          </label>
        </>
      )}
    </>
  );
}
