'use client';

import { useRef, useState } from 'react';
import { isVectorLayer, usePaintStore, type LayerData } from '@/state/store';
import { useVectorToolStore } from '@/state/vectorTool';
import { hsvToHex } from '@/util/color';
import {
  addStroke,
  deletePoint,
  eraseStrokesNear,
  findStroke,
  hitTestStroke,
  insertPoint,
  joinStrokes,
  movePoint,
  nearestPointIndex,
  newStrokeId,
  redrawStroke,
  setPointWidth,
  simplifyPoints,
  type VectorContent,
  type VectorPoint,
} from '@/engine/vector';
import { strokeToPathData } from '@/engine/vectorSvg';
import { applyVectorContent, commitVectorChange } from '@/project/vectorActions';

interface VectorOverlayProps {
  docWidth: number;
  docHeight: number;
  docTransform: string;
  scale: number;
  // 画面の移動中（Space を押している間など）は線を扱わない
  disabled: boolean;
  toDocPoint: (clientX: number, clientY: number) => { x: number; y: number };
}

// なぞった点が細かすぎると制御点が増えすぎるので、この距離（px）まで形を許して減らす
const DRAW_SIMPLIFY_TOLERANCE = 0.6;
// 押した位置から、画面上で何 px までを線・点に当たったとみなすか
const HIT_SCREEN_PX = 8;
// 描き直しで、なぞり始め・終わりが元の線から画面上で何 px 以内ならつなぐか
const REDRAW_REACH_SCREEN_PX = 24;
// 同じ点をこの時間（ms）のうちに 2 回押したらダブルクリックとみなす
const DOUBLE_TAP_MS = 400;

type Session =
  | {
      kind: 'draw';
      pointerId: number;
      layerId: string;
      points: VectorPoint[];
      color: string;
      opacity: number;
      erasing: boolean;
    }
  | {
      kind: 'drag-point';
      pointerId: number;
      layerId: string;
      before: VectorContent;
      strokeId: string;
      index: number;
      // 線幅を変えるときは、押した位置からの縦の動きで幅を変える
      startY: number;
      startWidth: number;
      moved: boolean;
      label: string;
    }
  | {
      kind: 'redraw';
      pointerId: number;
      layerId: string;
      strokeId: string;
      points: Array<{ x: number; y: number }>;
    };

/**
 * ベクターレイヤーで線を描く・直すための、キャンバスに重ねる層。
 *
 * ブラシで描いた線は絵ではなく制御点として残し、消しゴムは触れた線を線ごと消す。
 * 線修正ツールでは、制御点の移動・追加・削除、線幅、つなぎ、描き直しを行う。
 * 扱わないときは押した操作をそのまま下のキャンバスへ通す
 */
export function VectorOverlay({
  docWidth,
  docHeight,
  docTransform,
  scale,
  disabled,
  toDocPoint,
}: VectorOverlayProps) {
  const tool = usePaintStore((state) => state.tool);
  const layer = usePaintStore(
    (state) => state.layers.find((entry) => entry.id === state.activeLayerId) ?? null,
  );
  const mode = useVectorToolStore((state) => state.mode);
  const selectedStrokeId = useVectorToolStore((state) => state.selectedStrokeId);
  const selectedPointIndex = useVectorToolStore((state) => state.selectedPointIndex);
  const sessionRef = useRef<Session | null>(null);
  // ダブルクリックを見分けるため、前に点を押した時刻と点を覚えておく。
  // pointerdown にはクリック回数が入らないので、自分で数える
  const lastPointTapRef = useRef<{ strokeId: string; index: number; time: number } | null>(null);
  const [, setTick] = useState(0);
  const redraw = () => setTick((tick) => tick + 1);

  const vectorLayer: LayerData | null = layer && isVectorLayer(layer) ? layer : null;
  const handles = tool === 'brush' || tool === 'eraser' || tool === 'vector';
  if (!vectorLayer || !handles || docWidth === 0) {
    return null;
  }
  const content = vectorLayer.vector!;
  const hitTolerance = HIT_SCREEN_PX / scale;

  const accepts = (event: React.PointerEvent) => {
    if (disabled || event.altKey) {
      return false;
    }
    const isPenContact = event.pointerType === 'pen' && (event.button === 0 || event.button === 5);
    return event.button === 0 || isPenContact;
  };

  const cancelSession = () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session?.kind === 'drag-point') {
      applyVectorContent(session.layerId, session.before);
    }
    redraw();
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (sessionRef.current) {
      // 2 本目の指は画面の拡大・回転に使うので、描きかけの線は捨てる
      if (event.pointerType === 'touch' && sessionRef.current.pointerId !== event.pointerId) {
        cancelSession();
      }
      return;
    }
    if (!accepts(event) || !vectorLayer.visible) {
      return;
    }
    const point = toDocPoint(event.clientX, event.clientY);
    const state = usePaintStore.getState();
    const vectorTool = useVectorToolStore.getState();
    if (tool === 'brush' || tool === 'eraser') {
      const erasing = tool === 'eraser' || (event.pointerType === 'pen' && (event.buttons & 32) !== 0);
      const pressure = event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 1;
      sessionRef.current = {
        kind: 'draw',
        pointerId: event.pointerId,
        layerId: vectorLayer.id,
        points: [{ ...point, w: widthFor(pressure) }],
        color: hsvToHex(state.color),
        opacity: state.brushOpacity,
        erasing,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      redraw();
      return;
    }
    // ここからは線修正ツール
    if (vectorTool.mode === 'redraw') {
      const target = vectorTool.selectedStrokeId
        ? findStroke(content, vectorTool.selectedStrokeId)
        : undefined;
      if (!target) {
        // 描き直す線をまだ選んでいなければ、押した線を選ぶ
        const hit = hitTestStroke(content, point.x, point.y, hitTolerance);
        vectorTool.select(hit ? hit.strokeId : null);
        if (!hit) {
          state.showNotice('描き直す線を選んでから、なぞってください');
        }
        return;
      }
      sessionRef.current = {
        kind: 'redraw',
        pointerId: event.pointerId,
        layerId: vectorLayer.id,
        strokeId: target.id,
        points: [point],
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      redraw();
      return;
    }
    if (vectorTool.mode === 'join') {
      const hit = hitTestStroke(content, point.x, point.y, hitTolerance);
      if (!hit) {
        vectorTool.select(null);
        return;
      }
      const first = vectorTool.selectedStrokeId;
      if (!first || first === hit.strokeId || !findStroke(content, first)) {
        vectorTool.select(hit.strokeId);
        return;
      }
      commitVectorChange(vectorLayer.id, content, joinStrokes(content, first, hit.strokeId), '線のつなぎ');
      vectorTool.select(first);
      return;
    }
    // 制御点・線幅: まず選んでいる線の制御点を探し、無ければ線を探す
    const selected = vectorTool.selectedStrokeId
      ? findStroke(content, vectorTool.selectedStrokeId)
      : undefined;
    const pointIndex = selected ? nearestPointIndex(selected, point.x, point.y, hitTolerance) : -1;
    if (selected && pointIndex >= 0) {
      const lastTap = lastPointTapRef.current;
      const now = performance.now();
      const isDoubleTap =
        lastTap !== null &&
        lastTap.strokeId === selected.id &&
        lastTap.index === pointIndex &&
        now - lastTap.time < DOUBLE_TAP_MS;
      lastPointTapRef.current = isDoubleTap ? null : { strokeId: selected.id, index: pointIndex, time: now };
      if (vectorTool.mode === 'point' && isDoubleTap) {
        // ダブルクリックで点を消す
        vectorTool.select(selected.id, null);
        commitVectorChange(vectorLayer.id, content, deletePoint(content, selected.id, pointIndex), '制御点の削除');
        return;
      }
      vectorTool.select(selected.id, pointIndex);
      startPointDrag(event, selected.id, pointIndex, content, point.y, vectorTool.mode === 'width' ? '線幅の変更' : '制御点の移動');
      return;
    }
    if (selected && vectorTool.mode === 'point') {
      // 選んでいる線の上を押したら、そこに点を足してそのまま動かせるようにする
      const hit = hitTestStroke({ strokes: [selected] }, point.x, point.y, hitTolerance);
      if (hit && selected.points.length >= 2) {
        const inserted = insertPoint(content, selected.id, hit.segment, hit.t);
        if (inserted.index >= 0) {
          applyVectorContent(vectorLayer.id, inserted.content);
          vectorTool.select(selected.id, inserted.index);
          startPointDrag(event, selected.id, inserted.index, content, point.y, '制御点の追加');
          return;
        }
      }
    }
    const hit = hitTestStroke(content, point.x, point.y, hitTolerance);
    vectorTool.select(hit ? hit.strokeId : null);
  };

  const widthFor = (pressure: number) => {
    const state = usePaintStore.getState();
    const base = state.brushSize;
    return Math.max(0.5, state.pressureSize ? base * Math.max(0.05, pressure) : base);
  };

  const startPointDrag = (
    event: React.PointerEvent<SVGSVGElement>,
    strokeId: string,
    index: number,
    before: VectorContent,
    startY: number,
    label: string,
  ) => {
    const current = usePaintStore.getState().layers.find((entry) => entry.id === vectorLayer.id);
    const stroke = current?.vector ? findStroke(current.vector, strokeId) : undefined;
    sessionRef.current = {
      kind: 'drag-point',
      pointerId: event.pointerId,
      layerId: vectorLayer.id,
      before,
      strokeId,
      index,
      startY,
      startWidth: stroke?.points[index]?.w ?? 1,
      // 点を足しただけでも変更として残す
      moved: label === '制御点の追加',
      label,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    const point = toDocPoint(event.clientX, event.clientY);
    if (session.kind === 'draw') {
      const pressure = event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 1;
      const last = session.points[session.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) < 0.5) {
        return;
      }
      session.points.push({ ...point, w: widthFor(pressure) });
      redraw();
      return;
    }
    if (session.kind === 'redraw') {
      session.points.push(point);
      redraw();
      return;
    }
    const current = usePaintStore.getState().layers.find((entry) => entry.id === session.layerId);
    if (!current?.vector) {
      return;
    }
    session.moved = true;
    if (useVectorToolStore.getState().mode === 'width') {
      // 上へ動かすと太く、下へ動かすと細くする
      const width = session.startWidth + (session.startY - point.y) * 0.5;
      applyVectorContent(session.layerId, setPointWidth(current.vector, session.strokeId, session.index, width));
    } else {
      applyVectorContent(session.layerId, movePoint(current.vector, session.strokeId, session.index, point.x, point.y));
    }
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    sessionRef.current = null;
    if (event.nativeEvent.type === 'pointercancel') {
      if (session.kind === 'drag-point') {
        applyVectorContent(session.layerId, session.before);
      }
      redraw();
      return;
    }
    const current = usePaintStore.getState().layers.find((entry) => entry.id === session.layerId);
    if (!current?.vector) {
      redraw();
      return;
    }
    const before = current.vector;
    if (session.kind === 'draw') {
      if (session.erasing) {
        const radius = usePaintStore.getState().brushSize / 2;
        commitVectorChange(session.layerId, before, eraseStrokesNear(before, session.points, radius), 'ベクター消去');
      } else {
        const points = simplifyPoints(session.points, DRAW_SIMPLIFY_TOLERANCE);
        commitVectorChange(
          session.layerId,
          before,
          addStroke(before, {
            id: newStrokeId(),
            color: session.color,
            opacity: session.opacity,
            points,
          }),
          'ベクター線を描く',
        );
      }
    } else if (session.kind === 'redraw') {
      const drawn = simplifyPoints(
        session.points.map((point) => ({ ...point, w: 1 })),
        DRAW_SIMPLIFY_TOLERANCE,
      );
      const after = redrawStroke(before, session.strokeId, drawn, REDRAW_REACH_SCREEN_PX / scale);
      if (after === before) {
        usePaintStore.getState().showNotice('元の線の近くから描き始めるか、近くで描き終えてください');
      }
      commitVectorChange(session.layerId, before, after, '線の描き直し');
    } else if (session.moved) {
      commitVectorChange(session.layerId, session.before, before, session.label);
    }
    redraw();
  };

  const session = sessionRef.current;
  const selectedStroke = selectedStrokeId ? findStroke(content, selectedStrokeId) : undefined;
  const handleSize = 7 / scale;
  const thin = 1 / scale;

  return (
    <svg
      className="vector-overlay"
      width={docWidth}
      height={docHeight}
      style={{ transform: docTransform, pointerEvents: disabled ? 'none' : 'auto' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <rect width={docWidth} height={docHeight} fill="transparent" />
      {tool === 'vector' &&
        content.strokes.map((stroke) => (
          <path
            key={stroke.id}
            className={`vector-guide ${stroke.id === selectedStrokeId ? 'selected' : ''}`}
            d={strokeToPathData(stroke.points)}
            strokeWidth={(stroke.id === selectedStrokeId ? 2 : 1) * thin}
          />
        ))}
      {tool === 'vector' &&
        selectedStroke &&
        (mode === 'point' || mode === 'width') &&
        selectedStroke.points.map((point, index) => (
          <rect
            key={index}
            className={`vector-handle ${index === selectedPointIndex ? 'selected' : ''}`}
            x={point.x - handleSize / 2}
            y={point.y - handleSize / 2}
            width={handleSize}
            height={handleSize}
            strokeWidth={thin}
          />
        ))}
      {tool === 'vector' && selectedStroke && mode === 'width' && selectedPointIndex !== null && selectedStroke.points[selectedPointIndex] && (
        <circle
          className="vector-width-ring"
          cx={selectedStroke.points[selectedPointIndex].x}
          cy={selectedStroke.points[selectedPointIndex].y}
          r={selectedStroke.points[selectedPointIndex].w / 2}
          strokeWidth={thin}
        />
      )}
      {session?.kind === 'draw' && (
        <polyline
          className={session.erasing ? 'vector-erase-preview' : undefined}
          points={session.points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          stroke={session.erasing ? undefined : session.color}
          strokeOpacity={session.erasing ? undefined : session.opacity}
          strokeWidth={session.erasing ? usePaintStore.getState().brushSize : session.points[0].w}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {session?.kind === 'redraw' && (
        <polyline
          className="vector-redraw-preview"
          points={session.points.map((point) => `${point.x},${point.y}`).join(' ')}
          strokeWidth={2 * thin}
        />
      )}
    </svg>
  );
}
