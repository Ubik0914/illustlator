'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  usePaintStore,
  createLayer,
  findPaperLayerId,
  isTextLayer,
  isVectorLayer,
  isSourceLayer,
  type LayerData,
  type ToolId,
  type GradientKind,
  type GradientStyle,
} from '@/state/store';
import { toolCursorIcon } from '@/components/ToolBar';
import { VectorOverlay } from '@/components/VectorOverlay';
import {
  createPaperGrain,
  softenGrain,
  applyPressure,
  resolveFeel,
  BrushStamper,
  type BrushFeel,
} from '@/engine/brush';
import { hint } from '@/components/tipAttrs';
import { renderTextLayer, textBounds, textLayerName, type TextContent } from '@/engine/text';
import { StrokeCurve, StrokeSpacer, StrokeStabilizer, taperFactors, type StampPoint } from '@/engine/stroke';
import { DocumentRenderer, compositeLayers } from '@/engine/renderer';
import { computeFillMask } from '@/engine/fill';
import { contourFillPixels, polygonCoverage, type Rgba } from '@/engine/lassoFill';
import { boxBlurRegion } from '@/engine/blur';
import {
  blendDab,
  createSmudgeCarry,
  dabRect,
  smudgeDab,
  type MixKind,
  type SmudgeCarry,
} from '@/engine/mix';
import { cloneDab, cloneOffset } from '@/engine/clone';
import {
  dynamicsOpacityScale,
  dynamicsSizeScale,
  hasDynamics,
  speedAmount,
  tiltAmount,
  type BrushDynamics,
} from '@/engine/dynamics';
import { createTextureTile, type PaperTextureKind } from '@/engine/texture';
import { liquifyPadding, liquifyRegion, type LiquifyMode } from '@/engine/liquify';
import { shapeOutline, type ShapeKind, type ShapePoint } from '@/engine/shapes';
import { symmetryCopies } from '@/engine/symmetry';
import { angleFromCenter, projectOntoRay } from '@/engine/perspective';
import { LineRulerOverlay, ParallelGuideOverlay } from '@/components/RulerOverlay';
import { lineRulerSnap, parallelRulerSnap, type RulerSnap } from '@/engine/rulers';
import { inputLog, describePointer, describeTarget } from '@/debug/inputLog';
import { drawText } from '@/engine/text';
import {
  copySelection,
  currentTextStyle,
  cutSelection,
  pasteFromData,
} from '@/project/clipboardActions';
import {
  rectSelection,
  ellipseSelection,
  lassoSelection,
  fullSelection,
  invertSelection,
  selectionFromMask,
  unionSelections,
  subtractSelections,
  isPolylineClosing,
  strokeSelection,
  paintSelection,
  type SelectionState,
} from '@/engine/selection';
import {
  quadFromRect,
  quadBounds,
  quadCenter,
  quadWidth,
  quadHeight,
  setQuadSize,
  rotateQuad,
  translateQuad,
  scaleQuadFrom,
  flipQuad,
  drawWarped,
  createMeshGrid,
  meshBounds,
  translateMesh,
  flipMesh,
  drawMeshWarped,
  type Quad,
  type MeshGrid,
  type TransformPoint,
} from '@/engine/transform';
import type { KeyAction } from '@/config/keymap';
import { saveColorHistory } from '@/storage/persistence';
import { history, createStrokeEntry } from '@/history/history';
import { applyAlphaLock } from '@/engine/alphaLock';
import { hexToHsv, hsvToHex, hsvToRgb, rgbToHsv } from '@/util/color';

interface StampTarget {
  bufferCtx: CanvasRenderingContext2D;
  // 紙の目を乗せ直す必要がある範囲（鉛筆などのざらついたブラシでのみ使う）。
  // 毎回キャンバス全面を作り直すと 1 フレームあたり 10ms ほどかかるため、
  // 前回からスタンプを置いた範囲だけを塗り直す
  texMinX?: number;
  texMinY?: number;
  texMaxX?: number;
  texMaxY?: number;
  stamper: BrushStamper;
  baseSize: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
  // 道具ごとの書き味。筆圧の効き方や、置くたびのばらつきをここから読む
  feel: BrushFeel;
  // 筆圧のほかの影響元（傾き・速さ・ランダム）。使わないときは持たない
  dynamics?: BrushDynamics;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface StrokeSession extends StampTarget {
  pointerId: number;
  layer: LayerData;
  buffer: HTMLCanvasElement;
  spacer: StrokeSpacer;
  stabilizer: StrokeStabilizer;
  curve: StrokeCurve;
  erasing: boolean;
  opacity: number;
  isPen: boolean;
  stampCount: number;
  firstX: number;
  firstY: number;
  maxRawPressure: number;
  // タップ・極小ストロークの太さ算出用に、観測した生の筆圧の合計値を保持する
  // （pressureSamples で割った平均値を使う。単一サンプルの跳ね上がりや、リフト
  // オフ直前の一瞬の落ち込みに引っ張られないようにするため）。
  // センサーが立ち上がる前の pressure === 0 は「筆圧が弱い」のではなく
  // 「まだ検知できていない」サンプルなので、平均が不当に下がらないよう
  // 合計にもサンプル数にも数えない
  pressureSum: number;
  pressureSamples: number;
  // 直近に実際に検知できた筆圧。ペンが浮いて pressure === 0 になったときに
  // 既定値へ跳ねさせず、この値を維持するために使う
  lastSensedPressure: number;
  startTime: number;
  // この接触が始まった pointerdown の event.timeStamp。同じ pointerId を
  // 使い回す端末で、前の接触から遅れて届いた pointerup を見分けるために使う
  downTimeStamp: number;
  pathLength: number;
  lastX: number;
  lastY: number;
  recordedPoints: StampPoint[];
  // ペン入力の描き始めウォームアップ。筆圧センサーが立ち上がるまでの
  // 短い間はスタンプを保留し、実際の筆圧を観測してから描く
  pendingStamps: StampPoint[] | null;
  inputSamples: number;
  taperIn: number;
  taperOut: number;
  strokeDistance: number;
  lastStampX: number | null;
  lastStampY: number | null;
  // 線画参照レイヤーの輪郭内に描画を制限するためのマスク（未設定時は null）
  referenceMask?: HTMLCanvasElement | null;
  // 紙の目のタイル。設定されていると、線に紙のざらつきを乗せて描く
  grainTile?: HTMLCanvasElement | null;
  // 押すたびに先端の向きをばらつかせるか
  rotateJitter?: boolean;
  // 紙の目を乗せた表示・確定用のバッファ
  textured?: HTMLCanvasElement | null;
  // 影響元「速さ」のための、直前の入力の時刻と、ならした速さ
  lastInputTs?: number;
  smoothedSpeed?: number;
  // 定規が有効な場合、ストローク開始点で決めた沿わせ方。
  // 有効な間は以降の入力点をこの関数で定規の上へ移してから手ブレ補正へ渡す
  snapTo?: RulerSnap | null;
}

interface ShapeSession extends StampTarget {
  pointerId: number;
  layer: LayerData;
  buffer: HTMLCanvasElement;
  kind: ShapeKind;
  start: ShapePoint;
  end: ShapePoint;
  control: ShapePoint | null;
  phase: 'drag' | 'bend';
  constrain: boolean;
  opacity: number;
  spacingPx: number;
}

interface GradientSession {
  pointerId: number;
  layer: LayerData;
  buffer: HTMLCanvasElement;
  bufferCtx: CanvasRenderingContext2D;
  kind: GradientKind;
  style: GradientStyle;
  bgColor: string;
  start: ShapePoint;
  end: ShapePoint;
  opacity: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SelectSession {
  pointerId: number;
  kind: 'rect' | 'ellipse' | 'lasso' | 'pen' | 'penErase';
  start: ShapePoint;
  end: ShapePoint;
  points: ShapePoint[];
  // 選択ペン・選択消しの太さ
  size: number;
}

// 折れ線選択で打った点。押すたびに 1 点ずつ増え、最初の点を押すか
// ダブルクリック・Enter で閉じる
interface PolylineSession {
  points: ShapePoint[];
  hover: ShapePoint | null;
  lastDownAt: number;
}

// 折れ線選択を閉じる判定に使う、最初の点からの距離（画面上の px）
const POLYLINE_CLOSE_SCREEN_PX = 10;
const POLYLINE_DOUBLE_CLICK_MS = 350;
const QUICK_MASK_TINT = 'rgba(255, 40, 40, 0.45)';
const QUICK_MASK_NOTICE = 'クイックマスク中はブラシ・消しゴムで選択範囲を描きます';

// 投げ縄塗り・等高線塗りで、囲んでいる途中の線
interface LassoFillSession {
  pointerId: number;
  kind: 'lasso' | 'contour';
  points: ShapePoint[];
}

interface BlurSession {
  pointerId: number;
  layer: LayerData;
  // 色混ぜの種類か、コピースタンプか
  kind: MixKind | 'clone';
  spacer: StrokeSpacer;
  size: number;
  strength: number;
  // 指先で引きずっている色
  carry: SmudgeCarry | null;
  // コピースタンプの写し元の画素と、写すときのずれ
  cloneSource: Uint8ClampedArray | null;
  cloneOffset: { x: number; y: number } | null;
  before: ImageData;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  // 液状化のときだけ持つ。前のスタンプの位置から、押し流す向きを決める
  liquify?: { mode: LiquifyMode; lastX: number | null; lastY: number | null };
}

const MIX_HISTORY_LABELS: Record<MixKind | 'clone', string> = {
  blur: 'ぼかし',
  smudge: '指先',
  blend: '色混ぜ',
  clone: 'コピースタンプ',
};

interface PickSession {
  pointerId: number;
  composite: Uint8ClampedArray;
  width: number;
  height: number;
  hex: string | null;
}

interface PickPreview {
  x: number;
  y: number;
  hex: string;
}

// 角をつかんだときの動き方。
// 'distort' は角だけを動かして形をゆがめる、'scale' は向かいの角を軸に
// 縦横の比を保ったまま大きさを変える
type CornerAction = 'distort' | 'scale';

interface TransformSession {
  layer: LayerData;
  source: HTMLCanvasElement;
  backup: ImageData;
  origBounds: { x: number; y: number; width: number; height: number };
  quad: Quad;
  mode: 'free' | 'mesh';
  cornerAction: CornerAction;
  mesh: MeshGrid | null;
}

type CornerKey = 'tl' | 'tr' | 'br' | 'bl';

interface TransformDrag {
  pointerId: number;
  type: 'move' | 'corner' | 'rotate' | 'mesh-point';
  corner?: CornerKey;
  meshIndex?: number;
  startQuad: Quad;
  startMesh?: MeshGrid;
  startDoc: TransformPoint;
  startAngle: number;
}

interface PanSession {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startViewX: number;
  startViewY: number;
}

const MIN_SCALE = 0.03;
// 直線定規・曲線定規へ沿わせるのは、描き始めが画面上でこの距離より定規に近いとき
const LINE_RULER_SNAP_SCREEN_PX = 40;
const MAX_SCALE = 16;
const PEN_WARMUP_MS = 40;
const PEN_WARMUP_SAMPLES = 4;
// ペンから届いた筆圧がこの値以下なら、まだ筆圧を読み取れていないとみなす
const PRESSURE_SENSED_MIN = 0.03;
// この時間ずっと動きがない指は、離したことが伝わらなかったとみなして忘れる
const STALE_TOUCH_MS = 3000;

// 「ペンが離れた」という通知が、前の接触から遅れて届いたものかを判定する。
//
// Apple Pencil は画面に触れるたびに同じ ID を使い回す。そのため 1 本目を離した
// 通知が 2 本目を描き始めた後に届いても、ID だけでは区別できない。区別せずに
// 処理すると、描き始めたばかりの 2 本目がその場で終わったことにされ、その後の
// 動きがすべて捨てられて 2 本目が描かれない。
//
// そこで「今の線を引き始めるより前に起きた通知」なら前の接触の分だと判断する。
// ただし時刻の基準がずれた環境でこれを誤ると、逆にすべての通知を無視して
// しまい、線の確定が毎回 1 本ぶん遅れる。そのため時刻の基準が同じだと確認
// できたときだけ判定し、確認できなければ今までどおり必ず確定させる
function isStalePointerUp(timeStamp: number, downTimeStamp: number): boolean {
  const now = performance.now();
  const sameClock = timeStamp > 0 && timeStamp <= now + 1000 && downTimeStamp > 0;
  return sameClock && timeStamp < downTimeStamp;
}

// 以降の指・ペンの動きを、この要素だけで受け取るようにする。
// すでに画面から離れていると失敗してエラーになるが、受け取れなくても描画自体は
// 続けられる。呼び出し元の処理が止まらないよう、失敗はここで捨てる
function capturePointerSafely(element: Element, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
    inputLog.log('capture-ok', { id: pointerId });
  } catch (error) {
    // 捕捉できないポインタ（既に離れている等）は無視してよい
    inputLog.log('capture-failed', {
      id: pointerId,
      error: error instanceof Error ? error.name : String(error),
    });
  }
}

/** 記録用に、いま描いている線の様子を短くまとめる */
function strokeSnapshot(session: StrokeSession | null): Record<string, unknown> | null {
  if (!session) {
    return null;
  }
  return {
    id: session.pointerId,
    pen: session.isPen,
    stamps: session.stampCount,
    inputs: session.inputSamples,
    ageMs: round1(performance.now() - session.startTime),
    downTs: round1(session.downTimeStamp),
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 貼り付けの前後で、絵がどれだけ変わったかを測る。
 *
 * 「線は引けているのに画面に出ない」を切り分けるために使う。changed が 0 なら、
 * 描く処理までは通っているのに 1 画素も変わっていないことになる。
 * 全画素を見ると重いので、間を飛ばして数える（有無が分かれば足りるため）
 */
function measureChange(
  before: ImageData,
  after: ImageData,
): { changed: number; sampled: number; maxAlpha: number } {
  const step = 4 * 4; // 4 画素おき
  let changed = 0;
  let sampled = 0;
  let maxAlpha = 0;
  for (let i = 0; i < after.data.length; i += step) {
    sampled += 1;
    if (after.data[i + 3] > maxAlpha) {
      maxAlpha = after.data[i + 3];
    }
    if (
      after.data[i] !== before.data[i] ||
      after.data[i + 1] !== before.data[i + 1] ||
      after.data[i + 2] !== before.data[i + 2] ||
      after.data[i + 3] !== before.data[i + 3]
    ) {
      changed += 1;
    }
  }
  return { changed, sampled, maxAlpha };
}

const OPPOSITE_CORNER: Record<CornerKey, CornerKey> = {
  tl: 'br',
  tr: 'bl',
  br: 'tl',
  bl: 'tr',
};

export function CanvasView() {
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<DocumentRenderer | null>(null);
  const rafRef = useRef<number | null>(null);
  const touchPointsRef = useRef<Map<number, { x: number; y: number; t: number }>>(new Map());
  const strokeRef = useRef<StrokeSession | null>(null);
  // まだ処理していないブラシの入力点を貯めておく場所。
  // 指・ペンが動いたときは座標を取り出して並べるだけにして、実際にブラシを
  // 置く処理は次の画面更新のタイミングまとめて行う。座標の取り出しだけは
  // その場でやる必要がある（動きの詳細な記録はそのとき限り読めるため）。
  // 入力のたびに重い処理をすると次に画面へ触れたときの反応が遅れ、
  // 線を引き始めても描かれないことがあるため、こうして分けている
  const inputQueueRef = useRef<
    {
      x: number;
      y: number;
      raw: number;
      pointerType: string;
      t: number;
      // 影響元（傾き・速さ）に使う生の値
      tiltX?: number;
      tiltY?: number;
      ts?: number;
    }[]
  >([]);
  // 呼びたい関数がこの下で定義されるので、入れ物を用意して間接的に呼ぶ
  const drainStrokeInputRef = useRef<() => void>(() => {});
  // 線を描いている途中の絵を置いておく作業用の画面。毎回作り直さず使い回す
  const strokeBufferRef = useRef<HTMLCanvasElement | null>(null);
  // 紙の目のタイル。鉛筆などざらついたブラシで使う（最初に必要になったとき作る）
  const paperGrainRef = useRef<HTMLCanvasElement | null>(null);
  // 食い込みの強さごとに作った紙の目。強さは道具ごとに決まっているので使い回せる
  const softGrainRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  // 紙質の設定で選んだ模様。種類と強さごとに作って使い回す
  const paperTextureRef = useRef<Map<string, HTMLCanvasElement | null>>(new Map());
  const shapeRef = useRef<ShapeSession | null>(null);
  const gradientRef = useRef<GradientSession | null>(null);
  const selectRef = useRef<SelectSession | null>(null);
  const lassoFillRef = useRef<LassoFillSession | null>(null);
  const polylineRef = useRef<PolylineSession | null>(null);
  const quickMaskScratchRef = useRef<HTMLCanvasElement | null>(null);
  const quickMaskTintRef = useRef<HTMLCanvasElement | null>(null);
  const blurRef = useRef<BlurSession | null>(null);
  const pickRef = useRef<PickSession | null>(null);
  const [pickPreview, setPickPreview] = useState<PickPreview | null>(null);
  const transformRef = useRef<TransformSession | null>(null);
  const transformDragRef = useRef<TransformDrag | null>(null);
  const maskPreviewScratchRef = useRef<HTMLCanvasElement | null>(null);
  const panRef = useRef<PanSession | null>(null);
  const rulerDragRef = useRef<{ pointerId: number } | null>(null);
  const radialRulerDragRef = useRef<{ pointerId: number } | null>(null);
  const perspectiveDragRef = useRef<{ pointerId: number; index: number } | null>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textSessionRef = useRef<{
    x: number;
    y: number;
    key: number;
    // 書き直しのときだけ入る。新しく書くときは undefined
    layerId?: string;
    initialText: string;
  } | null>(null);
  const textSessionCounterRef = useRef(0);
  // 文字幅を測るためだけの捨てキャンバス。測るたびに作らないよう使い回す
  const measureCanvasRef = useRef<HTMLCanvasElement>(
    typeof document === 'undefined' ? (null as unknown as HTMLCanvasElement) : document.createElement('canvas'),
  );
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [overlayTick, setOverlayTick] = useState(0);
  const notice = usePaintStore((state) => state.notice);
  const noticeId = usePaintStore((state) => state.noticeId);

  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const revision = usePaintStore((state) => state.revision);
  const view = usePaintStore((state) => state.view);
  const tool = usePaintStore((state) => state.tool);
  const selectKind = usePaintStore((state) => state.selectKind);
  const symmetry = usePaintStore((state) => state.symmetry);
  const radialGuide = usePaintStore((state) => state.radialGuide);
  const perspective = usePaintStore((state) => state.perspective);
  const transformRequestId = usePaintStore((state) => state.transformRequestId);

  const bumpOverlay = () => setOverlayTick((tick) => tick + 1);

  // 知らせは他の画面部品からも出るので、置き場所は store にしてある
  const showNotice = (message: string) => usePaintStore.getState().showNotice(message);

  // 出したままにせず、しばらくしたら消す。出し直されたら数え直す
  useEffect(() => {
    if (noticeId === 0) {
      return;
    }
    const timer = setTimeout(() => usePaintStore.getState().clearNotice(), 2200);
    return () => clearTimeout(timer);
  }, [noticeId]);

  const PAPER_NOTICE = 'このレイヤーには描けません。用紙以外の通常レイヤーを選択してください';
  const TEXT_LAYER_NOTICE =
    'テキストレイヤーには直接描けません。テキストツールで書き直すか、レイヤー一覧からラスタライズしてください';
  const VECTOR_LAYER_NOTICE =
    'ベクターレイヤーにはブラシ・消しゴム・線修正だけが使えます。ほかの道具はレイヤー一覧からラスタライズしてから使ってください';
  const SOURCE_LAYER_NOTICE =
    'べた塗り・画像素材・ファイルオブジェクトレイヤーには直接描けません。レイヤー一覧からラスタライズしてください';

  // 表示・確定に使う線の画像を返す。紙の目を持つブラシでは、描いた形へ
  // まとめて紙のざらつきを掛けたものを返す。
  // 紙の目はキャンバスに固定したいので、1 スタンプごとではなく、
  // その時点の線全体に対して掛け直す（重ね掛けで濃くならないよう、
  // 元のバッファは触らず別のキャンバスへ作る）
  //
  // 食い込む強さは道具ごとに違う。強さごとにタイルを作り分けることで、
  // 鉛筆は紙の目がそのまま出て、シャープペンシルや水彩は浅く乗る
  const grainTileFor = (strength: number): HTMLCanvasElement | null => {
    const base = paperGrainRef.current;
    if (!base) {
      return null;
    }
    const key = Math.round(Math.min(1, Math.max(0, strength)) * 100) / 100;
    const cached = softGrainRef.current.get(key);
    if (cached) {
      return cached;
    }
    const tile = softenGrain(base, key);
    softGrainRef.current.set(key, tile);
    return tile;
  };

  // 紙質の設定で選んだ模様のタイル。ブラシの設定のままにするときは undefined
  const paperTextureTileFor = (
    kind: PaperTextureKind,
    strength: number,
  ): HTMLCanvasElement | null | undefined => {
    if (kind === 'brush') {
      return undefined;
    }
    if (kind === 'none') {
      return null;
    }
    const level = Math.round(Math.min(1, Math.max(0, strength)) * 100) / 100;
    const key = `${kind}:${level}`;
    const cache = paperTextureRef.current;
    if (cache.has(key)) {
      return cache.get(key) ?? null;
    }
    const baseKey = `${kind}:base`;
    if (!cache.has(baseKey)) {
      cache.set(baseKey, createTextureTile(kind));
    }
    const base = cache.get(baseKey) ?? null;
    const tile = base ? softenGrain(base, level) : null;
    cache.set(key, tile);
    return tile;
  };

  // バッファを全面消したあとなど、紙の目を全面から作り直させる
  const invalidateStrokeTexture = (session: StrokeSession) => {
    session.texMinX = 0;
    session.texMinY = 0;
    session.texMaxX = session.buffer.width;
    session.texMaxY = session.buffer.height;
  };

  const strokeImage = (session: StrokeSession): HTMLCanvasElement => {
    if (!session.grainTile) {
      return session.buffer;
    }
    if (!session.textured) {
      session.textured = document.createElement('canvas');
      session.textured.width = session.buffer.width;
      session.textured.height = session.buffer.height;
      invalidateStrokeTexture(session);
    }
    const { width, height } = session.textured;
    const left = Math.max(0, Math.floor(session.texMinX ?? Infinity));
    const top = Math.max(0, Math.floor(session.texMinY ?? Infinity));
    const right = Math.min(width, Math.ceil(session.texMaxX ?? -Infinity));
    const bottom = Math.min(height, Math.ceil(session.texMaxY ?? -Infinity));
    const dirtyWidth = right - left;
    const dirtyHeight = bottom - top;
    if (dirtyWidth > 0 && dirtyHeight > 0) {
      const ctx = session.textured.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, dirtyWidth, dirtyHeight);
      ctx.clip();
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(left, top, dirtyWidth, dirtyHeight);
      ctx.drawImage(
        session.buffer,
        left,
        top,
        dirtyWidth,
        dirtyHeight,
        left,
        top,
        dirtyWidth,
        dirtyHeight,
      );
      const pattern = ctx.createPattern(session.grainTile, 'repeat');
      if (pattern) {
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fillStyle = pattern;
        ctx.fillRect(left, top, dirtyWidth, dirtyHeight);
      }
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      session.texMinX = Infinity;
      session.texMinY = Infinity;
      session.texMaxX = -Infinity;
      session.texMaxY = -Infinity;
    }
    return session.textured;
  };

  const renderMaskPreview = (
    canvas: HTMLCanvasElement,
    layer: LayerData,
    stroke: StrokeSession | null,
  ) => {
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let maskSource = layer.mask!;
    if (stroke && stroke.layer.id === layer.id) {
      // 描いている途中の線をマスクへ仮に重ねてから、見た目を作る
      if (!maskPreviewScratchRef.current) {
        maskPreviewScratchRef.current = document.createElement('canvas');
      }
      const scratch = maskPreviewScratchRef.current;
      if (scratch.width !== canvas.width || scratch.height !== canvas.height) {
        scratch.width = canvas.width;
        scratch.height = canvas.height;
      }
      const sctx = scratch.getContext('2d')!;
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = 'source-over';
      sctx.clearRect(0, 0, scratch.width, scratch.height);
      sctx.drawImage(layer.mask!, 0, 0);
      sctx.globalAlpha = stroke.opacity;
      sctx.globalCompositeOperation = stroke.erasing ? 'destination-out' : 'source-over';
      sctx.drawImage(strokeImage(stroke), 0, 0);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = 'source-over';
      maskSource = scratch;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskSource, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  };

  // クイックマスク。選ばれていない所を赤く覆う。描いている途中の線も選択範囲に仮に重ねる
  const renderQuickMask = (
    canvas: HTMLCanvasElement,
    selection: SelectionState | null,
    stroke: StrokeSession | null,
  ) => {
    if (!quickMaskScratchRef.current) {
      quickMaskScratchRef.current = document.createElement('canvas');
      quickMaskTintRef.current = document.createElement('canvas');
    }
    const scratch = quickMaskScratchRef.current;
    const tint = quickMaskTintRef.current!;
    for (const target of [scratch, tint]) {
      if (target.width !== canvas.width || target.height !== canvas.height) {
        target.width = canvas.width;
        target.height = canvas.height;
      }
    }
    const sctx = scratch.getContext('2d')!;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalAlpha = 1;
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, scratch.width, scratch.height);
    if (selection) {
      sctx.drawImage(selection.canvas, 0, 0);
    }
    if (stroke) {
      sctx.globalAlpha = stroke.opacity;
      sctx.globalCompositeOperation = stroke.erasing ? 'destination-out' : 'source-over';
      sctx.drawImage(strokeImage(stroke), 0, 0);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = 'source-over';
    }
    const tctx = tint.getContext('2d')!;
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.globalCompositeOperation = 'source-over';
    tctx.clearRect(0, 0, tint.width, tint.height);
    tctx.fillStyle = QUICK_MASK_TINT;
    tctx.fillRect(0, 0, tint.width, tint.height);
    tctx.globalCompositeOperation = 'destination-out';
    tctx.drawImage(scratch, 0, 0);
    tctx.globalCompositeOperation = 'source-over';
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(tint, 0, 0);
    ctx.restore();
  };

  const renderNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0) {
      return;
    }
    const state = usePaintStore.getState();
    const editingMaskLayer = state.editingMaskId
      ? (state.layers.find((entry) => entry.id === state.editingMaskId) ?? null)
      : null;
    if (editingMaskLayer && editingMaskLayer.mask) {
      renderMaskPreview(canvas, editingMaskLayer, strokeRef.current);
      return;
    }
    if (!rendererRef.current) {
      rendererRef.current = new DocumentRenderer();
    }
    // クイックマスク中の線は絵には描かず、選択範囲の赤い覆いの側に重ねて見せる
    const stroke = state.quickMask ? null : strokeRef.current;
    const shape = shapeRef.current;
    const gradient = gradientRef.current;
    const transform = transformRef.current;
    rendererRef.current.render(
      canvas,
      state.layers,
      stroke
        ? {
            layerId: stroke.layer.id,
            buffer: strokeImage(stroke),
            opacity: stroke.opacity,
            erasing: stroke.erasing,
          }
        : shape
          ? {
              layerId: shape.layer.id,
              buffer: shape.buffer,
              opacity: shape.opacity,
              erasing: false,
            }
          : gradient
            ? {
                layerId: gradient.layer.id,
                buffer: gradient.buffer,
                opacity: gradient.opacity,
                erasing: false,
              }
            : null,
      {
        selectionMask: state.selection?.canvas ?? null,
        selectionOutline: state.quickMask ? null : (state.selection?.outline ?? null),
        transform: transform
          ? {
              layerId: transform.layer.id,
              source: transform.source,
              quad: transform.quad,
              mesh: transform.mode === 'mesh' ? transform.mesh : null,
            }
          : null,
      },
    );
    if (state.quickMask) {
      renderQuickMask(canvas, state.selection, strokeRef.current);
    }
  }, []);

  // 指・ペンの入力は画面の更新より細かく届く。そのままだと描き直しが多すぎるので、
  // 画面 1 回の更新につき 1 回だけ描き直すようにまとめる
  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) {
      return;
    }
    const requestedAt = performance.now();
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const startedAt = performance.now();
      drainStrokeInputRef.current();
      renderNow();
      // 画面の更新が長引くと、その間に届いた入力の処理が後回しになり、
      // 次に触れた通知の受け取りまで遅れる。重かった回だけ残す
      const finishedAt = performance.now();
      if (finishedAt - startedAt > 24 || startedAt - requestedAt > 40) {
        inputLog.log('frame-slow', {
          waitMs: round1(startedAt - requestedAt),
          workMs: round1(finishedAt - startedAt),
        });
      }
    });
  }, [renderNow]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  // 画面の外で起きたことも記録する。キャンバスの上で離したはずの指やペンが
  // 別のところで離れた扱いになっていると、キャンバス側の処理が呼ばれない。
  // その取りこぼしは、この窓側の記録と突き合わせて初めて分かる
  useEffect(() => {
    const logWindowPointer = (event: PointerEvent) => {
      const onCanvas = areaRef.current?.contains(event.target as Node) ?? false;
      inputLog.log(`window-${event.type}`, {
        ...describePointer(event),
        onCanvas,
        // どの要素が受け取ったかまで残す。キャンバスを狙ったのに別のものが
        // 受けたのか、そもそも画面の操作だったのかを区別するため
        target: describeTarget(event.target),
      });
    };
    const logVisibility = () => {
      inputLog.log('visibility', { state: document.visibilityState });
    };
    const logBlur = () => inputLog.log('window-blur', null);
    // ペンを置いたのに pointerdown が 1 つも来ないことがある。
    // その接地が本当に何も起こしていないのか、それとも別の形（指の通知や
    // 画面の操作）としては届いているのかを見分けるため、他の種類も記録する
    const logTouch = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      inputLog.log(`window-${event.type}`, {
        touches: event.touches.length,
        changed: event.changedTouches.length,
        force: touch ? Math.round(touch.force * 1000) / 1000 : null,
        type: touch && 'touchType' in touch ? String(touch.touchType) : null,
        x: touch ? round1(touch.clientX) : null,
        y: touch ? round1(touch.clientY) : null,
        target: describeTarget(event.target),
      });
    };
    const logBare = (event: Event) => {
      inputLog.log(`window-${event.type}`, { target: describeTarget(event.target) });
    };
    // 「降りてくる」側で受け取る。
    //
    // 上へ伝わる側で受け取ると、途中の要素が伝わりを止めたときに記録できない。
    // 画面の部品のいくつかは実際に止めているので、そのままでは「通知が来ていない」
    // のか「止められて見えていないだけ」なのかを区別できなかった。
    // 降りてくる側なら、どの要素より先に受け取れるので必ず残る
    const capture = { capture: true } as const;
    const captureQuiet = { capture: true, passive: true } as const;
    window.addEventListener('pointerup', logWindowPointer, capture);
    window.addEventListener('pointercancel', logWindowPointer, capture);
    window.addEventListener('pointerdown', logWindowPointer, capture);
    window.addEventListener('touchstart', logTouch, captureQuiet);
    window.addEventListener('touchend', logTouch, captureQuiet);
    window.addEventListener('touchcancel', logTouch, captureQuiet);
    // Safari が接地をジェスチャとして横取りしたときに出る
    window.addEventListener('gesturestart', logBare, capture);
    window.addEventListener('contextmenu', logBare, capture);
    document.addEventListener('visibilitychange', logVisibility);
    window.addEventListener('blur', logBlur);
    return () => {
      window.removeEventListener('pointerup', logWindowPointer, capture);
      window.removeEventListener('pointercancel', logWindowPointer, capture);
      window.removeEventListener('pointerdown', logWindowPointer, capture);
      window.removeEventListener('touchstart', logTouch, captureQuiet);
      window.removeEventListener('touchend', logTouch, captureQuiet);
      window.removeEventListener('touchcancel', logTouch, captureQuiet);
      window.removeEventListener('gesturestart', logBare, capture);
      window.removeEventListener('contextmenu', logBare, capture);
      document.removeEventListener('visibilitychange', logVisibility);
      window.removeEventListener('blur', logBlur);
    };
  }, []);

  useEffect(() => {
    if (docWidth === 0) {
      return;
    }
    let retries = 60;
    let cancelled = false;
    // 画面の配置が決まる前は大きさが 0 のことがある。大きさが分かるまで待ってから合わせる
    const fit = () => {
      if (cancelled) {
        return;
      }
      const area = areaRef.current;
      if (!area || area.clientWidth < 10 || area.clientHeight < 10) {
        if (retries-- > 0) {
          requestAnimationFrame(fit);
        }
        return;
      }
      const scale = Math.max(
        MIN_SCALE,
        Math.min(1, (area.clientWidth * 0.92) / docWidth, (area.clientHeight * 0.92) / docHeight),
      );
      usePaintStore.getState().setView({
        scale,
        x: (area.clientWidth - docWidth * scale) / 2,
        y: (area.clientHeight - docHeight * scale) / 2,
        rotation: 0,
      });
    };
    fit();
    return () => {
      cancelled = true;
    };
  }, [docWidth, docHeight]);

  useEffect(() => {
    renderNow();
  }, [revision, docWidth, docHeight, renderNow]);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) {
      return;
    }
    // 画面上の 1 点を動かさずに、キャンバスだけを拡大・縮小する
    const zoomAt = (clientX: number, clientY: number, factor: number) => {
      const state = usePaintStore.getState();
      const { scale, x, y, rotation } = state.view;
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
      if (nextScale === scale) {
        return;
      }
      const rect = area.getBoundingClientRect();
      const cursorX = clientX - rect.left;
      const cursorY = clientY - rect.top;
      state.setView({
        scale: nextScale,
        x: cursorX - ((cursorX - x) / scale) * nextScale,
        y: cursorY - ((cursorY - y) / scale) * nextScale,
        rotation,
      });
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Ctrl 付きはタッチパッドのピンチ（Windows など）。細かい値が続けて届くので、量に応じて動かす
      const factor = event.ctrlKey
        ? Math.exp(-Math.max(-10, Math.min(10, event.deltaY)) * 0.01)
        : event.deltaY < 0
          ? 1.1
          : 1 / 1.1;
      zoomAt(event.clientX, event.clientY, factor);
    };
    // ピンチで画面の部品ごと拡大されないようにする
    const blockPageZoom = (event: WheelEvent) => {
      if (event.ctrlKey) {
        event.preventDefault();
      }
    };
    // macOS のタッチパッドのピンチ。指で直接触れているときはポインタ側が扱うので何もしない
    let gestureScale = 1;
    const onGesture = (event: Event) => {
      event.preventDefault();
      const gesture = event as Event & { scale: number; clientX: number; clientY: number };
      const factor = gesture.scale / gestureScale;
      gestureScale = event.type === 'gesturestart' ? 1 : gesture.scale;
      if (
        event.type === 'gesturechange' &&
        touchPointsRef.current.size === 0 &&
        area.contains(event.target as Node)
      ) {
        zoomAt(gesture.clientX, gesture.clientY, factor);
      }
    };
    // Linux のタッチパッドのピンチ。WebView には届かないので、Rust 側から受け取る
    const onNativePinch = (event: Event) => {
      const { factor, x, y } = (event as CustomEvent<{ factor: number; x: number; y: number }>)
        .detail;
      // ピンチの座標は指の動きにつれてずれるので、軸にはカーソルの位置を使う
      const center = cursor ?? { x, y };
      if (area.contains(document.elementFromPoint(center.x, center.y))) {
        zoomAt(center.x, center.y, factor);
      }
    };
    let cursor: { x: number; y: number } | null = null;
    const trackCursor = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') {
        cursor = { x: event.clientX, y: event.clientY };
      }
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('wheel', blockPageZoom, { passive: false });
    window.addEventListener('gesturestart', onGesture);
    window.addEventListener('gesturechange', onGesture);
    window.addEventListener('illust:pinch', onNativePinch);
    window.addEventListener('pointermove', trackCursor, { capture: true, passive: true });
    return () => {
      area.removeEventListener('wheel', onWheel);
      window.removeEventListener('wheel', blockPageZoom);
      window.removeEventListener('gesturestart', onGesture);
      window.removeEventListener('gesturechange', onGesture);
      window.removeEventListener('illust:pinch', onNativePinch);
      window.removeEventListener('pointermove', trackCursor, { capture: true });
    };
  }, []);

  // 画面上の位置を、絵の中の位置へ変換する。
  // 表示は「移動 → 回転 → 拡大」の順にかけているので、それを逆にたどる
  const toDocPoint = (clientX: number, clientY: number) => {
    const rect = areaRef.current!.getBoundingClientRect();
    const { scale, x, y, rotation } = usePaintStore.getState().view;
    const screenX = clientX - rect.left - x;
    const screenY = clientY - rect.top - y;
    const cos = Math.cos(-rotation);
    const sin = Math.sin(-rotation);
    return {
      x: (screenX * cos - screenY * sin) / scale,
      y: (screenX * sin + screenY * cos) / scale,
    };
  };

  const docToScreen = (p: TransformPoint) => {
    const { scale, x, y, rotation } = view;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const sx = p.x * scale;
    const sy = p.y * scale;
    return { x: sx * cos - sy * sin + x, y: sx * sin + sy * cos + y };
  };

  // 2 本の指の動きから、2 点の真ん中を軸にして拡大・回転・移動をまとめて反映する
  const applyPinchGesture = (
    before: { x: number; y: number }[],
    after: { x: number; y: number }[],
  ) => {
    const rect = areaRef.current!.getBoundingClientRect();
    const state = usePaintStore.getState();
    const view = state.view;
    const prevDx = before[1].x - before[0].x;
    const prevDy = before[1].y - before[0].y;
    const nextDx = after[1].x - after[0].x;
    const nextDy = after[1].y - after[0].y;
    const prevDistance = Math.hypot(prevDx, prevDy);
    const nextDistance = Math.hypot(nextDx, nextDy);
    if (prevDistance < 1 || nextDistance < 1) {
      return;
    }
    const nextScale = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, view.scale * (nextDistance / prevDistance)),
    );
    const scaleRatio = nextScale / view.scale;
    const deltaAngle = Math.atan2(nextDy, nextDx) - Math.atan2(prevDy, prevDx);
    const prevMidX = (before[0].x + before[1].x) / 2 - rect.left;
    const prevMidY = (before[0].y + before[1].y) / 2 - rect.top;
    const nextMidX = (after[0].x + after[1].x) / 2 - rect.left;
    const nextMidY = (after[0].y + after[1].y) / 2 - rect.top;
    const cos = Math.cos(deltaAngle);
    const sin = Math.sin(deltaAngle);
    const relativeX = prevMidX - view.x;
    const relativeY = prevMidY - view.y;
    state.setView({
      scale: nextScale,
      rotation: view.rotation + deltaAngle,
      x: nextMidX - scaleRatio * (relativeX * cos - relativeY * sin),
      y: nextMidY - scaleRatio * (relativeX * sin + relativeY * cos),
    });
  };

  // 今の指・ペンの位置を十字で示し、その左上に今のツールの絵柄を添える
  const updateCursorIndicator = (clientX: number, clientY: number) => {
    const element = cursorRef.current;
    const area = areaRef.current;
    if (!element || !area) {
      return;
    }
    const rect = area.getBoundingClientRect();
    element.style.transform = `translate(${clientX - rect.left}px, ${clientY - rect.top}px)`;
    element.style.opacity = '1';
  };

  const hideCursorIndicator = () => {
    if (cursorRef.current) {
      cursorRef.current.style.opacity = '0';
    }
  };

  /** 目印が今出ているか。記録に残して、消えた原因を追えるようにする */
  const cursorVisible = () => cursorRef.current?.style.opacity !== '0';

  // 線を引いている最中は目印を消さない。
  //
  // 前の接触の「画面から出た」通知が、次の接触が始まったあとに届くことがある。
  // そのまま消すと、引いている最中なのに目印だけ消えて、描けていないように見える。
  // 線が続いている間は、どこから来た通知でも消さない
  const hideCursorIfIdle = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = strokeRef.current !== null;
    inputLog.log('pointerleave', {
      id: event.pointerId,
      type: event.pointerType,
      stroke: strokeSnapshot(strokeRef.current),
      kept: active,
    });
    if (active) {
      return;
    }
    hideCursorIndicator();
  };

  // このスタンプに使う筆圧を決める。
  //
  // ペンが一度でも筆圧を返していれば、その後に届く筆圧 0 は「弱く押している」の
  // ではなく「ペンが浮いた」という意味になる。ここで既定値の 0.5 を入れてしまうと、
  // 手ブレ補正が最後に線を追いつかせる部分がまるごと 0.5 の太さで描かれ、
  // ペンを離した瞬間に線の太さが跳ねる。そのため、筆圧を読み取れているときは
  // 直前の筆圧をそのまま使う。
  // 0.5 は「筆圧を返さない機器」のための代わりの値としてだけ使う
  const pressureValue = (
    pointerType: string,
    raw: number,
    session?: Pick<StrokeSession, 'lastSensedPressure'>,
  ) => {
    if (pointerType === 'mouse') {
      return 1;
    }
    if (raw > 0) {
      return raw;
    }
    if (session && session.lastSensedPressure > 0) {
      return session.lastSensedPressure;
    }
    return 0.5;
  };

  const pressureOf = (
    event: PointerEvent | React.PointerEvent,
    session?: Pick<StrokeSession, 'lastSensedPressure'>,
  ) => pressureValue(event.pointerType, event.pressure, session);

  const drawStamps = (session: StampTarget, stamps: StampPoint[]) => {
    const symmetry = usePaintStore.getState().symmetry;
    const feel = session.feel;

    for (const stamp of stamps) {
      const pressure = Math.min(1, Math.max(0.02, stamp.pressure));
      // 太さと濃さの効き方は道具ごとに違う。G ペンは押し込んで初めて太くなり、
      // 筆ペンは触れた瞬間から応える。ここを一律にすると、どのペンでも
      // 同じ書き味になってしまう
      const sizeScale = session.pressureSize ? applyPressure(feel.sizeResponse, pressure) : 1;
      const jitter =
        feel.sizeJitter > 0 ? 1 + (Math.random() * 2 - 1) * feel.sizeJitter : 1;
      // 傾き・速さ・ランダムの影響元。筆圧の倍率に掛け合わせる
      const dynamicsInput = session.dynamics
        ? { tilt: stamp.tilt ?? 0, speed: stamp.speed ?? 0, random: stamp.random ?? Math.random() }
        : null;
      const dynamicSize =
        session.dynamics && dynamicsInput ? dynamicsSizeScale(session.dynamics, dynamicsInput) : 1;
      const dynamicOpacity =
        session.dynamics && dynamicsInput ? dynamicsOpacityScale(session.dynamics, dynamicsInput) : 1;
      const size = Math.max(
        0.5,
        session.baseSize * sizeScale * jitter * dynamicSize * (stamp.taper ?? 1),
      );
      const opacityScale = session.pressureOpacity
        ? applyPressure(feel.opacityResponse, pressure)
        : 1;
      const alpha = Math.min(1, Math.max(0, opacityScale * feel.flow * dynamicOpacity));
      // 置く場所をわずかにずらす。飛沫やかすれのように、線がきれいに
      // 揃わない道具の感じを出す
      const spread = feel.scatter > 0 ? size * feel.scatter : 0;
      const half = size / 2 + spread + 2;
      const points = [{ x: stamp.x, y: stamp.y }, ...(symmetry ? symmetryCopies(stamp.x, stamp.y, symmetry) : [])];
      for (const base of points) {
        const point =
          spread > 0
            ? {
                x: base.x + (Math.random() * 2 - 1) * spread,
                y: base.y + (Math.random() * 2 - 1) * spread,
              }
            : base;
        session.stamper.drawStamp(session.bufferCtx, point.x, point.y, size, alpha, stamp.angle ?? 0);
        session.minX = Math.min(session.minX, base.x - half);
        session.minY = Math.min(session.minY, base.y - half);
        session.maxX = Math.max(session.maxX, base.x + half);
        session.maxY = Math.max(session.maxY, base.y + half);
        session.texMinX = Math.min(session.texMinX ?? Infinity, base.x - half);
        session.texMinY = Math.min(session.texMinY ?? Infinity, base.y - half);
        session.texMaxX = Math.max(session.texMaxX ?? -Infinity, base.x + half);
        session.texMaxY = Math.max(session.texMaxY ?? -Infinity, base.y + half);
      }
    }
  };

  const samplePickColor = (clientX: number, clientY: number) => {
    const session = pickRef.current;
    const area = areaRef.current;
    if (!session || !area) {
      return;
    }
    const point = toDocPoint(clientX, clientY);
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    const rect = area.getBoundingClientRect();
    if (x >= 0 && y >= 0 && x < session.width && y < session.height) {
      const offset = (y * session.width + x) * 4;
      if (session.composite[offset + 3] > 0) {
        const hex =
          '#' +
          [session.composite[offset], session.composite[offset + 1], session.composite[offset + 2]]
            .map((value) => value.toString(16).padStart(2, '0'))
            .join('');
        session.hex = hex;
        setPickPreview({ x: clientX - rect.left, y: clientY - rect.top, hex });
        return;
      }
    }
    setPickPreview(
      session.hex
        ? { x: clientX - rect.left, y: clientY - rect.top, hex: session.hex }
        : null,
    );
  };

  const finishPick = () => {
    const session = pickRef.current;
    if (!session) {
      return;
    }
    pickRef.current = null;
    setPickPreview(null);
    if (session.hex) {
      const state = usePaintStore.getState();
      const parsed = rgbToHsv(
        parseInt(session.hex.slice(1, 3), 16),
        parseInt(session.hex.slice(3, 5), 16),
        parseInt(session.hex.slice(5, 7), 16),
      );
      state.setColor(parsed);
      // 色の確定後はそのまま描き始められるようにブラシへ戻す
      state.setTool('brush');
    }
  };

  const applyLiquifyStamp = (
    session: BlurSession,
    liquify: NonNullable<BlurSession['liquify']>,
    x: number,
    y: number,
  ) => {
    const state = usePaintStore.getState();
    const stamp = {
      x,
      y,
      radius: session.size / 2,
      dx: liquify.lastX === null ? 0 : x - liquify.lastX,
      dy: liquify.lastY === null ? 0 : y - liquify.lastY,
      strength: session.strength,
      mode: liquify.mode,
    };
    liquify.lastX = x;
    liquify.lastY = y;
    if (stamp.mode === 'push' && stamp.dx === 0 && stamp.dy === 0) {
      return;
    }
    const reach = stamp.radius + liquifyPadding(stamp);
    const x0 = Math.max(0, Math.floor(x - reach));
    const y0 = Math.max(0, Math.floor(y - reach));
    const x1 = Math.min(state.docWidth, Math.ceil(x + reach));
    const y1 = Math.min(state.docHeight, Math.ceil(y + reach));
    const width = x1 - x0;
    const height = y1 - y0;
    if (width <= 0 || height <= 0) {
      return;
    }
    const ctx = session.layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const region = ctx.getImageData(x0, y0, width, height);
    const selection = state.selection;
    const docWidth = state.docWidth;
    const warped = liquifyRegion(
      region.data,
      width,
      height,
      x0,
      y0,
      stamp,
      selection ? (docX, docY) => selection.alpha[docY * docWidth + docX] / 255 : undefined,
    );
    region.data.set(warped);
    ctx.putImageData(region, x0, y0);
    session.minX = Math.min(session.minX, x0);
    session.minY = Math.min(session.minY, y0);
    session.maxX = Math.max(session.maxX, x1);
    session.maxY = Math.max(session.maxY, y1);
  };

  const applyBlurStamp = (session: BlurSession, x: number, y: number) => {
    if (session.liquify) {
      applyLiquifyStamp(session, session.liquify, x, y);
      return;
    }
    if (session.kind !== 'blur') {
      applyMixStamp(session, x, y);
      return;
    }
    const state = usePaintStore.getState();
    const radius = session.size / 2;
    const x0 = Math.max(0, Math.floor(x - radius));
    const y0 = Math.max(0, Math.floor(y - radius));
    const x1 = Math.min(state.docWidth, Math.ceil(x + radius));
    const y1 = Math.min(state.docHeight, Math.ceil(y + radius));
    const width = x1 - x0;
    const height = y1 - y0;
    if (width <= 0 || height <= 0) {
      return;
    }
    const ctx = session.layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const region = ctx.getImageData(x0, y0, width, height);
    const blurred = boxBlurRegion(region.data, width, height, Math.max(1, Math.round(session.size / 6)));
    const selection = state.selection;
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const dx = x0 + px + 0.5 - x;
        const dy = y0 + py + 0.5 - y;
        const falloff = 1 - (dx * dx + dy * dy) / (radius * radius);
        if (falloff <= 0) {
          continue;
        }
        let t = session.strength * falloff;
        if (selection) {
          t *= selection.alpha[(y0 + py) * state.docWidth + (x0 + px)] / 255;
        }
        if (t <= 0) {
          continue;
        }
        const offset = (py * width + px) * 4;
        for (let channel = 0; channel < 4; channel++) {
          region.data[offset + channel] +=
            (blurred[offset + channel] - region.data[offset + channel]) * t;
        }
      }
    }
    ctx.putImageData(region, x0, y0);
    session.minX = Math.min(session.minX, x0);
    session.minY = Math.min(session.minY, y0);
    session.maxX = Math.max(session.maxX, x1);
    session.maxY = Math.max(session.maxY, y1);
  };

  // 指先・色混ぜ・コピースタンプを 1 回置く
  const applyMixStamp = (session: BlurSession, x: number, y: number) => {
    const state = usePaintStore.getState();
    const rect = dabRect(x, y, session.size, state.docWidth, state.docHeight);
    const width = rect.x1 - rect.x0;
    const height = rect.y1 - rect.y0;
    if (width <= 0 || height <= 0) {
      return;
    }
    const ctx = session.layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const region = ctx.getImageData(rect.x0, rect.y0, width, height);
    const selection = state.selection;
    const weightAt = selection
      ? (docX: number, docY: number) => selection.alpha[docY * state.docWidth + docX] / 255
      : undefined;
    if (session.kind === 'smudge' && session.carry) {
      smudgeDab(region.data, rect, x, y, session.carry, session.strength, weightAt);
    } else if (session.kind === 'blend') {
      blendDab(region.data, rect, x, y, session.strength, weightAt);
    } else if (session.kind === 'clone' && session.cloneSource && session.cloneOffset) {
      cloneDab(
        region.data,
        rect,
        x,
        y,
        session.cloneSource,
        state.docWidth,
        state.docHeight,
        session.cloneOffset,
        session.strength,
        0.5,
        weightAt,
      );
    }
    ctx.putImageData(region, rect.x0, rect.y0);
    session.minX = Math.min(session.minX, rect.x0);
    session.minY = Math.min(session.minY, rect.y0);
    session.maxX = Math.max(session.maxX, rect.x1);
    session.maxY = Math.max(session.maxY, rect.y1);
  };

  const finishBlur = () => {
    const session = blurRef.current;
    if (!session) {
      return;
    }
    blurRef.current = null;
    const state = usePaintStore.getState();
    const rectX = Math.max(0, Math.floor(session.minX));
    const rectY = Math.max(0, Math.floor(session.minY));
    const width = Math.min(state.docWidth, Math.ceil(session.maxX)) - rectX;
    const height = Math.min(state.docHeight, Math.ceil(session.maxY)) - rectY;
    if (width <= 0 || height <= 0) {
      return;
    }
    const rect = { x: rectX, y: rectY, width, height };
    const beforeCanvas = document.createElement('canvas');
    beforeCanvas.width = session.layer.canvas.width;
    beforeCanvas.height = session.layer.canvas.height;
    const beforeCtx = beforeCanvas.getContext('2d', { willReadFrequently: true })!;
    beforeCtx.putImageData(session.before, 0, 0);
    const before = beforeCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const blurCtx = session.layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const blurred = blurCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const after = applyAlphaLock(session.layer.alphaLock, blurCtx, rect, before, blurred);
    const label = session.liquify ? '液状化' : MIX_HISTORY_LABELS[session.kind];
    history.push(
      createStrokeEntry(label, session.layer.canvas, rect, before, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    state.bumpRevision();
  };

  // 押した場所にあるテキストレイヤーを返す。上にあるものを優先する。
  //
  // 字そのものではなく、文字が収まる四角形で判定する。字の隙間や行間を押しても
  // 書き直しに入れるようにするため
  const findTextLayerAt = (layers: LayerData[], x: number, y: number): LayerData | null => {
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      const layer = layers[index];
      if (!isTextLayer(layer) || !layer.visible || !layer.text) {
        continue;
      }
      const content = layer.text;
      const measureCtx = measureCanvasRef.current.getContext('2d')!;
      measureCtx.font = `${content.fontSize}px ${content.fontFamily}`;
      const bounds = textBounds(content, (line) => measureCtx.measureText(line).width);
      if (
        x >= bounds.x &&
        x <= bounds.x + bounds.width &&
        y >= bounds.y &&
        y <= bounds.y + bounds.height
      ) {
        return layer;
      }
    }
    return null;
  };

  const recordColorUse = () => {
    const state = usePaintStore.getState();
    state.pushColorHistory(hsvToHex(state.color));
    void saveColorHistory(usePaintStore.getState().colorHistory);
  };

  // 入力中の文字をテキストレイヤーとして確定する。
  //
  // 絵に変換して終わりにはせず、元の文字と体裁をレイヤーに残す。こうしておくと
  // 確定したあとでも同じ場所を選んで書き直せる。何も入力されていなければ、
  // 新しく書いた場合はレイヤーを作らず、書き直しの場合はそのレイヤーを消す
  const confirmText = () => {
    const session = textSessionRef.current;
    const text = textareaRef.current?.value ?? '';
    textSessionRef.current = null;
    bumpOverlay();
    if (!session) {
      return;
    }
    const state = usePaintStore.getState();
    const content: TextContent = { ...currentTextStyle(), text, x: session.x, y: session.y };

    if (session.layerId) {
      const layer = state.layers.find((entry) => entry.id === session.layerId);
      if (!layer || !layer.text) {
        return;
      }
      const before = layer.text;
      if (before.text === text) {
        return;
      }
      const applyContent = (next: TextContent) => {
        const target = usePaintStore
          .getState()
          .layers.find((entry) => entry.id === session.layerId);
        if (!target) {
          return;
        }
        renderTextLayer(target.canvas, next);
        usePaintStore
          .getState()
          .updateLayer(target.id, { text: next, name: textLayerName(next.text) });
      };
      applyContent(content);
      recordColorUse();
      history.push({
        label: 'テキスト編集',
        bytes: layer.canvas.width * layer.canvas.height * 4,
        undo: () => applyContent(before),
        redo: () => applyContent(content),
      });
      return;
    }

    if (!text.trim()) {
      return;
    }
    const layer = createLayer(textLayerName(text), state.docWidth, state.docHeight);
    layer.kind = 'text';
    layer.text = content;
    renderTextLayer(layer.canvas, content);
    const activeIndex = state.layers.findIndex((entry) => entry.id === state.activeLayerId);
    const insertIndex = activeIndex >= 0 ? activeIndex + 1 : state.layers.length;
    state.addLayer(layer, insertIndex);
    recordColorUse();
    history.push({
      label: 'テキスト',
      bytes: layer.canvas.width * layer.canvas.height * 4,
      undo: () => usePaintStore.getState().removeLayer(layer.id),
      redo: () => usePaintStore.getState().addLayer(layer, insertIndex),
    });
  };

  const cancelText = () => {
    textSessionRef.current = null;
    bumpOverlay();
  };

  const startTextSession = (x: number, y: number) => {
    if (textSessionRef.current) {
      confirmText();
    }
    textSessionCounterRef.current += 1;
    textSessionRef.current = { x, y, key: textSessionCounterRef.current, initialText: '' };
    bumpOverlay();
  };

  // すでにあるテキストレイヤーを書き直す。文字の体裁もそのレイヤーのものに戻し、
  // 開いた直後に見た目が変わらないようにする
  const startTextEdit = (layer: LayerData) => {
    if (!layer.text) {
      return;
    }
    if (textSessionRef.current) {
      confirmText();
    }
    const store = usePaintStore.getState();
    store.setActiveLayer(layer.id);
    store.setTextFontFamily(layer.text.fontFamily);
    store.setTextFontSize(layer.text.fontSize);
    store.setTextVertical(layer.text.vertical);
    const parsed = hexToHsv(layer.text.color);
    if (parsed) {
      store.setColor(parsed);
    }
    textSessionCounterRef.current += 1;
    textSessionRef.current = {
      x: layer.text.x,
      y: layer.text.y,
      key: textSessionCounterRef.current,
      layerId: layer.id,
      initialText: layer.text.text,
    };
    bumpOverlay();
  };

  useEffect(() => {
    if (!textSessionRef.current) {
      return;
    }
    // 入力欄を出した直後に、同じクリックの「離した」通知が届いて入力欄から
    // 選択が外れることがある。少し待ってから入力欄を選ぶ
    const timer = window.setTimeout(() => {
      if (
        textSessionRef.current &&
        textareaRef.current &&
        document.activeElement !== textareaRef.current
      ) {
        textareaRef.current.focus();
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayTick]);

  const executeFill = (x: number, y: number) => {
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer || state.docWidth === 0 || transformRef.current) {
      return;
    }
    if (isTextLayer(layer)) {
      showNotice(TEXT_LAYER_NOTICE);
      return;
    }
    if (isVectorLayer(layer)) {
      showNotice(VECTOR_LAYER_NOTICE);
      return;
    }
    if (isSourceLayer(layer)) {
      showNotice(SOURCE_LAYER_NOTICE);
      return;
    }
    if (
      layer.id === findPaperLayerId(state.layers) ||
      layer.kind === 'folder' ||
      layer.kind === 'adjustment'
    ) {
      showNotice(PAPER_NOTICE);
      return;
    }
    const referenceLayer = state.referenceLayerId
      ? state.layers.find((entry) => entry.id === state.referenceLayerId)
      : undefined;
    let reference: Uint8ClampedArray;
    if (referenceLayer) {
      reference = referenceLayer.canvas
        .getContext('2d', { willReadFrequently: true })!
        .getImageData(0, 0, state.docWidth, state.docHeight).data;
    } else {
      const composite = document.createElement('canvas');
      composite.width = state.docWidth;
      composite.height = state.docHeight;
      const compositeCtx = composite.getContext('2d', { willReadFrequently: true })!;
      compositeLayers(compositeCtx, state.layers, state.docWidth, state.docHeight);
      reference = compositeCtx.getImageData(0, 0, state.docWidth, state.docHeight).data;
    }
    const result = computeFillMask(
      reference,
      state.docWidth,
      state.docHeight,
      x,
      y,
      state.fillTolerance,
      state.fillGapClose,
      state.settings.antialias,
    );
    if (!result) {
      return;
    }
    const { rect, alpha } = result;
    const selection = state.selection;
    if (selection) {
      for (let row = 0; row < rect.height; row++) {
        for (let col = 0; col < rect.width; col++) {
          const index = row * rect.width + col;
          const docIndex = (rect.y + row) * state.docWidth + (rect.x + col);
          alpha[index] = (alpha[index] * selection.alpha[docIndex]) / 255;
        }
      }
    }
    const [red, green, blue] = hsvToRgb(state.color);
    const patch = new ImageData(rect.width, rect.height);
    for (let i = 0; i < alpha.length; i++) {
      const offset = i * 4;
      patch.data[offset] = red;
      patch.data[offset + 1] = green;
      patch.data[offset + 2] = blue;
      patch.data[offset + 3] = alpha[i];
    }
    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = rect.width;
    patchCanvas.height = rect.height;
    patchCanvas.getContext('2d')!.putImageData(patch, 0, 0);
    const layerCtx = layer.canvas.getContext('2d')!;
    const before = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    layerCtx.globalAlpha = state.brushOpacity;
    layerCtx.drawImage(patchCanvas, rect.x, rect.y);
    layerCtx.globalAlpha = 1;
    const filled = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const after = applyAlphaLock(layer.alphaLock, layerCtx, rect, before, filled);
    history.push(
      createStrokeEntry('塗りつぶし', layer.canvas, rect, before, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    recordColorUse();
    state.bumpRevision();
  };

  // 投げ縄塗り・等高線塗り。囲んだ内側を、選択範囲があればその中だけ塗る
  const executeLassoFill = (session: LassoFillSession) => {
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer || state.docWidth === 0) {
      return;
    }
    const coverage = polygonCoverage(
      session.points,
      state.docWidth,
      state.docHeight,
      state.settings.antialias,
    );
    if (!coverage) {
      return;
    }
    const { rect, alpha } = coverage;
    const selection = state.selection;
    if (selection) {
      for (let row = 0; row < rect.height; row++) {
        for (let col = 0; col < rect.width; col++) {
          const index = row * rect.width + col;
          const docIndex = (rect.y + row) * state.docWidth + (rect.x + col);
          alpha[index] = (alpha[index] * selection.alpha[docIndex]) / 255;
        }
      }
    }
    const [red, green, blue] = hsvToRgb(state.color);
    const patch = new ImageData(rect.width, rect.height);
    if (session.kind === 'contour') {
      const from: Rgba = [red, green, blue, 255];
      let to: Rgba = [red, green, blue, 0];
      if (state.gradientStyle === 'fgBg') {
        const bg = hexToHsv(state.bgColor);
        const [bgRed, bgGreen, bgBlue] = bg ? hsvToRgb(bg) : [255, 255, 255];
        to = [bgRed, bgGreen, bgBlue, 255];
      }
      patch.data.set(contourFillPixels(coverage, from, to));
    } else {
      for (let i = 0; i < alpha.length; i++) {
        const offset = i * 4;
        patch.data[offset] = red;
        patch.data[offset + 1] = green;
        patch.data[offset + 2] = blue;
        patch.data[offset + 3] = alpha[i];
      }
    }
    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = rect.width;
    patchCanvas.height = rect.height;
    patchCanvas.getContext('2d')!.putImageData(patch, 0, 0);
    const layerCtx = layer.canvas.getContext('2d')!;
    const before = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    layerCtx.globalAlpha = state.brushOpacity;
    layerCtx.drawImage(patchCanvas, rect.x, rect.y);
    layerCtx.globalAlpha = 1;
    const filled = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const after = applyAlphaLock(layer.alphaLock, layerCtx, rect, before, filled);
    const label = session.kind === 'contour' ? '等高線塗り' : '投げ縄塗り';
    history.push(
      createStrokeEntry(label, layer.canvas, rect, before, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    recordColorUse();
    state.bumpRevision();
  };

  // 線の始点からの長さを足していき、「入り」（描き始めを細くする）の倍率を
  // 各スタンプに持たせる。
  // 「抜き」（描き終わりを細くする）は終点が決まるまで計算できないので、
  // 線を確定するときに全体を描き直して反映する
  const annotateStrokeStamps = (session: StrokeSession, stamps: StampPoint[]) => {
    for (const stamp of stamps) {
      if (session.lastStampX !== null && session.lastStampY !== null) {
        session.strokeDistance += Math.hypot(
          stamp.x - session.lastStampX,
          stamp.y - session.lastStampY,
        );
      }
      session.lastStampX = stamp.x;
      session.lastStampY = stamp.y;
      stamp.taper =
        session.taperIn > 0 ? Math.min(1, session.strokeDistance / session.taperIn) : 1;
      if (session.rotateJitter) {
        stamp.angle = Math.random() * Math.PI * 2;
      }
      if (session.dynamics) {
        stamp.random = Math.random();
      }
    }
  };

  // 影響元（傾き・速さ）の値を入力点に付ける。影響元を使わない線では何もしない
  const dynamicsOfInput = (
    session: StrokeSession,
    x: number,
    y: number,
    tiltX: number | undefined,
    tiltY: number | undefined,
    ts: number | undefined,
  ): { tilt?: number; speed?: number } => {
    if (!session.dynamics) {
      return {};
    }
    const previousSpeed = session.smoothedSpeed ?? 0;
    let speed = previousSpeed;
    if (ts !== undefined && session.lastInputTs !== undefined && ts > session.lastInputTs) {
      const current = speedAmount(Math.hypot(x - session.lastX, y - session.lastY), ts - session.lastInputTs);
      // 入力 1 回ぶんの速さはばらつくので、前の値となだらかにつなぐ
      speed = previousSpeed + (current - previousSpeed) * 0.3;
    }
    if (ts !== undefined) {
      session.lastInputTs = ts;
    }
    session.smoothedSpeed = speed;
    return { tilt: tiltAmount(tiltX, tiltY), speed };
  };

  // 描き始めに描画を待たせておいたスタンプを、その間に読み取れた最大の筆圧で描く
  const flushPendingStamps = (session: StrokeSession) => {
    if (!session.pendingStamps) {
      return;
    }
    const pending = session.pendingStamps;
    session.pendingStamps = null;
    drawStamps(
      session,
      pending.map((stamp) => ({
        ...stamp,
        pressure: Math.max(stamp.pressure, session.maxRawPressure),
      })),
    );
  };

  // 貯めておいた入力点をまとめてブラシのスタンプに変える。
  // 届いた順に処理する必要があるので、線を確定する前と画面を描き直す前には必ず呼ぶ
  const drainStrokeInput = () => {
    const queue = inputQueueRef.current;
    if (queue.length === 0) {
      return;
    }
    const session = strokeRef.current;
    inputQueueRef.current = [];
    if (!session) {
      // 受け取る線が無いまま入力だけ貯まっていた状態。ここに入るぶんは
      // まるごと捨てられているので、描かれない線の直接の証拠になる
      inputLog.log('drain-dropped', { n: queue.length });
      return;
    }
    const stampsBefore = session.stampCount;
    for (const item of queue) {
      session.maxRawPressure = Math.max(session.maxRawPressure, item.raw);
      if (item.raw > PRESSURE_SENSED_MIN) {
        session.pressureSum += item.raw;
        session.pressureSamples += 1;
        session.lastSensedPressure = item.raw;
      }
      session.inputSamples += 1;
      const dynamicsValues = dynamicsOfInput(session, item.x, item.y, item.tiltX, item.tiltY, item.ts);
      session.pathLength += Math.hypot(item.x - session.lastX, item.y - session.lastY);
      session.lastX = item.x;
      session.lastY = item.y;
      const stabilized = session.stabilizer.addPoint({
        x: item.x,
        y: item.y,
        pressure: pressureValue(item.pointerType, item.raw, session),
        ...dynamicsValues,
      });
      const stamps = session.curve.addPoint(stabilized).flatMap((p) => session.spacer.addPoint(p));
      annotateStrokeStamps(session, stamps);
      session.stampCount += stamps.length;
      session.recordedPoints.push(...stamps.map((s) => ({ ...s })));
      if (
        session.pendingStamps &&
        item.t - session.startTime < PEN_WARMUP_MS &&
        session.inputSamples < PEN_WARMUP_SAMPLES
      ) {
        session.pendingStamps.push(...stamps);
        continue;
      }
      flushPendingStamps(session);
      drawStamps(session, stamps);
    }
    inputLog.log('drain', {
      n: queue.length,
      stamps: session.stampCount - stampsBefore,
      total: session.stampCount,
      pending: session.pendingStamps ? session.pendingStamps.length : null,
      lastPressure: session.lastSensedPressure,
    });
  };
  drainStrokeInputRef.current = drainStrokeInput;

  const executeAutoSelect = (x: number, y: number, addMode: boolean, subtractMode: boolean) => {
    const state = usePaintStore.getState();
    if (state.docWidth === 0 || x < 0 || y < 0 || x >= state.docWidth || y >= state.docHeight) {
      return;
    }
    const composite = document.createElement('canvas');
    composite.width = state.docWidth;
    composite.height = state.docHeight;
    const compositeCtx = composite.getContext('2d', { willReadFrequently: true })!;
    compositeLayers(compositeCtx, state.layers, state.docWidth, state.docHeight);
    const reference = compositeCtx.getImageData(0, 0, state.docWidth, state.docHeight).data;
    const result = computeFillMask(
      reference,
      state.docWidth,
      state.docHeight,
      x,
      y,
      state.fillTolerance,
      0,
    );
    if (!result) {
      return;
    }
    const mask = new Uint8Array(state.docWidth * state.docHeight);
    for (let row = 0; row < result.rect.height; row++) {
      for (let col = 0; col < result.rect.width; col++) {
        mask[(result.rect.y + row) * state.docWidth + (result.rect.x + col)] =
          result.alpha[row * result.rect.width + col];
      }
    }
    let selection = selectionFromMask(state.docWidth, state.docHeight, mask);
    if (selection && state.selection) {
      if (addMode) {
        selection = unionSelections(state.selection, selection, state.docWidth, state.docHeight);
      } else if (subtractMode) {
        selection = subtractSelections(
          state.selection,
          selection,
          state.docWidth,
          state.docHeight,
        );
      }
    }
    state.setSelection(selection);
    bumpOverlay();
  };

  // 塗りつぶし範囲の計算結果は一部の四角形ぶんしかないので、絵と同じ大きさに広げる。
  // これを重ねると、線画の内側だけに描くよう制限できる
  const buildReferenceMaskCanvas = (
    docWidth: number,
    docHeight: number,
    result: { rect: { x: number; y: number; width: number; height: number }; alpha: Uint8Array },
  ): HTMLCanvasElement => {
    const patch = document.createElement('canvas');
    patch.width = result.rect.width;
    patch.height = result.rect.height;
    const patchCtx = patch.getContext('2d')!;
    const patchImage = patchCtx.createImageData(result.rect.width, result.rect.height);
    for (let i = 0; i < result.alpha.length; i++) {
      patchImage.data[i * 4 + 3] = result.alpha[i];
    }
    patchCtx.putImageData(patchImage, 0, 0);
    const full = document.createElement('canvas');
    full.width = docWidth;
    full.height = docHeight;
    full.getContext('2d')!.drawImage(patch, result.rect.x, result.rect.y);
    return full;
  };

  const commitBuffer = (
    label: string,
    layer: LayerData,
    buffer: HTMLCanvasElement,
    opacity: number,
    erasing: boolean,
    bounds: Pick<StampTarget, 'minX' | 'minY' | 'maxX' | 'maxY'>,
    targetCanvas?: HTMLCanvasElement,
    extraMask?: HTMLCanvasElement | null,
  ) => {
    const state = usePaintStore.getState();
    const rectX = Math.max(0, Math.floor(bounds.minX));
    const rectY = Math.max(0, Math.floor(bounds.minY));
    const rectRight = Math.min(state.docWidth, Math.ceil(bounds.maxX));
    const rectBottom = Math.min(state.docHeight, Math.ceil(bounds.maxY));
    const width = rectRight - rectX;
    const height = rectBottom - rectY;
    if (width <= 0 || height <= 0) {
      // 置いた形が絵の外にはみ出しているなど、貼り付ける範囲が無い場合。
      // 線としては成立しているのに何も残らないので、必ず記録する
      inputLog.log('commit-empty-rect', {
        label,
        minX: round1(bounds.minX),
        minY: round1(bounds.minY),
        maxX: round1(bounds.maxX),
        maxY: round1(bounds.maxY),
        doc: `${state.docWidth}x${state.docHeight}`,
      });
      renderNow();
      return;
    }
    let sourceBuffer = buffer;
    const selection = state.selection;
    if (selection || extraMask) {
      const masked = document.createElement('canvas');
      masked.width = state.docWidth;
      masked.height = state.docHeight;
      const maskedCtx = masked.getContext('2d')!;
      maskedCtx.drawImage(buffer, 0, 0);
      if (selection) {
        maskedCtx.globalCompositeOperation = 'destination-in';
        maskedCtx.drawImage(selection.canvas, 0, 0);
      }
      if (extraMask) {
        maskedCtx.globalCompositeOperation = 'destination-in';
        maskedCtx.drawImage(extraMask, 0, 0);
      }
      sourceBuffer = masked;
    }
    const canvas = targetCanvas ?? layer.canvas;
    const layerCtx = canvas.getContext('2d')!;
    const rect = { x: rectX, y: rectY, width, height };
    const before = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    layerCtx.globalAlpha = opacity;
    layerCtx.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    layerCtx.drawImage(sourceBuffer, 0, 0);
    layerCtx.globalAlpha = 1;
    layerCtx.globalCompositeOperation = 'source-over';
    const drawn = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    // マスクを編集しているときは、マスク自身の濃さを変えるのが目的なのでロックしない
    const after = applyAlphaLock(!targetCanvas && layer.alphaLock, layerCtx, rect, before, drawn);
    // 貼り付けた結果、絵が実際にどれだけ変わったかを測る。線としては成立して
    // いるのに画面に出ない場合、ここが 0 になっているかどうかで
    // 「描けていない」のか「描けているが見えない」のかを切り分けられる
    if (inputLog.enabled) {
      inputLog.log('commit', {
        label,
        rect: `${rect.x},${rect.y} ${rect.width}x${rect.height}`,
        ...measureChange(before, after),
        opacity,
        erasing,
        layerOpacity: layer.opacity,
        layerVisible: layer.visible,
        blend: layer.blendMode,
        alphaLock: layer.alphaLock === true,
        masked: Boolean(targetCanvas),
        selection: state.selection !== null,
        refMask: Boolean(extraMask),
      });
    }
    history.push(
      createStrokeEntry(label, canvas, rect, before, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    state.bumpRevision();
  };

  const finishStroke = (reason = '?') => {
    // 貯まっている入力点を先に描かないと、線の終わりが欠けたまま確定してしまう
    drainStrokeInput();
    const session = strokeRef.current;
    if (!session) {
      inputLog.log('finish-noop', { reason });
      return;
    }
    strokeRef.current = null;
    flushPendingStamps(session);
    const rest = [
      ...session.stabilizer.finish().flatMap((point) => session.curve.addPoint(point)),
      ...session.curve.finish(),
    ];
    const lastStamps = rest.flatMap((point) => session.spacer.addPoint(point));
    annotateStrokeStamps(session, lastStamps);
    session.stampCount += lastStamps.length;
    session.recordedPoints.push(...lastStamps.map((s) => ({ ...s })));
    drawStamps(session, lastStamps);
    // 入り抜きで、その線がいちばん太くなったところの倍率。
    // 1 未満なら、設定した太さになる区間が無かったことになる
    let taperPeak = 1;
    const SHORT_STROKE_MS = 220;
    const tapMaxPath = Math.max(10, session.baseSize * 0.75);
    if (
      session.isPen &&
      session.recordedPoints.length > 0 &&
      performance.now() - session.startTime < SHORT_STROKE_MS &&
      session.pathLength <= tapMaxPath
    ) {
      // 点を打っただけ、またはごく短い線のときは、触れている間に読み取った
      // 筆圧の平均で全体を描き直す（弱く触れれば細く、強く押せば太くなる）。
      //
      // ここで最大値を使うと、触れた直後の一瞬の跳ね上がりに引っ張られて
      // 太くなりすぎる。最小値を使うと、離す直前の落ち込みに引っ張られて
      // ほとんど消えてしまい、押しても反応していないように見える。
      // 一瞬のブレに左右されにくい平均値ならどちらも避けられる。
      //
      // 筆圧を読み取る前に離れてしまい、平均が取れなかったときだけ、
      // 点が見えなくならないよう中くらいの値を使う。
      // 速く長く動かした線は書き直さず、そのときどきの筆圧のまま残す
      // （全体を書き直すと、離した瞬間に太さが跳ねてしまうため）
      const DEFAULT_TAP_PRESSURE = 0.5;
      // 平均は「実際に読み取れた筆圧」だけで計算する。触れた直後のまだ 0 の
      // ぶんまで数に入れると平均が下がり、本来より細くて薄い点になってしまう
      const meanRawPressure =
        session.pressureSamples > 0 ? session.pressureSum / session.pressureSamples : 0;
      const fallbackPressure =
        session.pressureSamples > 0 ? meanRawPressure : DEFAULT_TAP_PRESSURE;
      const state = usePaintStore.getState();
      session.bufferCtx.clearRect(0, 0, state.docWidth, state.docHeight);
      invalidateStrokeTexture(session);
      session.minX = Number.POSITIVE_INFINITY;
      session.minY = Number.POSITIVE_INFINITY;
      session.maxX = Number.NEGATIVE_INFINITY;
      session.maxY = Number.NEGATIVE_INFINITY;
      drawStamps(
        session,
        session.recordedPoints.map((p) => ({ ...p, pressure: fallbackPressure, taper: 1 })),
      );
    } else if (
      (session.taperIn > 0 || session.taperOut > 0) &&
      session.recordedPoints.length > 1
    ) {
      // 入り・抜き: 線の長さが決まったので、始点からの距離に応じた「入り」と、
      // 終点からの距離に応じた「抜き」の細さを全スタンプに反映して描き直す
      const distances: number[] = [0];
      for (let i = 1; i < session.recordedPoints.length; i++) {
        const prev = session.recordedPoints[i - 1];
        const curr = session.recordedPoints[i];
        distances.push(distances[i - 1] + Math.hypot(curr.x - prev.x, curr.y - prev.y));
      }
      const total = distances[distances.length - 1];
      if (total > 0) {
        const state = usePaintStore.getState();
        session.bufferCtx.clearRect(0, 0, state.docWidth, state.docHeight);
      invalidateStrokeTexture(session);
        session.minX = Number.POSITIVE_INFINITY;
        session.minY = Number.POSITIVE_INFINITY;
        session.maxX = Number.NEGATIVE_INFINITY;
        session.maxY = Number.NEGATIVE_INFINITY;
        const factors = taperFactors(distances, session.taperIn, session.taperOut);
        taperPeak = factors.length > 0 ? Math.max(...factors) : 1;
        drawStamps(
          session,
          session.recordedPoints.map((p, i) => ({ ...p, taper: factors[i] })),
        );
      }
    }
    if (usePaintStore.getState().quickMask) {
      const state = usePaintStore.getState();
      state.setSelection(
        paintSelection(
          state.selection,
          strokeImage(session),
          session.opacity,
          session.erasing,
          state.docWidth,
          state.docHeight,
        ),
      );
      renderNow();
      return;
    }
    const maskTarget =
      usePaintStore.getState().editingMaskId === session.layer.id
        ? (session.layer.mask ?? undefined)
        : undefined;
    commitBuffer(
      maskTarget ? 'マスク編集' : session.erasing ? '消しゴム' : 'ブラシ',
      session.layer,
      strokeImage(session),
      session.opacity,
      session.erasing,
      session,
      maskTarget,
      session.referenceMask,
    );
    inputLog.log('stroke-finish', {
      reason,
      id: session.pointerId,
      pen: session.isPen,
      stamps: session.stampCount,
      points: session.recordedPoints.length,
      inputs: session.inputSamples,
      path: round1(session.pathLength),
      durationMs: round1(performance.now() - session.startTime),
      maxPressure: session.maxRawPressure,
      pressureSamples: session.pressureSamples,
      // 線を引き終えた時点で目印が出ていたか。消えていれば、引いている最中に
      // 前の接触の通知が届いていたことになる
      cursor: cursorVisible(),
      taperPeak,
      meanPressure:
        session.pressureSamples > 0
          ? Math.round((session.pressureSum / session.pressureSamples) * 1000) / 1000
          : 0,
    });
  };

  const rebuildShapePreview = (session: ShapeSession) => {
    const { docWidth: width, docHeight: height } = usePaintStore.getState();
    session.bufferCtx.clearRect(0, 0, width, height);
    session.minX = Number.POSITIVE_INFINITY;
    session.minY = Number.POSITIVE_INFINITY;
    session.maxX = Number.NEGATIVE_INFINITY;
    session.maxY = Number.NEGATIVE_INFINITY;
    const spacer = new StrokeSpacer(session.spacingPx);
    for (const point of shapeOutline(
      session.kind,
      session.start,
      session.end,
      session.control,
      session.constrain,
    )) {
      drawStamps(session, spacer.addPoint({ ...point, pressure: 1 }));
    }
  };

  const commitShape = () => {
    const session = shapeRef.current;
    if (!session) {
      return;
    }
    shapeRef.current = null;
    commitBuffer('図形', session.layer, session.buffer, session.opacity, false, session);
  };

  const rebuildGradientPreview = (session: GradientSession) => {
    const { docWidth: width, docHeight: height } = usePaintStore.getState();
    session.bufferCtx.clearRect(0, 0, width, height);
    const dist = Math.hypot(session.end.x - session.start.x, session.end.y - session.start.y);
    if (dist < 1) {
      return;
    }
    const fgHex = hsvToHex(usePaintStore.getState().color);
    const [fgR, fgG, fgB] = hsvToRgb(usePaintStore.getState().color);
    const toColor = session.style === 'fgBg' ? session.bgColor : `rgba(${fgR}, ${fgG}, ${fgB}, 0)`;
    const gradient =
      session.kind === 'linear'
        ? session.bufferCtx.createLinearGradient(
            session.start.x,
            session.start.y,
            session.end.x,
            session.end.y,
          )
        : session.bufferCtx.createRadialGradient(
            session.start.x,
            session.start.y,
            0,
            session.start.x,
            session.start.y,
            dist,
          );
    gradient.addColorStop(0, fgHex);
    gradient.addColorStop(1, toColor);
    session.bufferCtx.fillStyle = gradient;
    session.bufferCtx.fillRect(0, 0, width, height);
  };

  const commitGradient = () => {
    const session = gradientRef.current;
    if (!session) {
      return;
    }
    gradientRef.current = null;
    commitBuffer('グラデーション', session.layer, session.buffer, session.opacity, false, session);
  };

  const finishSelect = () => {
    const session = selectRef.current;
    if (!session) {
      return;
    }
    selectRef.current = null;
    const state = usePaintStore.getState();
    const dragLength = Math.hypot(session.end.x - session.start.x, session.end.y - session.start.y);
    let selection = null;
    if (session.kind === 'pen' || session.kind === 'penErase') {
      const stroke = strokeSelection(state.docWidth, state.docHeight, session.points, session.size);
      if (!stroke) {
        bumpOverlay();
        return;
      }
      if (session.kind === 'pen') {
        selection = state.selection
          ? unionSelections(state.selection, stroke, state.docWidth, state.docHeight)
          : stroke;
      } else {
        selection = state.selection
          ? subtractSelections(state.selection, stroke, state.docWidth, state.docHeight)
          : null;
      }
    } else if (session.kind === 'lasso') {
      selection = lassoSelection(state.docWidth, state.docHeight, session.points);
    } else if (dragLength >= 3) {
      selection =
        session.kind === 'rect'
          ? rectSelection(state.docWidth, state.docHeight, session.start, session.end)
          : ellipseSelection(state.docWidth, state.docHeight, session.start, session.end);
    }
    state.setSelection(selection);
    bumpOverlay();
  };

  const finishPolyline = () => {
    const session = polylineRef.current;
    if (!session) {
      return;
    }
    polylineRef.current = null;
    const state = usePaintStore.getState();
    const selection = lassoSelection(state.docWidth, state.docHeight, session.points);
    if (selection) {
      state.setSelection(selection);
    }
    bumpOverlay();
  };

  const addPolylinePoint = (point: ShapePoint) => {
    const now = performance.now();
    const session = polylineRef.current;
    if (!session) {
      polylineRef.current = { points: [point], hover: point, lastDownAt: now };
      bumpOverlay();
      return;
    }
    const threshold = POLYLINE_CLOSE_SCREEN_PX / usePaintStore.getState().view.scale;
    const last = session.points[session.points.length - 1];
    const isDoubleClick =
      now - session.lastDownAt < POLYLINE_DOUBLE_CLICK_MS &&
      Math.hypot(point.x - last.x, point.y - last.y) <= threshold;
    if (isDoubleClick || isPolylineClosing(session.points, point, threshold)) {
      finishPolyline();
      return;
    }
    session.points.push(point);
    session.hover = point;
    session.lastDownAt = now;
    bumpOverlay();
  };

  useEffect(() => {
    // 道具を替えたら、打ちかけの折れ線は捨てる
    if (polylineRef.current && (tool !== 'select' || selectKind !== 'polyline')) {
      polylineRef.current = null;
      bumpOverlay();
    }
  }, [tool, selectKind]);

  const startTransform = useCallback(() => {
    if (transformRef.current) {
      return;
    }
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer || state.docWidth === 0) {
      return;
    }
    if (isVectorLayer(layer)) {
      showNotice(VECTOR_LAYER_NOTICE);
      return;
    }
    if (
      layer.id === findPaperLayerId(state.layers) ||
      layer.kind === 'folder' ||
      layer.kind === 'adjustment'
    ) {
      showNotice(PAPER_NOTICE);
      return;
    }
    if (layer.source?.type === 'fill') {
      showNotice('べた塗りレイヤーは全面を塗るので変形できません');
      return;
    }
    if (layer.source) {
      // 画像素材は元の画像と置いた四隅を持っているので、そこから変形を始める。
      // 確定したら四隅だけを覚え直し、元の画像から描き直すので荒れない
      const imageSource = layer.source;
      const layerCtx = layer.canvas.getContext('2d')!;
      const backup = layerCtx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
      layerCtx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      const placed = quadBounds(imageSource.quad);
      transformRef.current = {
        layer,
        source: imageSource.image,
        backup,
        origBounds: placed,
        quad: imageSource.quad,
        mode: 'free',
        cornerAction: 'scale',
        mesh: null,
      };
      state.setSelection(null);
      bumpOverlay();
      renderNow();
      return;
    }
    // 置いたばかりの画像や文字は、そのぶんだけを囲む。絵の全体を囲むと
    // 四隅の取っ手が画面の端まで離れてしまい、小さく置いたものを
    // その場で直せない
    const requested = state.transformRequestBounds;
    const selection = requested ? null : state.selection;
    const bounds =
      requested ??
      (state.selection
        ? state.selection.bounds
        : { x: 0, y: 0, width: state.docWidth, height: state.docHeight });
    if (bounds.width <= 0 || bounds.height <= 0) {
      return;
    }
    const layerCtx = layer.canvas.getContext('2d')!;
    const backup = layerCtx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    const source = document.createElement('canvas');
    source.width = bounds.width;
    source.height = bounds.height;
    const sourceCtx = source.getContext('2d')!;
    sourceCtx.drawImage(layer.canvas, -bounds.x, -bounds.y);
    if (selection) {
      sourceCtx.globalCompositeOperation = 'destination-in';
      sourceCtx.drawImage(selection.canvas, -bounds.x, -bounds.y);
      sourceCtx.globalCompositeOperation = 'source-over';
      layerCtx.globalCompositeOperation = 'destination-out';
      layerCtx.drawImage(selection.canvas, 0, 0);
      layerCtx.globalCompositeOperation = 'source-over';
    } else {
      layerCtx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    }
    transformRef.current = {
      layer,
      source,
      backup,
      origBounds: bounds,
      quad: quadFromRect(bounds.x, bounds.y, bounds.width, bounds.height),
      mode: 'free',
      // 角をつかんだら、まずは縦横の比を保ったまま大きさを変える。形をゆがめたい
      // ときのほうが少ないので、そちらを選んでもらう
      cornerAction: 'scale',
      mesh: null,
    };
    state.setSelection(null);
    bumpOverlay();
    renderNow();
  }, [renderNow]);

  // 変形が「ずらしただけ」なら、そのずれ幅を返す。回転・拡大・歪みが入っていれば null
  const pureTranslationOf = (session: TransformSession): { x: number; y: number } | null => {
    if (session.mode === 'mesh') {
      return null;
    }
    const original = quadFromRect(
      session.origBounds.x,
      session.origBounds.y,
      session.origBounds.width,
      session.origBounds.height,
    );
    const corners: CornerKey[] = ['tl', 'tr', 'br', 'bl'];
    const shift = {
      x: session.quad.tl.x - original.tl.x,
      y: session.quad.tl.y - original.tl.y,
    };
    // 画素の丸めぶんはずれるので、1 画素までは同じ動きとみなす
    const same = corners.every(
      (key) =>
        Math.abs(session.quad[key].x - original[key].x - shift.x) < 1 &&
        Math.abs(session.quad[key].y - original[key].y - shift.y) < 1,
    );
    return same ? shift : null;
  };

  const applyTransform = () => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    transformRef.current = null;
    transformDragRef.current = null;
    const state = usePaintStore.getState();
    const layerCtx = session.layer.canvas.getContext('2d')!;
    if (session.mode === 'mesh' && session.mesh) {
      drawMeshWarped(layerCtx, session.source, session.mesh);
    } else {
      drawWarped(layerCtx, session.source, session.quad);
    }
    const warpedBounds =
      session.mode === 'mesh' && session.mesh ? meshBounds(session.mesh) : quadBounds(session.quad);
    const rectX = Math.max(0, Math.floor(Math.min(session.origBounds.x, warpedBounds.x)));
    const rectY = Math.max(0, Math.floor(Math.min(session.origBounds.y, warpedBounds.y)));
    const rectRight = Math.min(
      state.docWidth,
      Math.ceil(
        Math.max(
          session.origBounds.x + session.origBounds.width,
          warpedBounds.x + warpedBounds.width,
        ),
      ),
    );
    const rectBottom = Math.min(
      state.docHeight,
      Math.ceil(
        Math.max(
          session.origBounds.y + session.origBounds.height,
          warpedBounds.y + warpedBounds.height,
        ),
      ),
    );
    const rect = {
      x: rectX,
      y: rectY,
      width: Math.max(1, rectRight - rectX),
      height: Math.max(1, rectBottom - rectY),
    };
    const backupCanvas = document.createElement('canvas');
    backupCanvas.width = session.layer.canvas.width;
    backupCanvas.height = session.layer.canvas.height;
    const backupCtx = backupCanvas.getContext('2d', { willReadFrequently: true })!;
    backupCtx.putImageData(session.backup, 0, 0);
    const before = backupCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const after = layerCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
    const entry = createStrokeEntry('変形', session.layer.canvas, rect, before, after, () =>
      usePaintStore.getState().bumpRevision(),
    );
    if (isTextLayer(session.layer) && session.layer.text) {
      // ずらしただけなら文字の位置を直して、テキストレイヤーのまま残す。
      // 回したり歪めたりした形は文字では表せないので、そのときは文字を手放す
      const shift = pureTranslationOf(session);
      const beforeText = session.layer.text;
      const afterText = shift ? { ...beforeText, x: beforeText.x + shift.x, y: beforeText.y + shift.y } : undefined;
      const setText = (content: TextContent | undefined) => {
        usePaintStore
          .getState()
          .updateLayer(session.layer.id, { kind: content ? 'text' : 'layer', text: content });
      };
      setText(afterText);
      if (!afterText) {
        showNotice('回転・拡大縮小をしたので、テキストレイヤーを絵にしました');
      }
      history.push({
        label: entry.label,
        bytes: entry.bytes,
        undo: () => {
          entry.undo();
          setText(beforeText);
        },
        redo: () => {
          entry.redo();
          setText(afterText);
        },
      });
    } else if (session.layer.source && session.layer.source.type !== 'fill') {
      // 四隅で表せる形なら置き方を覚え直して画像素材のまま残す。
      // メッシュ変形の形は四隅では表せないので、そのときは元の画像を手放す
      const layerId = session.layer.id;
      const beforeSource = session.layer.source;
      const afterSource =
        session.mode === 'mesh' && session.mesh ? undefined : { ...beforeSource, quad: session.quad };
      const setSource = (source: typeof beforeSource | undefined) => {
        usePaintStore.getState().updateLayer(layerId, { source });
      };
      setSource(afterSource);
      if (!afterSource) {
        showNotice('メッシュ変形をしたので、画像素材レイヤーを絵にしました');
      }
      history.push({
        label: entry.label,
        bytes: entry.bytes,
        undo: () => {
          entry.undo();
          setSource(beforeSource);
        },
        redo: () => {
          entry.redo();
          setSource(afterSource);
        },
      });
    } else {
      history.push(entry);
    }
    bumpOverlay();
    state.bumpRevision();
  };

  const cancelTransform = () => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    transformRef.current = null;
    transformDragRef.current = null;
    session.layer.canvas.getContext('2d')!.putImageData(session.backup, 0, 0);
    bumpOverlay();
    usePaintStore.getState().bumpRevision();
  };

  const flipTransform = (axis: 'horizontal' | 'vertical') => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    if (session.mode === 'mesh' && session.mesh) {
      session.mesh = flipMesh(session.mesh, axis);
    } else {
      session.quad = flipQuad(session.quad, axis);
    }
    bumpOverlay();
    scheduleRender();
  };

  // メッシュの格子の数を変える。つまみの位置は元の範囲に並べ直す
  const setMeshDivisions = (cells: number) => {
    const session = transformRef.current;
    if (!session || session.mode !== 'mesh') {
      return;
    }
    transformDragRef.current = null;
    session.mesh = createMeshGrid(session.origBounds, cells + 1, cells + 1);
    bumpOverlay();
    scheduleRender();
  };

  const toggleMeshMode = () => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    transformDragRef.current = null;
    if (session.mode === 'free') {
      session.mode = 'mesh';
      if (!session.mesh) {
        session.mesh = createMeshGrid(session.origBounds, 3, 3);
      }
    } else {
      session.mode = 'free';
    }
    bumpOverlay();
    scheduleRender();
  };

  const setCornerAction = (action: CornerAction) => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    transformDragRef.current = null;
    session.cornerAction = action;
    bumpOverlay();
  };

  const setTransformSize = (width: number, height: number) => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    session.quad = setQuadSize(session.quad, Math.max(1, width), Math.max(1, height));
    bumpOverlay();
    scheduleRender();
  };

  useEffect(() => {
    if (transformRequestId > 0) {
      startTransform();
      // 一度きりの指定なので、始められなかったときも忘れる
      usePaintStore.getState().clearTransformRequestBounds();
    }
  }, [transformRequestId, startTransform]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        return;
      }
      const state = usePaintStore.getState();
      const key = event.key.toLowerCase();
      const withModifier = event.ctrlKey || event.metaKey;
      if (event.code === 'Space') {
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (event.key === 'Enter' && transformRef.current) {
        event.preventDefault();
        applyTransform();
        return;
      }
      if (event.key === 'Enter' && polylineRef.current) {
        event.preventDefault();
        finishPolyline();
        return;
      }
      if (event.key === 'Escape') {
        if (transformRef.current) {
          cancelTransform();
          return;
        }
        if (shapeRef.current) {
          shapeRef.current = null;
          renderNow();
          return;
        }
        if (gradientRef.current) {
          gradientRef.current = null;
          renderNow();
          return;
        }
        if (selectRef.current) {
          selectRef.current = null;
          bumpOverlay();
          return;
        }
        if (lassoFillRef.current) {
          lassoFillRef.current = null;
          bumpOverlay();
          return;
        }
        if (polylineRef.current) {
          polylineRef.current = null;
          bumpOverlay();
          return;
        }
        if (state.editingMaskId) {
          state.setEditingMaskId(null);
          renderNow();
          return;
        }
        if (textSessionRef.current) {
          cancelText();
          return;
        }
        return;
      }
      if (withModifier && key === 'z') {
        event.preventDefault();
        if (transformRef.current) {
          return;
        }
        if (event.shiftKey) {
          history.redo();
        } else {
          history.undo();
        }
        return;
      }
      if (withModifier && key === 'y') {
        event.preventDefault();
        if (!transformRef.current) {
          history.redo();
        }
        return;
      }
      if (withModifier && key === 't') {
        event.preventDefault();
        startTransform();
        return;
      }
      if (withModifier && key === 'a') {
        event.preventDefault();
        state.setSelection(fullSelection(state.docWidth, state.docHeight));
        return;
      }
      if (withModifier && key === 'd') {
        event.preventDefault();
        state.setSelection(null);
        return;
      }
      if (withModifier && event.shiftKey && key === 'i') {
        event.preventDefault();
        if (state.selection) {
          state.setSelection(invertSelection(state.selection, state.docWidth, state.docHeight));
        }
        return;
      }
      if (withModifier || event.altKey) {
        return;
      }
      const toolBindings: Array<[KeyAction, ToolId]> = [
        ['brush', 'brush'],
        ['eraser', 'eraser'],
        ['fill', 'fill'],
        ['shape', 'shape'],
        ['select', 'select'],
        ['eyedropper', 'eyedropper'],
        ['hand', 'hand'],
      ];
      for (const [action, toolId] of toolBindings) {
        if (state.keymap[action] === key) {
          state.setTool(toolId);
          return;
        }
      }
      const sizeStep = Math.max(1, Math.round(state.brushSize * 0.1));
      if (state.keymap.sizeDown === key) {
        state.setBrushSize(state.brushSize - sizeStep);
        return;
      }
      if (state.keymap.sizeUp === key) {
        state.setBrushSize(state.brushSize + sizeStep);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setSpaceHeld(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginTransformDrag = (
    event: React.PointerEvent,
    type: TransformDrag['type'],
    corner?: CornerKey,
    meshIndex?: number,
  ) => {
    const session = transformRef.current;
    if (!session) {
      return;
    }
    event.stopPropagation();
    const point = toDocPoint(event.clientX, event.clientY);
    const center = quadCenter(session.quad);
    transformDragRef.current = {
      pointerId: event.pointerId,
      type,
      corner,
      meshIndex,
      startQuad: session.quad,
      startMesh: session.mesh ?? undefined,
      startDoc: point,
      startAngle: Math.atan2(point.y - center.y, point.x - center.x),
    };
    areaRef.current?.setPointerCapture(event.pointerId);
  };

  // 実機では、手のひらなどが触れたときの「離した」通知が届かないことがある。
  // 離れていない扱いの指が 2 本たまると、以降に触れた指が 3 本目とみなされて
  // まったく描けなくなる。しばらく動きのない指は離れたものとして忘れる
  const pruneStaleTouchPoints = () => {
    const now = performance.now();
    for (const [id, point] of touchPointsRef.current) {
      if (now - point.t > STALE_TOUCH_MS) {
        touchPointsRef.current.delete(id);
        inputLog.log('touch-forgotten', { id, idleMs: round1(now - point.t) });
      }
    }
  };


  // クリップボードのやり取り。文字を打っている最中は、ブラウザに任せて
  // 何もしない。入力欄への貼り付けまで絵に取り込んでしまわないため
  useEffect(() => {
    const inTextField = () => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) {
        return false;
      }
      return (
        active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable
      );
    };
    const onPaste = (event: ClipboardEvent) => {
      if (inTextField()) {
        return;
      }
      if (pasteFromData(event.clipboardData, showNotice)) {
        event.preventDefault();
      }
    };
    const onCopy = (event: ClipboardEvent) => {
      if (inTextField()) {
        return;
      }
      event.preventDefault();
      copySelection(showNotice);
    };
    const onCut = (event: ClipboardEvent) => {
      if (inTextField()) {
        return;
      }
      event.preventDefault();
      cutSelection(showNotice);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const downStartedAt = performance.now();
    inputLog.noteClock(event.nativeEvent.timeStamp, downStartedAt);
    inputLog.log('pointerdown', {
      ...describePointer(event),
      stroke: strokeSnapshot(strokeRef.current),
      touches: [...touchPointsRef.current.keys()],
      queue: inputQueueRef.current.length,
    });
    // ここから先の「戻る」には必ず理由を残す。ペンを置いても描き始まらないとき、
    // どの分かれ目で捨てられたのかが分からないと原因にたどり着けないため
    const ignore = (reason: string, extra?: Record<string, unknown>) => {
      inputLog.log('down-ignored', { reason, ms: round1(performance.now() - downStartedAt), ...extra });
    };
    updateCursorIndicator(event.clientX, event.clientY);
    pruneStaleTouchPoints();
    const state = usePaintStore.getState();
    if (event.pointerType === 'touch') {
      if (touchPointsRef.current.size >= 2) {
        // 3本目からの指はジェスチャに加えない
        ignore('3本目以降の指', { touches: touchPointsRef.current.size });
        return;
      }
      touchPointsRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        t: performance.now(),
      });
      if (touchPointsRef.current.size === 2) {
        // 2 本目の指が触れたら、拡大・回転の操作に切り替える。指で描き始めた線や
        // 図形はまだレイヤーに反映していないので、ここで捨てる。
        //
        // ただしペンで描いている最中は捨てない。iOS は指とペンで ID を使い回す
        // ことがあり、手のひらや指の ID がペンのものと一致すると、描いている
        // 途中のペンの線まで一緒に消えてしまう（ペンのときだけ、ときどき
        // 反応しなくなる原因になる）。ペンの入力は指より優先する
        if (
          strokeRef.current &&
          !strokeRef.current.isPen &&
          touchPointsRef.current.has(strokeRef.current.pointerId)
        ) {
          inputLog.log('stroke-discard', {
            reason: '2本目の指でジェスチャに切り替え',
            ...strokeSnapshot(strokeRef.current),
          });
          strokeRef.current = null;
          inputQueueRef.current = [];
          renderNow();
        } else if (strokeRef.current) {
          inputLog.log('stroke-kept', {
            reason: 'ペンの線は指のジェスチャで捨てない',
            ...strokeSnapshot(strokeRef.current),
          });
        }
        if (
          shapeRef.current?.phase === 'drag' &&
          touchPointsRef.current.has(shapeRef.current.pointerId)
        ) {
          shapeRef.current = null;
          renderNow();
        }
        if (gradientRef.current && touchPointsRef.current.has(gradientRef.current.pointerId)) {
          gradientRef.current = null;
          renderNow();
        }
        panRef.current = null;
        event.currentTarget.setPointerCapture(event.pointerId);
        ignore('2本指のジェスチャ開始');
        return;
      }
    }
    const panRequested =
      event.button === 1 || state.tool === 'hand' || spaceHeld;
    if (panRequested) {
      panRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startViewX: state.view.x,
        startViewY: state.view.y,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      ignore('画面の移動（手のひら）');
      return;
    }
    // ペンを消しゴム側で画面に付けると、ボタン番号が 0 ではなく 5 になる。
    // 0 以外をすべて無視すると、その接触がまるごと捨てられて「ペンのときだけ
    // 反応しない」状態になる。ペンなら消しゴム側の接触も受け付ける
    const isPenContact = event.pointerType === 'pen' && (event.button === 0 || event.button === 5);
    if (event.button !== 0 && !isPenContact) {
      ignore('受け付けないボタン番号', { button: event.button, type: event.pointerType });
      return;
    }
    // 実機では直前の入力の pointerup/pointercancel が失われたり、次の
    // pointerdown より後に処理されることがある。さらに Apple Pencil は
    // 接触のたびに同じ pointerId を使い回すため、ID の一致では取り残しを
    // 判別できない。未確定セッションが残っていれば無条件で確定してから続行する。
    // ここで例外が出ても新しいストロークの開始は必ず続行する（前の後始末の
    // 失敗が次の接地を巻き添えにしないようにする）
    try {
      if (strokeRef.current) {
        inputLog.log('cleanup-previous', strokeSnapshot(strokeRef.current));
        finishStroke('前の線の取り残し');
      }
      if (shapeRef.current && shapeRef.current.phase === 'drag') {
        commitShape();
      }
      if (gradientRef.current) {
        commitGradient();
      }
      if (blurRef.current) {
        finishBlur();
      }
      if (textSessionRef.current && state.tool !== 'text') {
        confirmText();
      }
    } catch (error) {
      // 後始末に失敗しても、以降の新規ストローク開始は妨げない
      inputLog.log('cleanup-error', {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
    }
    if (transformRef.current) {
      beginTransformDrag(event, 'move');
      return;
    }
    const wantsPick =
      state.tool === 'eyedropper' ||
      (event.altKey && (state.tool === 'brush' || state.tool === 'eraser'));
    if (wantsPick) {
      const composite = document.createElement('canvas');
      composite.width = state.docWidth;
      composite.height = state.docHeight;
      const compositeCtx = composite.getContext('2d', { willReadFrequently: true })!;
      compositeLayers(compositeCtx, state.layers, state.docWidth, state.docHeight);
      pickRef.current = {
        pointerId: event.pointerId,
        composite: compositeCtx.getImageData(0, 0, state.docWidth, state.docHeight).data,
        width: state.docWidth,
        height: state.docHeight,
        hex: null,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      samplePickColor(event.clientX, event.clientY);
      return;
    }
    if (
      state.editingMaskId &&
      (state.tool === 'fill' ||
        state.tool === 'blur' ||
        state.tool === 'clone' ||
        state.tool === 'liquify' ||
        state.tool === 'shape' ||
        state.tool === 'gradient')
    ) {
      showNotice('マスク編集中はブラシ・消しゴムのみ使用できます');
      return;
    }
    if (
      state.quickMask &&
      (state.tool === 'fill' ||
        state.tool === 'blur' ||
        state.tool === 'clone' ||
        state.tool === 'liquify' ||
        state.tool === 'shape' ||
        state.tool === 'gradient')
    ) {
      showNotice(QUICK_MASK_NOTICE);
      return;
    }
    if (state.tool === 'fill' && state.fillKind !== 'bucket') {
      const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
      if (!layer || transformRef.current) {
        return;
      }
      if (isTextLayer(layer)) {
        showNotice(TEXT_LAYER_NOTICE);
        return;
      }
      if (isVectorLayer(layer)) {
        showNotice(VECTOR_LAYER_NOTICE);
        return;
      }
      if (isSourceLayer(layer)) {
        showNotice(SOURCE_LAYER_NOTICE);
        return;
      }
      if (
        layer.id === findPaperLayerId(state.layers) ||
        layer.kind === 'folder' ||
        layer.kind === 'adjustment'
      ) {
        showNotice(PAPER_NOTICE);
        return;
      }
      lassoFillRef.current = {
        pointerId: event.pointerId,
        kind: state.fillKind,
        points: [toDocPoint(event.clientX, event.clientY)],
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      bumpOverlay();
      return;
    }
    if (state.tool === 'fill') {
      const point = toDocPoint(event.clientX, event.clientY);
      executeFill(point.x, point.y);
      return;
    }
    if (state.tool === 'clone' && (event.altKey || state.clonePickingSource)) {
      // Alt を押しながら、または「コピー元を指定」を押したあとに触れた場所をコピー元にする
      const point = toDocPoint(event.clientX, event.clientY);
      state.setCloneSource({ x: Math.round(point.x), y: Math.round(point.y) });
      showNotice('コピー元を指定しました');
      return;
    }
    if (state.tool === 'clone' && !state.cloneSource) {
      showNotice('Alt+クリックでコピー元を指定してください');
      return;
    }
    if (state.tool === 'blur' || state.tool === 'clone' || state.tool === 'liquify') {
      const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
      if (!layer || blurRef.current) {
        return;
      }
      if (isTextLayer(layer)) {
        showNotice(TEXT_LAYER_NOTICE);
        return;
      }
      if (isVectorLayer(layer)) {
        showNotice(VECTOR_LAYER_NOTICE);
        return;
      }
      if (isSourceLayer(layer)) {
        showNotice(SOURCE_LAYER_NOTICE);
        return;
      }
      if (
        layer.id === findPaperLayerId(state.layers) ||
        layer.kind === 'folder' ||
        layer.kind === 'adjustment'
      ) {
        showNotice(PAPER_NOTICE);
        return;
      }
      const layerCtx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
      const before = layerCtx.getImageData(0, 0, state.docWidth, state.docHeight);
      const isLiquify = state.tool === 'liquify';
      // 液状化は色混ぜの処理を通らないので、種類はぼかしのまま持つ
      const kind: MixKind | 'clone' =
        state.tool === 'clone' ? 'clone' : isLiquify ? 'blur' : state.mixKind;
      const startPoint = toDocPoint(event.clientX, event.clientY);
      let cloneSourceData: Uint8ClampedArray | null = null;
      let offset: { x: number; y: number } | null = null;
      if (kind === 'clone' && state.cloneSource) {
        offset = state.cloneOffset ?? cloneOffset(state.cloneSource, startPoint);
        state.setCloneOffset(offset);
        if (state.cloneAllLayers) {
          const composite = document.createElement('canvas');
          composite.width = state.docWidth;
          composite.height = state.docHeight;
          const compositeCtx = composite.getContext('2d', { willReadFrequently: true })!;
          compositeLayers(compositeCtx, state.layers, state.docWidth, state.docHeight);
          cloneSourceData = compositeCtx.getImageData(0, 0, state.docWidth, state.docHeight).data;
        } else {
          cloneSourceData = before.data;
        }
      }
      // 指先は細かく置かないと、引きずった色が点々と途切れる
      const spacingRatio = kind === 'smudge' || kind === 'clone' || isLiquify ? 0.1 : 0.2;
      const session: BlurSession = {
        pointerId: event.pointerId,
        layer,
        kind,
        spacer: new StrokeSpacer(Math.max(1, state.brushSize * spacingRatio)),
        size: state.brushSize,
        strength:
          kind === 'clone' || isLiquify ? state.brushOpacity : Math.min(0.85, state.brushOpacity),
        carry: kind === 'smudge' ? createSmudgeCarry(state.brushSize) : null,
        cloneSource: cloneSourceData,
        cloneOffset: offset,
        before,
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
        liquify: isLiquify ? { mode: state.liquifyMode, lastX: null, lastY: null } : undefined,
      };
      blurRef.current = session;
      event.currentTarget.setPointerCapture(event.pointerId);
      const point = toDocPoint(event.clientX, event.clientY);
      for (const stamp of session.spacer.addPoint({ ...point, pressure: 1 })) {
        applyBlurStamp(session, stamp.x, stamp.y);
      }
      scheduleRender();
      return;
    }
    if (state.tool === 'select') {
      const point = toDocPoint(event.clientX, event.clientY);
      if (state.selectKind === 'auto') {
        executeAutoSelect(point.x, point.y, event.shiftKey, event.altKey);
        return;
      }
      if (state.selectKind === 'polyline') {
        addPolylinePoint(point);
        return;
      }
      selectRef.current = {
        pointerId: event.pointerId,
        kind: state.selectKind,
        start: point,
        end: point,
        points: [point],
        size: state.brushSize,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      bumpOverlay();
      return;
    }
    if (shapeRef.current?.phase === 'bend') {
      commitShape();
      return;
    }
    if (state.tool === 'shape') {
      const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
      const brush = state.brushes.find((entry) => entry.id === state.activeBrushId);
      if (!layer || !brush || shapeRef.current) {
        return;
      }
      if (isTextLayer(layer)) {
        showNotice(TEXT_LAYER_NOTICE);
        return;
      }
      if (isVectorLayer(layer)) {
        showNotice(VECTOR_LAYER_NOTICE);
        return;
      }
      if (isSourceLayer(layer)) {
        showNotice(SOURCE_LAYER_NOTICE);
        return;
      }
      if (
        layer.id === findPaperLayerId(state.layers) ||
        layer.kind === 'folder' ||
        layer.kind === 'adjustment'
      ) {
        showNotice(PAPER_NOTICE);
        return;
      }
      const buffer = document.createElement('canvas');
      buffer.width = state.docWidth;
      buffer.height = state.docHeight;
      const point = toDocPoint(event.clientX, event.clientY);
      const session: ShapeSession = {
        pointerId: event.pointerId,
        layer,
        buffer,
        bufferCtx: buffer.getContext('2d')!,
        stamper: new BrushStamper(brush.tip, hsvToHex(state.color), state.settings.antialias),
        feel: resolveFeel(brush.feel),
        kind: state.shapeKind,
        start: point,
        end: point,
        control: null,
        phase: 'drag',
        constrain: event.shiftKey,
        opacity: state.brushOpacity,
        baseSize: state.brushSize,
        spacingPx: Math.max(1, state.spacingRatio * state.brushSize),
        pressureSize: false,
        pressureOpacity: false,
        minX: Number.POSITIVE_INFINITY,
        minY: Number.POSITIVE_INFINITY,
        maxX: Number.NEGATIVE_INFINITY,
        maxY: Number.NEGATIVE_INFINITY,
      };
      shapeRef.current = session;
      event.currentTarget.setPointerCapture(event.pointerId);
      recordColorUse();
      rebuildShapePreview(session);
      renderNow();
      return;
    }
    if (state.tool === 'gradient') {
      const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
      if (!layer || gradientRef.current) {
        return;
      }
      if (isTextLayer(layer)) {
        showNotice(TEXT_LAYER_NOTICE);
        return;
      }
      if (isVectorLayer(layer)) {
        showNotice(VECTOR_LAYER_NOTICE);
        return;
      }
      if (isSourceLayer(layer)) {
        showNotice(SOURCE_LAYER_NOTICE);
        return;
      }
      if (
        layer.id === findPaperLayerId(state.layers) ||
        layer.kind === 'folder' ||
        layer.kind === 'adjustment'
      ) {
        showNotice(PAPER_NOTICE);
        return;
      }
      const buffer = document.createElement('canvas');
      buffer.width = state.docWidth;
      buffer.height = state.docHeight;
      const point = toDocPoint(event.clientX, event.clientY);
      const session: GradientSession = {
        pointerId: event.pointerId,
        layer,
        buffer,
        bufferCtx: buffer.getContext('2d')!,
        kind: state.gradientKind,
        style: state.gradientStyle,
        bgColor: state.bgColor,
        start: point,
        end: point,
        opacity: state.brushOpacity,
        minX: 0,
        minY: 0,
        maxX: state.docWidth,
        maxY: state.docHeight,
      };
      gradientRef.current = session;
      event.currentTarget.setPointerCapture(event.pointerId);
      recordColorUse();
      rebuildGradientPreview(session);
      renderNow();
      return;
    }
    if (state.tool === 'text') {
      if (state.docWidth === 0) {
        return;
      }
      const point = toDocPoint(event.clientX, event.clientY);
      // すでに文字のあるところを押したら、新しく書くのではなく書き直しにする
      const existing = findTextLayerAt(state.layers, point.x, point.y);
      if (existing) {
        startTextEdit(existing);
        return;
      }
      startTextSession(point.x, point.y);
      return;
    }
    if (state.tool === 'vector') {
      const active = state.layers.find((entry) => entry.id === state.activeLayerId);
      if (!active || !isVectorLayer(active)) {
        showNotice('線修正ツールはベクターレイヤーで使えます。レイヤー一覧でベクターレイヤーを選んでください');
      }
      ignore('線修正ツールは別の層で扱う');
      return;
    }
    if (state.tool !== 'brush' && state.tool !== 'eraser') {
      ignore('ブラシ・消しゴム以外のツール', { tool: state.tool });
      return;
    }
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer) {
      ignore('選択中のレイヤーが無い', { activeLayerId: state.activeLayerId });
      return;
    }
    // ここまで来てまだ前の線が残っているのは、上の後片付けが何らかの理由で
    // 終わらなかったときだけ。以前はこの場合に何もせず戻っていたため、
    // 一度この状態になると次に画面へ触れても反応しなくなっていた。
    // 残っているものは捨てて、必ず新しい線を描き始める
    if (strokeRef.current) {
      inputLog.log('stroke-discard', {
        reason: '後始末で消えなかった線を捨てて続行',
        ...strokeSnapshot(strokeRef.current),
      });
      strokeRef.current = null;
      inputQueueRef.current = [];
    }
    const quickMask = state.quickMask;
    if (!quickMask && isTextLayer(layer)) {
      // 文字を残したまま上から描くと、書き直したときに消えてしまう。
      // 直接描きたい場合はレイヤー一覧からラスタライズしてもらう
      showNotice(TEXT_LAYER_NOTICE);
      ignore('テキストレイヤーには直接描けない', { layerId: layer.id });
      return;
    }
    if (!quickMask && isVectorLayer(layer)) {
      // ベクターレイヤーの線は、キャンバスに重ねた層（VectorOverlay）が受け取る。
      // クイックマスクで塗るのはマスクなので、ふだんどおりこちらで描く
      ignore('ベクターレイヤーの線は別の層で描く', { layerId: layer.id });
      return;
    }
    if (!quickMask && isSourceLayer(layer)) {
      showNotice(SOURCE_LAYER_NOTICE);
      ignore('べた塗り・画像素材レイヤーには直接描けない', { layerId: layer.id });
      return;
    }
    if (
      !quickMask &&
      (layer.id === findPaperLayerId(state.layers) ||
        layer.kind === 'folder' ||
        layer.kind === 'adjustment')
    ) {
      showNotice(PAPER_NOTICE);
      ignore('描けないレイヤー', { kind: layer.kind });
      return;
    }
    const brush = state.brushes.find((entry) => entry.id === state.activeBrushId);
    if (!brush) {
      ignore('ブラシが見つからない', { activeBrushId: state.activeBrushId });
      return;
    }
    if (brush.textured && !paperGrainRef.current) {
      paperGrainRef.current = createPaperGrain();
    }
    // 紙質を選んでいれば、ブラシの設定に代えてその模様を乗せる
    const paperTextureTile = paperTextureTileFor(state.paperTexture, state.paperTextureStrength);
    // デュアルブラシ。2 種類目に同じブラシを選んだときも、そのまま使う
    const dualBrush = state.dualBrushId
      ? state.brushes.find((entry) => entry.id === state.dualBrushId)
      : undefined;
    // ストロークのたびにドキュメント大のキャンバスを作り直すと、pointerdown の
    // 処理時間が伸びて次の接触の取りこぼしにつながる。1 枚を使い回す
    // （確定後のバッファは誰も参照しないため安全）
    let buffer = strokeBufferRef.current;
    if (!buffer) {
      buffer = document.createElement('canvas');
      strokeBufferRef.current = buffer;
    }
    if (buffer.width !== state.docWidth || buffer.height !== state.docHeight) {
      buffer.width = state.docWidth;
      buffer.height = state.docHeight;
    } else {
      buffer.getContext('2d')!.clearRect(0, 0, state.docWidth, state.docHeight);
    }
    const spacingPx = Math.max(1, state.spacingRatio * state.brushSize);
    const erasingByPenButton =
      event.pointerType === 'pen' && (event.buttons & 32) !== 0;
    const editingMask = !quickMask && state.editingMaskId === layer.id && layer.mask;
    // マスクは「濃さ」がそのまま隠す強さになる。ブラシで描くと濃さを削って隠し、
    // 消しゴムで描くと真っ白を置いて隠れていた部分を戻す
    // （選んでいる色に関係なく、マスクの編集では必ず白で描く）
    const session: StrokeSession = {
      pointerId: event.pointerId,
      layer,
      buffer,
      bufferCtx: buffer.getContext('2d')!,
      stamper: new BrushStamper(
        brush.tip,
        editingMask || quickMask ? '#ffffff' : hsvToHex(state.color),
        state.settings.antialias,
        dualBrush
          ? {
              tip: dualBrush.tip,
              scale: state.dualBrushScale,
              scatter: state.dualBrushScatter,
              count: 3,
            }
          : null,
      ),
      feel: resolveFeel(brush.feel),
      dynamics: hasDynamics(state.dynamics) ? state.dynamics : undefined,
      spacer: new StrokeSpacer(spacingPx),
      stabilizer: new StrokeStabilizer(state.stabilizerStrength),
      curve: new StrokeCurve(),
      erasing: editingMask ? state.tool !== 'eraser' : state.tool === 'eraser' || erasingByPenButton,
      opacity: state.brushOpacity,
      baseSize: state.brushSize,
      pressureSize: state.pressureSize,
      pressureOpacity: state.pressureOpacity,
      isPen: event.pointerType === 'pen',
      stampCount: 0,
      firstX: 0,
      firstY: 0,
      maxRawPressure: event.pressure,
      pressureSum: event.pressure > PRESSURE_SENSED_MIN ? event.pressure : 0,
      pressureSamples: event.pressure > PRESSURE_SENSED_MIN ? 1 : 0,
      lastSensedPressure: event.pressure > PRESSURE_SENSED_MIN ? event.pressure : 0,
      startTime: performance.now(),
      downTimeStamp: event.nativeEvent.timeStamp,
      pathLength: 0,
      lastX: 0,
      lastY: 0,
      recordedPoints: [],
      pendingStamps: event.pointerType === 'pen' ? [] : null,
      grainTile:
        paperTextureTile !== undefined
          ? paperTextureTile
          : brush.textured
            ? grainTileFor(resolveFeel(brush.feel).grainStrength)
            : null,
      rotateJitter: brush.rotateJitter === true,
      inputSamples: 1,
      taperIn: state.taperIn,
      taperOut: state.taperOut,
      strokeDistance: 0,
      lastStampX: null,
      lastStampY: null,
      minX: Number.POSITIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    };
    const point = toDocPoint(event.clientX, event.clientY);
    if (state.referenceLayerId && !editingMask && !quickMask) {
      const referenceLayer = state.layers.find((entry) => entry.id === state.referenceLayerId);
      if (referenceLayer) {
        const referenceData = referenceLayer.canvas
          .getContext('2d', { willReadFrequently: true })!
          .getImageData(0, 0, state.docWidth, state.docHeight).data;
        const fillResult = computeFillMask(
          referenceData,
          state.docWidth,
          state.docHeight,
          Math.round(point.x),
          Math.round(point.y),
          state.fillTolerance,
          state.fillGapClose,
          false,
        );
        session.referenceMask = fillResult
          ? buildReferenceMaskCanvas(state.docWidth, state.docHeight, fillResult)
          : null;
      }
    }
    // 直線・曲線定規は、描き始めが定規の近くのときだけ沿わせる
    const lineSnap = state.lineRuler
      ? lineRulerSnap(
          state.lineRuler.kind,
          state.lineRuler.points,
          point,
          LINE_RULER_SNAP_SCREEN_PX / state.view.scale,
        )
      : null;
    if (lineSnap) {
      session.snapTo = lineSnap;
    } else if (state.radialGuide) {
      const center = state.radialGuide.center;
      const angleRad = angleFromCenter(center, point.x, point.y);
      session.snapTo = (x, y) => projectOntoRay(center, angleRad, x, y);
    } else if (state.perspective && state.perspective.points.length > 0) {
      // 開始点に最も近い消失点への直線へスナップする
      let nearest = state.perspective.points[0];
      let nearestDist = Infinity;
      for (const vp of state.perspective.points) {
        const dist = Math.hypot(vp.x - point.x, vp.y - point.y);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = vp;
        }
      }
      const angleRad = angleFromCenter(nearest, point.x, point.y);
      session.snapTo = (x, y) => projectOntoRay(nearest, angleRad, x, y);
    } else if (state.parallelGuide) {
      session.snapTo = parallelRulerSnap(state.parallelGuide.angle, point);
    }
    // 前のストロークの取り残しが新しいセッションへ流れ込まないようにする
    inputQueueRef.current = [];
    strokeRef.current = session;
    inputLog.log('stroke-begin', {
      id: session.pointerId,
      type: event.pointerType,
      pen: session.isPen,
      erasing: session.erasing,
      downTs: round1(session.downTimeStamp),
      sinceDownMs: round1(downStartedAt - event.nativeEvent.timeStamp),
      pressure: session.maxRawPressure,
      size: session.baseSize,
      opacity: session.opacity,
      // 筆圧を太さ・濃さに反映する設定。弱い筆圧のときに線が見えなくなる
      // ことがあるので、そのときの設定を必ず残す
      pSize: session.pressureSize,
      pOpacity: session.pressureOpacity,
      spacingPx: round1(spacingPx),
      stabilizer: state.stabilizerStrength,
      taper: `${state.taperIn}/${state.taperOut}`,
      warmup: session.pendingStamps !== null,
      textured: session.grainTile !== null,
      mask: Boolean(editingMask),
      snap: session.snapTo !== undefined,
      layer: layer.id,
      cursor: cursorVisible(),
    });
    if (!session.erasing && !editingMask && !quickMask) {
      recordColorUse();
    }
    session.firstX = point.x;
    session.firstY = point.y;
    session.lastX = point.x;
    session.lastY = point.y;
    const stabilized = session.stabilizer.addPoint({
      ...point,
      pressure: pressureOf(event, session),
      ...dynamicsOfInput(session, point.x, point.y, event.tiltX, event.tiltY, event.nativeEvent.timeStamp),
    });
    const stamps = session.curve.addPoint(stabilized).flatMap((p) => session.spacer.addPoint(p));
    annotateStrokeStamps(session, stamps);
    session.stampCount += stamps.length;
    session.recordedPoints.push(...stamps.map((s) => ({ ...s })));
    if (session.pendingStamps) {
      session.pendingStamps.push(...stamps);
    } else {
      drawStamps(session, stamps);
    }
    // 素早く弾くように描くと、触れた通知を処理する時点で既にペンが離れていて、
    // 以降の入力を受け取る設定に失敗しエラーになることがある。これが線の準備より
    // 前で起きると処理が中断し、最初のスタンプが記録されないまま線だけが残って、
    // その線が丸ごと描かれずに消えてしまう。
    // そのため準備を終えてから設定し、失敗しても無視して先へ進む
    capturePointerSafely(event.currentTarget, event.pointerId);
    // 全レイヤーの重ね合わせ直しは、この処理を抜けてから行う。描き始めの 1 点が
    // 画面 1 回ぶん遅れて出るだけで、触れたときの処理時間を大きく減らせる
    scheduleRender();
    // 触れたときの処理が長いと、次に触れた通知の受け取りが遅れて取りこぼしになる。
    // どこで時間を使っているかを追えるよう、かかった時間を必ず残す
    inputLog.log('down-end', {
      ms: round1(performance.now() - downStartedAt),
      stamps: session.stampCount,
    });
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    updateCursorIndicator(event.clientX, event.clientY);
    const touchPoints = touchPointsRef.current;
    if (event.pointerType === 'touch' && touchPoints.has(event.pointerId)) {
      if (touchPoints.size === 2) {
        const ids = [...touchPoints.keys()];
        const before = ids.map((id) => touchPoints.get(id)!);
        touchPoints.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
          t: performance.now(),
        });
        const after = ids.map((id) => touchPoints.get(id)!);
        applyPinchGesture(before, after);
        return;
      }
      touchPoints.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        t: performance.now(),
      });
    }
    const pan = panRef.current;
    if (pan && pan.pointerId === event.pointerId) {
      const state = usePaintStore.getState();
      state.setView({
        scale: state.view.scale,
        x: pan.startViewX + event.clientX - pan.startClientX,
        y: pan.startViewY + event.clientY - pan.startClientY,
        rotation: state.view.rotation,
      });
      return;
    }
    if (pickRef.current?.pointerId === event.pointerId) {
      samplePickColor(event.clientX, event.clientY);
      return;
    }
    const transformDrag = transformDragRef.current;
    const transform = transformRef.current;
    if (transformDrag && transform && transformDrag.pointerId === event.pointerId) {
      const point = toDocPoint(event.clientX, event.clientY);
      if (transformDrag.type === 'move') {
        if (transform.mode === 'mesh' && transformDrag.startMesh) {
          transform.mesh = translateMesh(
            transformDrag.startMesh,
            point.x - transformDrag.startDoc.x,
            point.y - transformDrag.startDoc.y,
          );
        } else {
          transform.quad = translateQuad(
            transformDrag.startQuad,
            point.x - transformDrag.startDoc.x,
            point.y - transformDrag.startDoc.y,
          );
        }
      } else if (transformDrag.type === 'corner' && transformDrag.corner) {
        // ツールバーで選んだ動き方を使う。Shift を押している間だけもう一方に切り替わる
        const scaling = (transform.cornerAction === 'scale') !== event.shiftKey;
        if (scaling) {
          const origin = transformDrag.startQuad[OPPOSITE_CORNER[transformDrag.corner]];
          const startCorner = transformDrag.startQuad[transformDrag.corner];
          const startDistance = Math.hypot(startCorner.x - origin.x, startCorner.y - origin.y) || 1;
          const factor = Math.hypot(point.x - origin.x, point.y - origin.y) / startDistance;
          transform.quad = scaleQuadFrom(transformDrag.startQuad, origin, factor);
        } else {
          transform.quad = { ...transformDrag.startQuad, [transformDrag.corner]: point };
        }
      } else if (transformDrag.type === 'rotate') {
        const center = quadCenter(transformDrag.startQuad);
        const angle =
          Math.atan2(point.y - center.y, point.x - center.x) - transformDrag.startAngle;
        transform.quad = rotateQuad(transformDrag.startQuad, center, angle);
      } else if (
        transformDrag.type === 'mesh-point' &&
        transformDrag.meshIndex !== undefined &&
        transformDrag.startMesh
      ) {
        transform.mesh = {
          ...transformDrag.startMesh,
          points: transformDrag.startMesh.points.map((p, index) =>
            index === transformDrag.meshIndex ? point : p,
          ),
        };
      }
      bumpOverlay();
      scheduleRender();
      return;
    }
    const blurSession = blurRef.current;
    if (blurSession && blurSession.pointerId === event.pointerId) {
      const point = toDocPoint(event.clientX, event.clientY);
      for (const stamp of blurSession.spacer.addPoint({ ...point, pressure: 1 })) {
        applyBlurStamp(blurSession, stamp.x, stamp.y);
      }
      scheduleRender();
      return;
    }
    const lassoFill = lassoFillRef.current;
    if (lassoFill && lassoFill.pointerId === event.pointerId) {
      lassoFill.points.push(toDocPoint(event.clientX, event.clientY));
      bumpOverlay();
      return;
    }
    const select = selectRef.current;
    if (select && select.pointerId === event.pointerId) {
      const point = toDocPoint(event.clientX, event.clientY);
      select.end = point;
      if (select.kind === 'lasso' || select.kind === 'pen' || select.kind === 'penErase') {
        select.points.push(point);
      }
      bumpOverlay();
      return;
    }
    const polyline = polylineRef.current;
    if (polyline && !strokeRef.current) {
      polyline.hover = toDocPoint(event.clientX, event.clientY);
      bumpOverlay();
      return;
    }
    const shape = shapeRef.current;
    if (shape) {
      if (shape.phase === 'drag' && shape.pointerId === event.pointerId) {
        shape.end = toDocPoint(event.clientX, event.clientY);
        shape.constrain = event.shiftKey;
        rebuildShapePreview(shape);
        scheduleRender();
      } else if (shape.phase === 'bend') {
        shape.control = toDocPoint(event.clientX, event.clientY);
        rebuildShapePreview(shape);
        scheduleRender();
      }
      return;
    }
    const gradient = gradientRef.current;
    if (gradient && gradient.pointerId === event.pointerId) {
      gradient.end = toDocPoint(event.clientX, event.clientY);
      rebuildGradientPreview(gradient);
      scheduleRender();
      return;
    }
    const session = strokeRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      // ペンが画面に触れたまま動いているのに受け取る線が無い状態は、
      // 「描いているのに何も出ない」ときの決定的な手がかりになる
      if (event.pointerType === 'pen' && event.buttons !== 0) {
        inputLog.log('move-nostroke', {
          id: event.pointerId,
          buttons: event.buttons,
          pressure: Math.round(event.pressure * 1000) / 1000,
          stroke: strokeSnapshot(strokeRef.current),
        });
      }
      return;
    }
    const events =
      typeof event.nativeEvent.getCoalescedEvents === 'function'
        ? event.nativeEvent.getCoalescedEvents()
        : [event.nativeEvent];
    // ここでは座標を取り出すだけにして、ブラシを置く処理は次の画面更新へ回す。
    // ただし細かい動きの記録と今の表示倍率はこの場でしか正しく読めないので、
    // 絵の中の位置へ変換して定規に沿わせるところまではその場で済ませる
    const now = performance.now();
    for (const coalesced of events.length > 0 ? events : [event.nativeEvent]) {
      let point = toDocPoint(coalesced.clientX, coalesced.clientY);
      if (session.snapTo) {
        point = session.snapTo(point.x, point.y);
      }
      inputQueueRef.current.push({
        x: point.x,
        y: point.y,
        raw: coalesced.pressure,
        pointerType: coalesced.pointerType,
        t: now,
        tiltX: coalesced.tiltX,
        tiltY: coalesced.tiltY,
        ts: coalesced.timeStamp,
      });
    }
    if (inputLog.enabled) {
      // 筆圧は、弱く出ているのか届いていないのかを見分ける必要があるので
      // まとめずに並べる（多すぎるときだけ頭を残す）
      const pressures = (events.length > 0 ? events : [event.nativeEvent])
        .slice(0, 12)
        .map((entry) => Math.round(entry.pressure * 1000) / 1000);
      inputLog.log('move', {
        id: event.pointerId,
        type: event.pointerType,
        buttons: event.buttons,
        coalesced: events.length,
        p: pressures,
        queue: inputQueueRef.current.length,
        ts: round1(event.nativeEvent.timeStamp),
        ms: round1(performance.now() - now),
      });
    }
    scheduleRender();
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    inputLog.log(event.nativeEvent.type === 'pointercancel' ? 'pointercancel' : 'pointerup', {
      ...describePointer(event),
      stroke: strokeSnapshot(strokeRef.current),
      touches: [...touchPointsRef.current.keys()],
      queue: inputQueueRef.current.length,
    });
    if (event.pointerType === 'touch') {
      touchPointsRef.current.delete(event.pointerId);
      // 指は画面から離すと位置が分からなくなるので、目印を消す
      hideCursorIndicator();
    }
    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null;
      return;
    }
    if (pickRef.current?.pointerId === event.pointerId) {
      finishPick();
      return;
    }
    if (blurRef.current?.pointerId === event.pointerId) {
      finishBlur();
      return;
    }
    if (transformDragRef.current?.pointerId === event.pointerId) {
      transformDragRef.current = null;
      return;
    }
    if (selectRef.current?.pointerId === event.pointerId) {
      finishSelect();
      return;
    }
    const lassoFillSession = lassoFillRef.current;
    if (lassoFillSession?.pointerId === event.pointerId) {
      lassoFillRef.current = null;
      executeLassoFill(lassoFillSession);
      bumpOverlay();
      return;
    }
    const shape = shapeRef.current;
    if (shape && shape.phase === 'drag' && shape.pointerId === event.pointerId) {
      const dragLength = Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y);
      if (dragLength < 2) {
        shapeRef.current = null;
        renderNow();
        return;
      }
      if (shape.kind === 'curve') {
        shape.phase = 'bend';
        return;
      }
      commitShape();
      return;
    }
    const gradient = gradientRef.current;
    if (gradient && gradient.pointerId === event.pointerId) {
      const dragLength = Math.hypot(gradient.end.x - gradient.start.x, gradient.end.y - gradient.start.y);
      if (dragLength < 2) {
        gradientRef.current = null;
        renderNow();
        return;
      }
      commitGradient();
      return;
    }
    const stroke = strokeRef.current;
    if (stroke && stroke.pointerId === event.pointerId) {
      const eventTs = event.nativeEvent.timeStamp;
      const stale = isStalePointerUp(eventTs, stroke.downTimeStamp);
      if (inputLog.enabled) {
        const now = performance.now();
        inputLog.log('up-stale-check', {
          eventTs: round1(eventTs),
          downTs: round1(stroke.downTimeStamp),
          now: round1(now),
          sameClock: eventTs > 0 && eventTs <= now + 1000 && stroke.downTimeStamp > 0,
          stale,
        });
      }
      if (stale) {
        // 前の接触の取り残しなので、今のストロークは続行させる
        return;
      }
      finishStroke(event.nativeEvent.type);
    } else if (strokeRef.current) {
      inputLog.log('up-unmatched', {
        upId: event.pointerId,
        strokeId: strokeRef.current.pointerId,
      });
    }
  };

  const cursor = tool === 'hand' || spaceHeld ? 'grab' : 'crosshair';
  const docTransform = `translate(${view.x}px, ${view.y}px) rotate(${view.rotation}rad) scale(${view.scale})`;
  const select = selectRef.current;
  const lassoFill = lassoFillRef.current;
  const polyline = polylineRef.current;
  const transform = transformRef.current;
  const hasSelection = usePaintStore((state) => state.selection !== null);
  const quickMask = usePaintStore((state) => state.quickMask);

  return (
    <div
      ref={areaRef}
      className="canvas-area"
      style={{ cursor, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={hideCursorIfIdle}
      onPointerEnter={(event) =>
        inputLog.log('pointerenter', { id: event.pointerId, type: event.pointerType })
      }
      onGotPointerCapture={(event) =>
        inputLog.log('got-capture', { id: event.pointerId, type: event.pointerType })
      }
      onLostPointerCapture={(event) =>
        inputLog.log('lost-capture', {
          id: event.pointerId,
          type: event.pointerType,
          stroke: strokeSnapshot(strokeRef.current),
        })
      }
    >
      <div ref={cursorRef} className="pointer-indicator">
        <span className="cross-v" />
        <span className="cross-h" />
        <span className="cursor-tool">{toolCursorIcon(tool)}</span>
      </div>
      <canvas
        ref={canvasRef}
        className="doc"
        width={docWidth}
        height={docHeight}
        style={{ transform: docTransform }}
      />
      <VectorOverlay
        docWidth={docWidth}
        docHeight={docHeight}
        docTransform={docTransform}
        scale={view.scale}
        disabled={spaceHeld || tool === 'hand' || transform !== null || quickMask}
        toDocPoint={toDocPoint}
      />
      {select && (
        <svg
          className="select-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          {select.kind === 'rect' && (
            <rect
              x={Math.min(select.start.x, select.end.x)}
              y={Math.min(select.start.y, select.end.y)}
              width={Math.abs(select.end.x - select.start.x)}
              height={Math.abs(select.end.y - select.start.y)}
            />
          )}
          {select.kind === 'ellipse' && (
            <ellipse
              cx={(select.start.x + select.end.x) / 2}
              cy={(select.start.y + select.end.y) / 2}
              rx={Math.abs(select.end.x - select.start.x) / 2}
              ry={Math.abs(select.end.y - select.start.y) / 2}
            />
          )}
          {select.kind === 'lasso' && (
            <polygon points={select.points.map((p) => `${p.x},${p.y}`).join(' ')} />
          )}
          {(select.kind === 'pen' || select.kind === 'penErase') && (
            <polyline
              className={select.kind === 'pen' ? 'select-pen' : 'select-pen erase'}
              strokeWidth={select.size}
              points={select.points.map((p) => `${p.x},${p.y}`).join(' ')}
            />
          )}
        </svg>
      )}
      {polyline && (
        <svg
          className="select-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          <polyline
            points={[...polyline.points, ...(polyline.hover ? [polyline.hover] : [])]
              .map((p) => `${p.x},${p.y}`)
              .join(' ')}
          />
          <circle
            className="polyline-start"
            cx={polyline.points[0].x}
            cy={polyline.points[0].y}
            r={POLYLINE_CLOSE_SCREEN_PX / 2 / view.scale}
          />
        </svg>
      )}
      {lassoFill && (
        <svg
          className="select-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          <polygon points={lassoFill.points.map((p) => `${p.x},${p.y}`).join(' ')} />
        </svg>
      )}
      {symmetry && symmetry.visible && (
        <svg
          className="symmetry-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          {symmetry.kind === 'mirror' ? (
            (() => {
              const rad = (symmetry.angle * Math.PI) / 180;
              const len = Math.max(docWidth, docHeight) * 1.5;
              const dx = Math.cos(rad) * len;
              const dy = Math.sin(rad) * len;
              return (
                <line
                  x1={symmetry.center.x - dx}
                  y1={symmetry.center.y - dy}
                  x2={symmetry.center.x + dx}
                  y2={symmetry.center.y + dy}
                />
              );
            })()
          ) : (
            <>
              {Array.from({ length: symmetry.count }, (_, i) => {
                const theta = (2 * Math.PI * i) / symmetry.count;
                const len = Math.max(docWidth, docHeight);
                return (
                  <line
                    key={i}
                    x1={symmetry.center.x}
                    y1={symmetry.center.y}
                    x2={symmetry.center.x + Math.cos(theta) * len}
                    y2={symmetry.center.y + Math.sin(theta) * len}
                  />
                );
              })}
            </>
          )}
          <circle
            className="symmetry-handle"
            cx={symmetry.center.x}
            cy={symmetry.center.y}
            r={9 / view.scale}
            onPointerDown={(event) => {
              event.stopPropagation();
              rulerDragRef.current = { pointerId: event.pointerId };
              (event.target as Element).setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (rulerDragRef.current?.pointerId !== event.pointerId) {
                return;
              }
              const point = toDocPoint(event.clientX, event.clientY);
              usePaintStore.getState().updateSymmetry({ center: point });
            }}
            onPointerUp={(event) => {
              if (rulerDragRef.current?.pointerId === event.pointerId) {
                rulerDragRef.current = null;
              }
            }}
          />
        </svg>
      )}
      {radialGuide && radialGuide.visible && (
        <svg
          className="symmetry-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          {Array.from({ length: 12 }, (_, i) => {
            const theta = (2 * Math.PI * i) / 12;
            const len = Math.max(docWidth, docHeight);
            return (
              <line
                key={i}
                x1={radialGuide.center.x}
                y1={radialGuide.center.y}
                x2={radialGuide.center.x + Math.cos(theta) * len}
                y2={radialGuide.center.y + Math.sin(theta) * len}
              />
            );
          })}
          <circle
            className="symmetry-handle"
            cx={radialGuide.center.x}
            cy={radialGuide.center.y}
            r={9 / view.scale}
            onPointerDown={(event) => {
              event.stopPropagation();
              radialRulerDragRef.current = { pointerId: event.pointerId };
              (event.target as Element).setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (radialRulerDragRef.current?.pointerId !== event.pointerId) {
                return;
              }
              const point = toDocPoint(event.clientX, event.clientY);
              usePaintStore.getState().updateRadialGuide({ center: point });
            }}
            onPointerUp={(event) => {
              if (radialRulerDragRef.current?.pointerId === event.pointerId) {
                radialRulerDragRef.current = null;
              }
            }}
          />
        </svg>
      )}
      {perspective && perspective.visible && (
        <svg
          className="symmetry-preview"
          width={docWidth}
          height={docHeight}
          style={{ transform: docTransform }}
        >
          {perspective.points.map((vp, vpIndex) => (
            <g key={vpIndex}>
              {Array.from({ length: 8 }, (_, i) => {
                const theta = (2 * Math.PI * i) / 8;
                const len = Math.max(docWidth, docHeight);
                return (
                  <line
                    key={i}
                    x1={vp.x}
                    y1={vp.y}
                    x2={vp.x + Math.cos(theta) * len}
                    y2={vp.y + Math.sin(theta) * len}
                  />
                );
              })}
              <circle
                className="symmetry-handle"
                cx={vp.x}
                cy={vp.y}
                r={9 / view.scale}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  perspectiveDragRef.current = { pointerId: event.pointerId, index: vpIndex };
                  (event.target as Element).setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (
                    perspectiveDragRef.current?.pointerId !== event.pointerId ||
                    perspectiveDragRef.current.index !== vpIndex
                  ) {
                    return;
                  }
                  const point = toDocPoint(event.clientX, event.clientY);
                  usePaintStore.getState().setPerspectivePoint(vpIndex, point);
                }}
                onPointerUp={(event) => {
                  if (perspectiveDragRef.current?.pointerId === event.pointerId) {
                    perspectiveDragRef.current = null;
                  }
                }}
              />
            </g>
          ))}
        </svg>
      )}
      <LineRulerOverlay
        docWidth={docWidth}
        docHeight={docHeight}
        docTransform={docTransform}
        scale={view.scale}
        toDocPoint={toDocPoint}
      />
      <ParallelGuideOverlay
        docWidth={docWidth}
        docHeight={docHeight}
        docTransform={docTransform}
        scale={view.scale}
        toDocPoint={toDocPoint}
      />
      {transform && (
        <TransformHandles
          quad={transform.quad}
          mesh={transform.mesh}
          mode={transform.mode}
          cornerAction={transform.cornerAction}
          origBounds={transform.origBounds}
          docToScreen={docToScreen}
          onBeginDrag={beginTransformDrag}
          onConfirm={applyTransform}
          onCancel={cancelTransform}
          onFlip={flipTransform}
          onToggleMesh={toggleMeshMode}
          onMeshDivisions={setMeshDivisions}
          onCornerAction={setCornerAction}
          onResize={setTransformSize}
        />
      )}
      {textSessionRef.current && (
        <div
          className="text-edit-layer"
          style={{ position: 'absolute', left: 0, top: 0, transform: docTransform, transformOrigin: '0 0' }}
        >
          <textarea
            key={textSessionRef.current.key}
            ref={textareaRef}
            className="text-edit-input"
            defaultValue={textSessionRef.current.initialText}
            style={{
              position: 'absolute',
              left: textSessionRef.current.x,
              top: textSessionRef.current.y,
              fontFamily: usePaintStore.getState().textFontFamily,
              fontSize: usePaintStore.getState().textFontSize,
              color: hsvToHex(usePaintStore.getState().color),
              writingMode: usePaintStore.getState().textVertical ? 'vertical-rl' : 'horizontal-tb',
            }}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onBlur={confirmText}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Escape') {
                event.preventDefault();
                cancelText();
              } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                confirmText();
              }
            }}
          />
        </div>
      )}
      {!transform && (tool === 'select' || hasSelection || quickMask) && <SelectToolbar />}
      {notice && <div className="canvas-notice">{notice}</div>}
      {pickPreview && (
        <div className="pick-preview" style={{ left: pickPreview.x + 18, top: pickPreview.y - 46 }}>
          <span className="pick-swatch" style={{ background: pickPreview.hex }} />
          <span className="pick-hex">{pickPreview.hex}</span>
        </div>
      )}
    </div>
  );
}

const SELECT_TOOLBAR_KINDS = [
  { kind: 'rect', label: '矩形' },
  { kind: 'ellipse', label: '楕円' },
  { kind: 'lasso', label: '投げ縄' },
  { kind: 'polyline', label: '折れ線' },
  { kind: 'pen', label: '選択ペン' },
  { kind: 'penErase', label: '選択消し' },
  { kind: 'auto', label: '自動' },
] as const;

function SelectToolbar() {
  const selectKind = usePaintStore((state) => state.selectKind);
  const selection = usePaintStore((state) => state.selection);
  const quickMask = usePaintStore((state) => state.quickMask);
  const store = usePaintStore.getState();

  return (
    <div className="select-toolbar" onPointerDown={(event) => event.stopPropagation()}>
      {SELECT_TOOLBAR_KINDS.map((entry) => (
        <button
          key={entry.kind}
          className={selectKind === entry.kind ? 'active' : ''}
          onClick={() => {
            store.setSelectKind(entry.kind);
            store.setTool('select');
          }}
        >
          {entry.label}
        </button>
      ))}
      <span className="separator" />
      <button
        onClick={() => {
          const state = usePaintStore.getState();
          state.setSelection(fullSelection(state.docWidth, state.docHeight));
        }}
      >
        全選択
      </button>
      <button
        disabled={!selection}
        onClick={() => {
          const state = usePaintStore.getState();
          if (state.selection) {
            state.setSelection(invertSelection(state.selection, state.docWidth, state.docHeight));
          }
        }}
      >
        反転
      </button>
      <button disabled={!selection} onClick={() => store.setSelection(null)}>
        解除
      </button>
      <span className="separator" />
      <button
        className={quickMask ? 'active' : ''}
        onClick={() => store.toggleQuickMask()}
        {...hint('ブラシで選択範囲を描き、消しゴムで削ります。赤い所が選ばれていない範囲です')}
      >
        クイックマスク
      </button>
    </div>
  );
}

// メッシュ変形で選べる格子の数（縦横それぞれのマスの数）
const MESH_DIVISIONS = [2, 3, 4] as const;

function TransformHandles({
  quad,
  mesh,
  mode,
  cornerAction,
  origBounds,
  docToScreen,
  onBeginDrag,
  onConfirm,
  onCancel,
  onFlip,
  onToggleMesh,
  onMeshDivisions,
  onCornerAction,
  onResize,
}: {
  quad: Quad;
  mesh: MeshGrid | null;
  mode: 'free' | 'mesh';
  cornerAction: CornerAction;
  origBounds: { x: number; y: number; width: number; height: number };
  docToScreen: (p: TransformPoint) => { x: number; y: number };
  onBeginDrag: (
    event: React.PointerEvent,
    type: TransformDrag['type'],
    corner?: CornerKey,
    meshIndex?: number,
  ) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onFlip: (axis: 'horizontal' | 'vertical') => void;
  onToggleMesh: () => void;
  onMeshDivisions: (cells: number) => void;
  onCornerAction: (action: CornerAction) => void;
  onResize: (width: number, height: number) => void;
}) {
  const corners: CornerKey[] = ['tl', 'tr', 'br', 'bl'];
  const screen = {
    tl: docToScreen(quad.tl),
    tr: docToScreen(quad.tr),
    br: docToScreen(quad.br),
    bl: docToScreen(quad.bl),
  };
  const topMid = { x: (screen.tl.x + screen.tr.x) / 2, y: (screen.tl.y + screen.tr.y) / 2 };
  const center = docToScreen(quadCenter(quad));
  const away = { x: topMid.x - center.x, y: topMid.y - center.y };
  const awayLength = Math.hypot(away.x, away.y) || 1;
  const rotateHandle = {
    x: topMid.x + (away.x / awayLength) * 28,
    y: topMid.y + (away.y / awayLength) * 28,
  };
  const widthPct = Math.round((quadWidth(quad) / origBounds.width) * 100) || 0;
  const heightPct = Math.round((quadHeight(quad) / origBounds.height) * 100) || 0;

  return (
    <>
      {mode === 'mesh' && mesh ? (
        <>
          <svg className="transform-frame">
            <polygon
              className="mesh-move-area"
              points={[
                mesh.points[0],
                mesh.points[mesh.cols - 1],
                mesh.points[mesh.points.length - 1],
                mesh.points[mesh.points.length - mesh.cols],
              ]
                .map((p) => {
                  const s = docToScreen(p);
                  return `${s.x},${s.y}`;
                })
                .join(' ')}
              onPointerDown={(event) => onBeginDrag(event, 'move')}
            />
            {Array.from({ length: mesh.rows }).map((_, row) => (
              <polyline
                key={`row-${row}`}
                className="mesh-line"
                points={Array.from({ length: mesh.cols })
                  .map((__, col) => {
                    const p = docToScreen(mesh.points[row * mesh.cols + col]);
                    return `${p.x},${p.y}`;
                  })
                  .join(' ')}
              />
            ))}
            {Array.from({ length: mesh.cols }).map((_, col) => (
              <polyline
                key={`col-${col}`}
                className="mesh-line"
                points={Array.from({ length: mesh.rows })
                  .map((__, row) => {
                    const p = docToScreen(mesh.points[row * mesh.cols + col]);
                    return `${p.x},${p.y}`;
                  })
                  .join(' ')}
              />
            ))}
          </svg>
          {mesh.points.map((point, index) => {
            const p = docToScreen(point);
            return (
              <div
                key={index}
                className="transform-handle mesh-point"
                style={{ left: p.x, top: p.y }}
                onPointerDown={(event) => onBeginDrag(event, 'mesh-point', undefined, index)}
              />
            );
          })}
        </>
      ) : (
        <>
          <svg className="transform-frame">
            <polygon
              points={corners.map((key) => `${screen[key].x},${screen[key].y}`).join(' ')}
            />
            <line x1={topMid.x} y1={topMid.y} x2={rotateHandle.x} y2={rotateHandle.y} />
          </svg>
          {corners.map((key) => (
            <div
              key={key}
              className="transform-handle"
              style={{ left: screen[key].x, top: screen[key].y }}
              onPointerDown={(event) => onBeginDrag(event, 'corner', key)}
            />
          ))}
          <div
            className="transform-handle rotate"
            style={{ left: rotateHandle.x, top: rotateHandle.y }}
            onPointerDown={(event) => onBeginDrag(event, 'rotate')}
          />
        </>
      )}
      <div className="transform-toolbar" onPointerDown={(event) => event.stopPropagation()}>
        {mode === 'free' && (
          <>
            <label className="transform-size-field">
              幅
              <input
                type="number"
                min={1}
                value={widthPct}
                onChange={(event) => {
                  const pct = Number(event.target.value);
                  if (Number.isFinite(pct) && pct > 0) {
                    onResize((origBounds.width * pct) / 100, quadHeight(quad));
                  }
                }}
              />
              %
            </label>
            <label className="transform-size-field">
              高さ
              <input
                type="number"
                min={1}
                value={heightPct}
                onChange={(event) => {
                  const pct = Number(event.target.value);
                  if (Number.isFinite(pct) && pct > 0) {
                    onResize(quadWidth(quad), (origBounds.height * pct) / 100);
                  }
                }}
              />
              %
            </label>
          </>
        )}
        {mode === 'free' && (
          // 角をつかんだときの動き方。Shift を押しながらでも切り替えられるが、
          // 指で操作するときは押しながらが使えないので、ここで選べるようにする
          <div className="transform-mode-switch">
            <button
              className={cornerAction === 'distort' ? 'active' : ''}
              onClick={() => onCornerAction('distort')}
              {...hint('角をつかむと、その角だけが動いて形がゆがみます')}
            >
              変形
            </button>
            <button
              className={cornerAction === 'scale' ? 'active' : ''}
              onClick={() => onCornerAction('scale')}
              {...hint('角をつかむと、縦横の比を保ったまま大きさが変わります')}
            >
              拡大縮小
            </button>
          </div>
        )}
        {mode === 'mesh' && mesh && (
          <div className="transform-mode-switch">
            {MESH_DIVISIONS.map((cells) => (
              <button
                key={cells}
                className={mesh.cols === cells + 1 ? 'active' : ''}
                onClick={() => onMeshDivisions(cells)}
                {...hint('格子の数を変えます。つまみの位置は元に戻ります')}
              >
                {cells}×{cells}
              </button>
            ))}
          </div>
        )}
        <button onClick={onToggleMesh}>{mode === 'mesh' ? '自由変形' : 'メッシュ変形'}</button>
        <button onClick={() => onFlip('horizontal')}>左右反転</button>
        <button onClick={() => onFlip('vertical')}>上下反転</button>
        <button className="primary" onClick={onConfirm}>
          確定 (Enter)
        </button>
        <button onClick={onCancel}>キャンセル (Esc)</button>
      </div>
    </>
  );
}
