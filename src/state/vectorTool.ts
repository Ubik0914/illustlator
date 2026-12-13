import { create } from 'zustand';

/**
 * 線修正ツールで、いま何をするか。
 * point: 制御点の移動・追加・削除 / width: 制御点ごとの線幅 /
 * join: 2 本の線をつなぐ / redraw: 線の一部を描き直す
 */
export type VectorEditMode = 'point' | 'width' | 'join' | 'redraw';

interface VectorToolState {
  mode: VectorEditMode;
  // 選んでいる線と制御点。線を選んでいないときは null
  selectedStrokeId: string | null;
  selectedPointIndex: number | null;
  // 単純化でどこまで形のずれを許すか（px）
  simplifyTolerance: number;
  setMode: (mode: VectorEditMode) => void;
  select: (strokeId: string | null, pointIndex?: number | null) => void;
  setSimplifyTolerance: (value: number) => void;
}

/**
 * 線修正ツールの設定と選択。
 * 線そのものはレイヤーが持ち、ここには「どれを選んでいるか」だけを置く
 */
export const useVectorToolStore = create<VectorToolState>((set) => ({
  mode: 'point',
  selectedStrokeId: null,
  selectedPointIndex: null,
  simplifyTolerance: 2,
  setMode: (mode) => set({ mode }),
  select: (strokeId, pointIndex = null) =>
    set({ selectedStrokeId: strokeId, selectedPointIndex: strokeId ? pointIndex : null }),
  setSimplifyTolerance: (value) => set({ simplifyTolerance: value }),
}));
