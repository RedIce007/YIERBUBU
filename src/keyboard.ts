type KeyColor = 'base' | 'primary' | 'secondary' | 'accent';
type Hand = 'left' | 'right';
export type Facing = 'left' | 'center' | 'right';

interface Key {
  label: string;
  code: string;
  units?: number;
  fill?: KeyColor;
  gapBefore?: number;
  rowSpan?: number;
}

interface KeyPosition {
  x: number;
  y: number;
  hand: Hand;
  facing: Facing;
}

export interface KeyPlacement extends Omit<Key, 'units' | 'rowSpan'> {
  width: number;
  height: number;
  normal: KeyPosition;
  reversed: KeyPosition;
}

const secondaryHighlight = { released: '#b7dfdf', pressed: '#87cacb' };

const palettes = {
  一二: {
    ink: '#58342c', frame: '#edc584', deck: '#f7e7da', side: '#e7d7ca',
    base: { released: '#fffdf6', pressed: '#e0d1c4' },
    primary: { released: '#efb1c0', pressed: '#de93a6' },
    secondary: secondaryHighlight,
    accent: { released: '#f2cc9a', pressed: '#e5b57f' },
  },
  布布: {
    ink: '#343434', frame: '#929292', deck: '#cccccc', side: '#ababab',
    base: { released: '#eeeeee', pressed: '#cccccc' },
    primary: { released: '#feca8c', pressed: '#e3ad70' },
    secondary: secondaryHighlight,
    accent: { released: '#fff0ae', pressed: '#eacb79' },
  },
  // WorkBuddy：石墨键盘底座 + 青色主键，给机器人主题留出科技感。
  WorkBuddy: {
    ink: '#2f4055', frame: '#93a6ba', deck: '#5b6c81', side: '#48586b',
    base: { released: '#e6eef7', pressed: '#c9d6e4' },
    primary: { released: '#7fe3ff', pressed: '#4fc6e8' },
    secondary: secondaryHighlight,
    accent: { released: '#a9f0cf', pressed: '#7fd8b4' },
  },
  // WorkBuddy 原生机器人：藏青底座 + 金色主键。
  WorkBuddyBot: {
    ink: '#232838', frame: '#c9a45f', deck: '#3a4054', side: '#2d3242',
    base: { released: '#f3e6c8', pressed: '#dcc9a1' },
    primary: { released: '#e8c478', pressed: '#c9a05a' },
    secondary: secondaryHighlight,
    accent: { released: '#f7dfa6', pressed: '#e0c27e' },
  },
};

const punctuationCodes: Record<string, string> = {
  '-': 'Minus', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight',
  ';': 'Semicolon', "'": 'Quote', ',': 'Comma', '.': 'Period', '/': 'Slash',
};

function keys(labels: string): Key[] {
  return [...labels].map(label => ({
    label,
    code: punctuationCodes[label] ?? (/\d/.test(label) ? `Digit${label}` : `Key${label}`),
  }));
}

// 主键区五排共用 15 个键宽单位。Tab、Shift、空格等加宽键由 units 表示，
// 更换颜色或键名无需改坐标，行尾的键也能与底座对齐。
const mainRows: readonly (readonly Key[])[] = [
  [
    { label: 'Esc', code: 'Escape', fill: 'primary' }, ...keys('1234567890-='),
    { label: 'Backspace', code: 'Backspace', units: 2 },
  ],
  [
    { label: 'Tab', code: 'Tab', units: 1.5 }, { label: 'Q', code: 'KeyQ' }, { label: 'W', code: 'KeyW', fill: 'secondary' },
    ...keys('ERTYUIOP[]'), { label: '\\', code: 'Backslash', units: 1.5 },
  ],
  [
    { label: 'Caps', code: 'CapsLock', units: 1.75 }, { label: 'A', code: 'KeyA', fill: 'secondary' },
    { label: 'S', code: 'KeyS', fill: 'primary' }, ...keys('DF'), { label: 'G', code: 'KeyG', fill: 'accent' },
    ...keys("HJKL;'"), { label: 'Enter', code: 'Enter', units: 2.25, fill: 'primary' },
  ],
  [
    { label: 'Shift', code: 'ShiftLeft', units: 2.25, fill: 'primary' }, ...keys('ZXCVBNM,./'),
    { label: 'Shift', code: 'ShiftRight', units: 1.75 }, { label: '↑', code: 'ArrowUp', fill: 'secondary' },
  ],
  [
    { label: 'Ctrl', code: 'ControlLeft', units: 1.25 }, { label: 'Win', code: 'MetaLeft', units: 1.25 },
    { label: 'Alt', code: 'AltLeft', units: 1.25 }, { label: '空格', code: 'Space', units: 6.25, fill: 'primary' },
    { label: 'Alt', code: 'AltRight', units: 1.25 }, { label: 'Fn', code: 'Fn', units: 0.75 },
    { label: '←', code: 'ArrowLeft', fill: 'secondary' }, { label: '↓', code: 'ArrowDown', fill: 'secondary' },
    { label: '→', code: 'ArrowRight', fill: 'secondary' },
  ],
];

// 右侧小键盘，用 0.5u 缝隙与主键区分开。+ 和 ↵ 用 rowSpan 画成跨两行的高键，
// 下一排相同位置不再放键。
const numpadColumns: readonly (readonly Key[])[] = [
  [
    { label: 'Num', code: 'NumLock', gapBefore: 0.5 }, { label: '/', code: 'NumpadDivide' },
    { label: '*', code: 'NumpadMultiply' }, { label: '-', code: 'NumpadSubtract' },
  ],
  [
    { label: '7', code: 'Numpad7', gapBefore: 0.5 }, { label: '8', code: 'Numpad8' },
    { label: '9', code: 'Numpad9' }, { label: '+', code: 'NumpadAdd', rowSpan: 2 },
  ],
  [
    { label: '4', code: 'Numpad4', gapBefore: 0.5 }, { label: '5', code: 'Numpad5' },
    { label: '6', code: 'Numpad6' },
  ],
  [
    { label: '1', code: 'Numpad1', gapBefore: 0.5 }, { label: '2', code: 'Numpad2' },
    { label: '3', code: 'Numpad3' }, { label: '↵', code: 'NumpadEnter', rowSpan: 2 },
  ],
  [
    { label: '0', code: 'Numpad0', units: 2, gapBefore: 0.5 }, { label: '.', code: 'NumpadDecimal' },
  ],
];

const rowPitch = 25;
const padding = 8;
const keyHeight = 20;
const capDepth = 4;

const leftHandKeysPerRow = [7, 6, 6, 6, 4];
// 反向后按画面里的落点分配双爪，键盘中线附近的 7、Y、H、N 由画面右爪按下。
const rightHandKeysPerReversedRow = [8, 7, 7, 7, 4];

interface Layout {
  deckWidth: number;
  deckHeight: number;
  projection: DOMMatrix;
  sceneToKeyboard: DOMMatrix;
  positions: KeyPlacement[];
  keysByCode: Map<string, KeyPlacement>;
}

function buildLayout(unitWidth: number, rows: readonly (readonly Key[])[], deckUnits: number): Layout {
  const deckWidth = deckUnits * unitWidth + padding * 2;
  const deckHeight = rows.length * rowPitch + padding * 2;
  // 以键盘后沿中点为锚统一缩放，让后沿仍能贴合小熊的坐姿。
  const projection = new DOMMatrix()
    .translate(328, 350)
    .scale(0.8)
    .multiply(new DOMMatrix([1, 0.047, -0.22, 0.78, 0, 0]))
    .translate(-deckWidth / 2, 0);
  const positions: KeyPlacement[] = rows.flatMap((row, rowIndex) => {
    let startX = padding;
    return row.map(({ units = 1, gapBefore = 0, rowSpan = 1, ...key }, column) => {
      startX += gapBefore * unitWidth;
      const cellWidth = units * unitWidth;
      const width = cellWidth - 3;
      const y = padding + rowIndex * rowPitch;
      const height = keyHeight + (rowSpan - 1) * rowPitch;
      const keyCenter = (startX - padding + cellWidth / 2) / unitWidth;
      const facing = keyCenter < 5 ? 'left' : keyCenter < 10 ? 'center' : 'right';
      const placement: KeyPlacement = {
        ...key, width, height,
        normal: { x: startX, y, hand: column < leftHandKeysPerRow[rowIndex] ? 'left' : 'right', facing },
        reversed: {
          x: deckWidth - startX - width,
          y: deckHeight - y - height,
          hand: column < rightHandKeysPerReversedRow[rowIndex] ? 'right' : 'left',
          facing: facing === 'center' ? facing : facing === 'left' ? 'right' : 'left',
        },
      };
      startX += cellWidth;
      return placement;
    });
  });
  const keysByCode = new Map(positions.map(key => [key.code, key]));
  keysByCode.set('ControlRight', keysByCode.get('ControlLeft')!);
  keysByCode.set('MetaRight', keysByCode.get('MetaLeft')!);
  return { deckWidth, deckHeight, projection, sceneToKeyboard: projection.inverse(), positions, keysByCode };
}

// 开启小键盘后键宽从 30 收窄到 23，底座整体尺寸保持不变。
const compactLayout = buildLayout(30, mainRows, 15);
const numpadLayout = buildLayout(
  23,
  mainRows.map((row, index) => [...row, ...numpadColumns[index]]),
  19.5,
);
let layout = compactLayout;

export function setNumpad(enabled: boolean): void {
  layout = enabled ? numpadLayout : compactLayout;
}

export const keyboardCenterX = compactLayout.projection.transformPoint({
  x: compactLayout.deckWidth / 2,
  y: compactLayout.deckHeight / 2,
}).x;
export const keyboardDepthAngle = Math.atan2(-compactLayout.projection.c, compactLayout.projection.d);

export function restKey(): KeyPlacement {
  return layout.keysByCode.get('KeyA')!;
}

export function keyForCode(code: string): KeyPlacement | undefined {
  return layout.keysByCode.get(code);
}

export function keyPosition(key: KeyPlacement, devicesFacePet: boolean): KeyPosition {
  return devicesFacePet ? key.reversed : key.normal;
}

export function keyAtPoint(x: number, y: number, devicesFacePet: boolean): KeyPlacement | undefined {
  const point = layout.sceneToKeyboard.transformPoint({ x, y });
  return layout.positions.find(key => {
    const { x, y } = keyPosition(key, devicesFacePet);
    return point.x >= x && point.x <= x + key.width && point.y >= y && point.y <= y + key.height + capDepth;
  });
}

export function keyPoint(key: KeyPlacement, pressDepth: number, devicesFacePet = false): DOMPoint {
  const { x, y } = keyPosition(key, devicesFacePet);
  // 空格键的落点跟随按键的那只爪换边。
  const contact = key.code === 'Space' ? (devicesFacePet ? 0.69 : 0.31) : 0.5;
  return layout.projection.transformPoint({
    x: x + key.width * contact,
    y: y + key.height * 0.3 + capDepth * pressDepth,
  });
}

function roundedBox(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, width: number, height: number, radius: number,
  fill: string, lineWidth: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawKeycap(
  ctx: CanvasRenderingContext2D, key: KeyPlacement, { x, y }: KeyPosition,
  palette: (typeof palettes)[keyof typeof palettes], depth: number, devicesFacePet: boolean,
): void {
  const pressed = capDepth * depth;
  // 键帽侧壁的位置固定，上表面和字一起下移。按到底时露出的侧壁消失。
  roundedBox(ctx, x, y + capDepth, key.width, key.height, 5, palette.side, 1.5);
  const fill = palette[key.fill ?? 'base'];
  roundedBox(ctx, x, y + pressed, key.width, key.height, 5, pressed > 0 ? fill.pressed : fill.released, 1.7);
  ctx.fillStyle = palette.ink;
  ctx.font = `700 ${key.label.length > 1 ? 9 : 12}px system-ui, sans-serif`;
  const labelX = x + key.width / 2;
  const labelY = y + pressed + key.height / 2;
  if (devicesFacePet) {
    ctx.save();
    ctx.translate(labelX, labelY);
    ctx.rotate(Math.PI);
    ctx.fillText(key.label, 0, 0.5);
    ctx.restore();
  } else {
    ctx.fillText(key.label, labelX, labelY + 0.5);
  }
}

export function createKeycapProjection(key: KeyPlacement, character: keyof typeof palettes, devicesFacePet: boolean) {
  const canvas = document.createElement('canvas');
  const { projection } = layout;
  const depth = key.height + capDepth;
  const padding = 2;
  const width = projection.a * key.width - projection.c * depth + 2 * padding;
  const height = projection.b * key.width + projection.d * depth + 2 * padding;
  const resolution = 4;
  canvas.width = Math.ceil(width * resolution);
  canvas.height = Math.ceil(height * resolution);
  const ctx = canvas.getContext('2d')!;
  const palette = palettes[character];
  ctx.scale(resolution, resolution);
  ctx.translate(padding - projection.c * depth, padding);
  ctx.transform(projection.a, projection.b, projection.c, projection.d, 0, 0);
  const position = keyPosition(key, devicesFacePet);
  const { x, y } = position;
  ctx.translate(-x, -y);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawKeycap(ctx, key, position, palette, 0, devicesFacePet);
  const center = projection.transformPoint({ x: x + key.width / 2, y: y + key.height / 2 + 1 });
  return { canvas, center, width, light: palette.primary };
}

export function drawKeyboard(
  ctx: CanvasRenderingContext2D, pressDepths: ReadonlyMap<KeyPlacement, number>, character: keyof typeof palettes,
  devicesFacePet: boolean,
): void {
  const palette = palettes[character];
  const { projection, deckWidth, deckHeight, positions } = layout;
  ctx.save();
  ctx.transform(projection.a, projection.b, projection.c, projection.d, projection.e, projection.f);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.ink;

  roundedBox(ctx, 0, 6, deckWidth, deckHeight, 15, palette.frame, 3.6);
  roundedBox(ctx, 0, 0, deckWidth, deckHeight, 15, palette.deck, 3.2);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const key of positions) {
    drawKeycap(ctx, key, keyPosition(key, devicesFacePet), palette, pressDepths.get(key) ?? 0, devicesFacePet);
  }

  ctx.restore();
}
