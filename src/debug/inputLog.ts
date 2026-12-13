/**
 * 入力の記録（不具合報告用）。
 *
 * ペンや指が触れてから離れるまでに何が起きたかを、判断の分かれ目ごとに残す。
 * 「2 本目のストロークが描かれない」のように、手元では再現するのに何が起きて
 * いるのか分からない不具合を、実機の記録から追えるようにするために作った。
 *
 * 記録は既定では止めてある。止めている間の負担をほぼ無くすため、log() は
 * まず enabled を見て、消えているならすぐ戻る。
 *
 * 記録中は、記録そのものが処理時間を少し増やす。時間の際どさが原因の不具合では
 * 記録を入れたせいで再現しなくなることがあるので、書き出す文字列を組み立てるのは
 * 取り出すときまで遅らせ、記録中は値を置くだけにしてある
 */

export interface LogEntry {
  /** 記録した順の通し番号。あふれて捨てた分があるかを見るために使う */
  seq: number;
  /** performance.now() の値（ミリ秒） */
  t: number;
  tag: string;
  data: Record<string, unknown> | null;
}

/** これを超えたら古いものから捨てる。長く記録しても最後の場面は必ず残る */
const CAPACITY = 8000;
const STORAGE_KEY = 'abr-paint.debug.input-log';

/**
 * 「出なかった」の印が、直前の線の終わりからこれ以上あいていたら、
 * 押した人が指している接地は記録に残っていないと判断する。
 * 押すまでの手の動きを見込んでも、これだけあくのは別の接地があったとき
 */
const UNRECORDED_MARK_MS = 1500;

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** ポインタの生の値をそのまま取り出す。判断の材料になるものは削らない */
export function describePointer(
  event: PointerEvent | { nativeEvent: PointerEvent },
): Record<string, unknown> {
  const raw = 'nativeEvent' in event ? event.nativeEvent : event;
  return {
    id: raw.pointerId,
    type: raw.pointerType,
    button: raw.button,
    buttons: raw.buttons,
    pressure: round(raw.pressure, 4),
    tiltX: raw.tiltX,
    tiltY: raw.tiltY,
    twist: raw.twist,
    x: round(raw.clientX, 1),
    y: round(raw.clientY, 1),
    ts: round(raw.timeStamp, 2),
    primary: raw.isPrimary,
  };
}

/**
 * 触れた先の要素を短く表す。
 *
 * 「キャンバスの外だった」だけでは、絵の上を狙ったのに別のものが受け取ったのか、
 * そもそも画面の操作だったのかが分からない。どの要素が受けたかまで残す
 */
export function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) {
    return String(target);
  }
  const name = target.tagName.toLowerCase();
  const className =
    typeof target.className === 'string' && target.className !== ''
      ? `.${target.className.trim().split(/\s+/).slice(0, 2).join('.')}`
      : '';
  // 画面の操作（メニュー・ダイアログ）なのかを、その場で分かるようにする
  const inModal = target.closest('.modal-overlay') !== null;
  const inMenu = target.closest('.top-bar') !== null;
  const where = inModal ? '<ダイアログ>' : inMenu ? '<メニュー>' : '';
  return `${name}${className}${where}`;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '-';
  }
  if (typeof value === 'number') {
    return String(Number.isInteger(value) ? value : round(value, 2));
  }
  if (typeof value === 'boolean') {
    return value ? 'yes' : 'no';
  }
  if (Array.isArray(value)) {
    return `[${value.map(formatValue).join(',')}]`;
  }
  if (typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .map(([key, entry]) => `${key}:${formatValue(entry)}`)
      .join(' ')}}`;
  }
  return String(value);
}

function formatData(data: Record<string, unknown> | null): string {
  if (!data) {
    return '';
  }
  return Object.entries(data)
    .map(([key, value]) => `${key}=${formatValue(value)}`)
    .join(' ');
}

// 日本語は 2 文字ぶんの幅で表示されるので、文字数で揃えると桁がずれる
const WIDE_CHARS = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦]/;

/** 見た目の幅で揃える */
function pad(text: string, width: number): string {
  let visual = 0;
  for (const char of text) {
    visual += WIDE_CHARS.test(char) ? 2 : 1;
  }
  return text + ' '.repeat(Math.max(0, width - visual));
}

interface StrokeSummary {
  index: number;
  beginT: number;
  endT: number | null;
  pointerType: string;
  pointerId: number | null;
  stamps: number | null;
  path: number | null;
  /** 貼り付けで実際に変わった画素の数（間引いて数えたもの） */
  changed: number | null;
  outcome: string;
}

class InputLog {
  enabled = false;
  private buffer: LogEntry[] = [];
  /** 次に書き込む場所。上限に達したら先頭へ戻る */
  private write = 0;
  private filled = false;
  private seq = 0;
  private startedAt = 0;
  private startedWallClock = '';
  private listeners = new Set<() => void>();
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  /** PointerEvent.timeStamp と performance.now() の差。時刻の基準が同じかを見る */
  private clockDelta: number | null = null;

  constructor() {
    // 記録を入れたまま再読み込みしても続けられるようにする。
    // 不具合が出た直後に画面を作り直すことがあるため
    if (typeof window !== 'undefined') {
      try {
        this.enabled = window.localStorage.getItem(STORAGE_KEY) === 'on';
      } catch {
        // 保存が使えない環境でも、記録そのものは動かせるようにする
      }
      if (this.enabled) {
        this.begin();
      }
    }
  }

  private begin(): void {
    this.startedAt = performance.now();
    this.startedWallClock = new Date().toISOString();
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) {
      return;
    }
    this.enabled = on;
    if (on) {
      this.clear();
      this.begin();
      this.log('log-start', { capacity: CAPACITY });
    } else {
      this.log('log-stop', null);
      this.enabled = false;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      // 保存できなくても、その場の記録には影響しない
    }
    this.notifyNow();
  }

  log(tag: string, data: Record<string, unknown> | null = null): void {
    if (!this.enabled) {
      return;
    }
    this.buffer[this.write] = { seq: this.seq++, t: performance.now(), tag, data };
    this.write += 1;
    if (this.write >= CAPACITY) {
      this.write = 0;
      this.filled = true;
    }
    this.notify();
  }

  /**
   * 「今の線が出なかった」を人の手で印として残す。
   *
   * 線が引かれて絵に貼り付けられたのに画面に出ない場合、記録の上では成功と
   * 区別が付かない。どれが失敗だったかは操作した人にしか分からないので、
   * その場で押してもらう
   */
  mark(): number {
    if (!this.enabled) {
      return 0;
    }
    const { strokes } = this.summarizeStrokes(this.entries());
    const last = strokes[strokes.length - 1];
    // 直前の線が終わってからどれだけ経っているか。
    // ここが大きいなら、押した人が指している線は記録に残っていない。
    // つまりペンを置いても通知が 1 つも来ていないことになり、
    // 「描いたのに細い」とはまったく別の話になる
    const sinceLast = last && last.endT !== null ? performance.now() - last.endT : null;
    this.log('user-mark', {
      note: '直前の線が画面に出なかった',
      stroke: last ? last.index : null,
      stamps: last ? last.stamps : null,
      changed: last ? last.changed : null,
      sinceLastStrokeMs: sinceLast === null ? null : round(sinceLast, 0),
    });
    this.notifyNow();
    return last ? last.index : 0;
  }

  /** 時刻の基準が同じかを確かめるための一組。最初の 1 回だけ覚える */
  noteClock(eventTimeStamp: number, now: number): void {
    if (!this.enabled || this.clockDelta !== null || eventTimeStamp <= 0) {
      return;
    }
    this.clockDelta = now - eventTimeStamp;
  }

  clear(): void {
    this.buffer = [];
    this.write = 0;
    this.filled = false;
    this.seq = 0;
    this.clockDelta = null;
    this.begin();
    this.notifyNow();
  }

  /** 記録した順に並べ直して返す */
  entries(): LogEntry[] {
    if (!this.filled) {
      return this.buffer.slice(0, this.write);
    }
    return [...this.buffer.slice(this.write), ...this.buffer.slice(0, this.write)];
  }

  get size(): number {
    return this.filled ? CAPACITY : this.write;
  }

  /** あふれて捨てた件数 */
  get dropped(): number {
    return this.filled ? this.seq - CAPACITY : 0;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 件数の表示を更新する。
   *
   * 1 件ごとに知らせると、線を引いている間ずっと画面の描き直しが走り、
   * 記録したせいで動きが変わってしまう。時間の際どさが原因の不具合では
   * それだけで再現しなくなるので、間引いて知らせる
   */
  private notify(): void {
    if (this.notifyTimer !== null || this.listeners.size === 0) {
      return;
    }
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.notifyNow();
    }, 300);
  }

  /** 操作したときなど、すぐ反映したい場面で使う */
  private notifyNow(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * ストロークごとの要点をまとめる。
   *
   * 「描いたのに何も出ない」を探すのが目的なので、始まりと終わりを組にして
   * スタンプの数まで並べる。数が 0 か 1 のものが、描かれなかった線にあたる
   */
  private summarizeStrokes(entries: LogEntry[]): {
    strokes: StrokeSummary[];
    /** 記録に残っていない接地への印。値は直前の線からの間隔（ミリ秒） */
    unrecorded: number[];
  } {
    const strokes: StrokeSummary[] = [];
    const unrecorded: number[] = [];
    let open: StrokeSummary | null = null;

    for (const entry of entries) {
      // 人が「出なかった」と印を付けた線に目印を移す
      if (entry.tag === 'user-mark') {
        const index = typeof entry.data?.stroke === 'number' ? entry.data.stroke : null;
        const marked = index === null ? null : strokes.find((item) => item.index === index);
        const since = typeof entry.data?.sinceLastStrokeMs === 'number'
          ? entry.data.sinceLastStrokeMs
          : null;
        // 直前の線が終わってから間があいているなら、押した人が指している接地は
        // 記録に残っていない。ペンを置いても通知が 1 つも来ていないことになる
        if (since !== null && since > UNRECORDED_MARK_MS) {
          unrecorded.push(since);
        } else if (marked) {
          marked.outcome = `★★ 出なかったと報告（${marked.outcome}）`;
        }
        continue;
      }
      // 貼り付けの記録は stroke-finish より先に来る。開いている線に覚えておく
      if (entry.tag === 'commit' && open) {
        open.changed = typeof entry.data?.changed === 'number' ? entry.data.changed : null;
        continue;
      }
      if (entry.tag === 'stroke-begin') {
        if (open) {
          open.outcome = '終わりの記録なし';
          strokes.push(open);
        }
        open = {
          index: strokes.length + 1,
          beginT: entry.t,
          endT: null,
          pointerType: String(entry.data?.type ?? '?'),
          pointerId: typeof entry.data?.id === 'number' ? entry.data.id : null,
          stamps: null,
          path: null,
          changed: null,
          outcome: '終わっていない',
        };
        continue;
      }
      if (!open) {
        continue;
      }
      if (entry.tag === 'stroke-finish') {
        open.endT = entry.t;
        open.stamps = typeof entry.data?.stamps === 'number' ? entry.data.stamps : null;
        open.path = typeof entry.data?.path === 'number' ? entry.data.path : null;
        if (open.stamps !== null && open.stamps <= 1) {
          open.outcome = '★ スタンプが置かれていない';
        } else if (open.changed === 0) {
          // 線は引けて貼り付けまで通ったのに、絵が 1 画素も変わっていない状態
          open.outcome = '★ 貼り付けても絵が変わっていない';
        } else {
          open.outcome = '描画';
        }
        strokes.push(open);
        open = null;
      } else if (entry.tag === 'stroke-discard') {
        open.endT = entry.t;
        open.outcome = `★捨てられた（${formatValue(entry.data?.reason)}）`;
        strokes.push(open);
        open = null;
      }
    }
    if (open) {
      strokes.push(open);
    }
    return { strokes, unrecorded };
  }

  /** 貼り付けて送れる形の文字列にする */
  format(): string {
    const entries = this.entries();
    const base = entries.length > 0 ? entries[0].t : this.startedAt;
    const lines: string[] = [];

    lines.push('=== abr-paint 入力ログ ===');
    lines.push(`記録開始   ${this.startedWallClock}`);
    lines.push(`書き出し   ${new Date().toISOString()}`);
    if (typeof navigator !== 'undefined') {
      lines.push(`端末       ${navigator.userAgent}`);
      lines.push(
        `ポインタ   maxTouchPoints=${navigator.maxTouchPoints} pointerEvents=${typeof window !== 'undefined' && 'PointerEvent' in window}`,
      );
    }
    if (typeof window !== 'undefined') {
      lines.push(
        `画面       ${window.innerWidth}x${window.innerHeight} dpr=${window.devicePixelRatio}`,
      );
    }
    if (this.clockDelta === null) {
      lines.push('時刻の基準 まだ調べていません');
    } else {
      // 差がごく小さければ、イベントの時刻と performance.now() を直接比べられる。
      // 「前の接触の離した通知が遅れて届いた」の判定はこれが前提になっている
      const same = Math.abs(this.clockDelta) < 1000;
      lines.push(
        `時刻の基準 PointerEvent.timeStamp と performance.now() の差 ${round(this.clockDelta)}ms（同じ基準: ${same ? 'yes' : 'no'}）`,
      );
    }
    lines.push(
      `記録件数   ${entries.length} 件（上限 ${CAPACITY} / あふれて捨てた ${this.dropped} 件）`,
    );
    lines.push('');

    const { strokes, unrecorded } = this.summarizeStrokes(entries);
    if (unrecorded.length > 0) {
      lines.push('--- 記録に残っていない接地 ---');
      lines.push(
        `${unrecorded.length} 回、ペンを置いたのに通知が 1 つも届いていません`,
      );
      lines.push('（「出なかった」の印が、直前の線の終わりから離れて押されているため）');
      for (const gap of unrecorded) {
        lines.push(`  直前の線の終わりから ${Math.round(gap)}ms 後に印`);
      }
      lines.push('');
    }
    if (strokes.length > 0) {
      lines.push('--- ストロークの要約 ---');
      lines.push(
        [
          pad('#', 4),
          pad('開始(ms)', 10),
          pad('終了(ms)', 10),
          pad('種別', 6),
          pad('スタンプ', 9),
          pad('移動量', 9),
          pad('変化', 7),
          '結果',
        ].join(' '),
      );
      for (const stroke of strokes) {
        lines.push(
          [
            pad(String(stroke.index), 4),
            pad(round(stroke.beginT - base, 1).toFixed(1), 10),
            pad(stroke.endT === null ? '-' : round(stroke.endT - base, 1).toFixed(1), 10),
            pad(stroke.pointerType, 6),
            pad(stroke.stamps === null ? '-' : String(stroke.stamps), 9),
            pad(stroke.path === null ? '-' : round(stroke.path, 1).toFixed(1), 9),
            pad(stroke.changed === null ? '-' : String(stroke.changed), 7),
            stroke.outcome,
          ].join(' '),
        );
      }
      lines.push('');
      lines.push('※ 「変化」は貼り付けで実際に変わった画素の数（間引いて数えたもの）。');
      lines.push('   0 なら、線は引けているのに絵が変わっていないことになります');
      lines.push('※ ★★ は「出なかった」と手で印を付けた線です');
      lines.push('');
    }

    lines.push('--- 記録 ---');
    lines.push('    t(ms)      Δ  tag                  詳細');
    let previous = base;
    for (const entry of entries) {
      lines.push(
        [
          pad(round(entry.t - base, 2).toFixed(2), 9),
          pad(round(entry.t - previous, 2).toFixed(2), 7),
          pad(entry.tag, 20),
          formatData(entry.data),
        ].join(' '),
      );
      previous = entry.t;
    }

    return lines.join('\n');
  }
}

export const inputLog = new InputLog();
