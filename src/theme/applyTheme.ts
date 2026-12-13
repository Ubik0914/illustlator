import { findUiTheme } from './palettes';

const CSS_VAR_NAMES = {
  bgApp: '--bg-app',
  bgPanel: '--bg-panel',
  bgPanelHeader: '--bg-panel-header',
  bgInput: '--bg-input',
  bgCanvasArea: '--bg-canvas-area',
  border: '--border',
  borderLight: '--border-light',
  text: '--text',
  textDim: '--text-dim',
  accent: '--accent',
  accentDim: '--accent-dim',
} as const;

// 選んだテーマの色を画面全体に反映する。
// globals.css に書いてある色は、既定のテーマを選んだときに使う値として残しておく
export function applyTheme(themeId: string): void {
  const theme = findUiTheme(themeId);
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(CSS_VAR_NAMES)) {
    root.style.setProperty(cssVar, theme.vars[key as keyof typeof CSS_VAR_NAMES]);
  }
}
