// WorkBuddy 原生机器人主题：深藏青机壳、金色屏幕脸、猫耳与金色头戴耳机的矢量绘制。
// 所有坐标沿用 bearScene 的 240×200 头身坐标系，调用方负责提前施加变换。

export const botColors = {
  shell: '#2b3040',
  shellLight: '#3a4154',
  shellEdge: '#525c72',
  sleeve: '#333a4d',
  shellDark: '#1b1e29',
  gold: '#e8c478',
  goldDeep: '#b98d4c',
  goldLight: '#f8e3ae',
  seam: '#141823',
  tee: '#e7dac1',
  strap: '#12141c',
  screenTop: '#1b1f2a',
  screenBottom: '#0a0c11',
} as const;

const TAU = Math.PI * 2;
// 正面屏幕上的两只金色笑眼，围绕头部中线对称。
export const botEyeLeft = 93.5;
export const botEyeRight = 146.5;

function roundedRect(x: number, y: number, width: number, height: number, radius: number): Path2D {
  const path = new Path2D();
  const r = Math.min(radius, width / 2, height / 2);
  path.moveTo(x + r, y);
  path.lineTo(x + width - r, y);
  path.arcTo(x + width, y, x + width, y + r, r);
  path.lineTo(x + width, y + height - r);
  path.arcTo(x + width, y + height, x + width - r, y + height, r);
  path.lineTo(x + r, y + height);
  path.arcTo(x, y + height, x, y + height - r, r);
  path.lineTo(x, y + r);
  path.arcTo(x, y, x + r, y, r);
  path.closePath();
  return path;
}

// 圆角立方头：上宽下窄一点，底部收进颈部。
const headOutline = new Path2D(
  'M 46 74 C 46 48 48 34 60 30 C 78 25 158 25 180 30 C 192 34 194 48 194 74 '
  + 'L 194 116 C 194 140 184 152 160 153 C 142 154 92 154 78 152 C 58 150 46 140 46 116 Z',
);
// 两只猫耳：外沿深色机壳，内里金色。
const leftEar = new Path2D(
  'M 46 44 C 45 20 53 6 66 2 C 81 11 97 26 112 35 C 89 39 65 42 46 44 Z',
);
const leftEarInner = new Path2D(
  'M 57 37 C 57 22 60 13 66 8 C 76 17 86 26 98 31 C 82 33 68 35 57 37 Z',
);
const rightEar = mirrorPath(leftEar);
const rightEarInner = mirrorPath(leftEarInner);

function mirrorPath(source: Path2D): Path2D {
  const mirrored = new Path2D();
  mirrored.addPath(source, new DOMMatrix([-1, 0, 0, 1, 240, 0]));
  return mirrored;
}

export const botHeadPaths = { outline: headOutline, cheeks: headOutline, chin: headOutline };

const botHit = new Path2D();
botHit.addPath(headOutline);
botHit.addPath(leftEar);
botHit.addPath(rightEar);
export const botHeadHitArea = botHit;

function goldGradient(ctx: CanvasRenderingContext2D, top: number, bottom: number): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, botColors.goldLight);
  gradient.addColorStop(0.48, botColors.gold);
  gradient.addColorStop(1, botColors.goldDeep);
  return gradient;
}

export function drawBotEars(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineJoin = 'round';
  for (const ear of [leftEar, rightEar]) {
    ctx.fillStyle = botColors.shell;
    ctx.fill(ear);
    ctx.strokeStyle = botColors.seam;
    ctx.lineWidth = 2.6;
    ctx.stroke(ear);
  }
  for (const inner of [leftEarInner, rightEarInner]) {
    ctx.fillStyle = goldGradient(ctx, 8, 38);
    ctx.fill(inner);
  }
  ctx.restore();
}

// 屏幕脸：深色玻璃 + 金色边框与金粉颗粒。
export function drawBotScreen(ctx: CanvasRenderingContext2D): void {
  const x = 63;
  const y = 68;
  const width = 114;
  const height = 71;
  const screen = roundedRect(x, y, width, height, 26);
  ctx.save();
  const glass = ctx.createLinearGradient(0, y, 0, y + height);
  glass.addColorStop(0, botColors.screenTop);
  glass.addColorStop(0.58, '#11141b');
  glass.addColorStop(1, botColors.screenBottom);
  ctx.fillStyle = glass;
  ctx.fill(screen);
  ctx.strokeStyle = botColors.gold;
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(232, 196, 120, 0.5)';
  ctx.shadowBlur = 5;
  ctx.stroke(screen);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(232, 196, 120, 0.2)';
  ctx.lineWidth = 1.1;
  ctx.stroke(roundedRect(x + 5.5, y + 5.5, width - 11, height - 11, 21));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill(roundedRect(x + 13, y + 7, width - 26, 7, 3.5));
  // 屏幕下沿的金粉颗粒。
  const dust: readonly [number, number, number][] = [
    [79, 122, 1.1], [86, 128, 0.9], [92, 121, 0.7], [73, 114, 0.8],
    [154, 123, 1.0], [161, 129, 0.8], [167, 120, 0.7], [148, 115, 0.8],
  ];
  ctx.fillStyle = 'rgba(232, 196, 120, 0.75)';
  for (const [dx, dy, radius] of dust) {
    ctx.beginPath();
    ctx.arc(dx, dy, radius, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// 金色 ^^ 笑眼；闭眼时收成一条短横线，用于睡觉。
export function drawBotEyes(
  ctx: CanvasRenderingContext2D, leftX: number, rightX: number, leftY: number, rightY: number, closed = false,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const eyes: readonly [number, number][] = [[leftX, leftY], [rightX, rightY]];
  for (const [x, y] of eyes) {
    const stroke = goldGradient(ctx, y - 8, y + 10);
    if (closed) {
      ctx.beginPath();
      ctx.moveTo(x - 11, y);
      ctx.lineTo(x + 11, y);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 4.2;
      ctx.stroke();
      continue;
    }
    ctx.shadowColor = 'rgba(240, 205, 130, 0.8)';
    ctx.shadowBlur = 5;
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(x - 12.5, y + 6);
    ctx.quadraticCurveTo(x - 7.5, y - 6.5, x, y - 6.5);
    ctx.quadraticCurveTo(x + 7.5, y - 6.5, x + 12.5, y + 6);
    ctx.lineWidth = 5.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 6.8, y + 6.2);
    ctx.quadraticCurveTo(x - 3.6, y + 1.8, x, y + 1.8);
    ctx.quadraticCurveTo(x + 3.6, y + 1.8, x + 6.8, y + 6.2);
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function drawBotCup(ctx: CanvasRenderingContext2D, x: number): void {
  ctx.beginPath();
  ctx.ellipse(x, 100, 16, 21, 0, 0, TAU);
  ctx.fillStyle = goldGradient(ctx, 79, 121);
  ctx.fill();
  ctx.strokeStyle = botColors.goldDeep;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, 100, 9.5, 13, 0, 0, TAU);
  ctx.fillStyle = '#191c26';
  ctx.fill();
  ctx.strokeStyle = botColors.goldDeep;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, 95.5, 3.2, 5, 0, 0, TAU);
  ctx.fillStyle = 'rgba(248, 227, 174, 0.5)';
  ctx.fill();
}

// 过顶头带 + 两侧金色耳罩，压在机壳边缘之上。
export function drawBotHeadphones(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineCap = 'round';
  const band = () => {
    ctx.beginPath();
    ctx.moveTo(43, 86);
    ctx.bezierCurveTo(54, -4, 186, -4, 197, 86);
  };
  band();
  ctx.strokeStyle = '#20232e';
  ctx.lineWidth = 13;
  ctx.stroke();
  band();
  ctx.strokeStyle = '#3c4254';
  ctx.lineWidth = 5;
  ctx.stroke();
  band();
  ctx.strokeStyle = 'rgba(232, 196, 120, 0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  drawBotCup(ctx, 43);
  drawBotCup(ctx, 197);
  ctx.restore();
}

// 躯干上的棒球夹克细节：米色内搭、金色包边、斜挎带、胸针和腰间小相机。
export function drawBotJacket(ctx: CanvasRenderingContext2D, torso: Path2D): void {
  ctx.save();
  ctx.clip(torso);
  // 米色 T 恤
  ctx.beginPath();
  ctx.moveTo(103, 142);
  ctx.bezierCurveTo(110, 152, 130, 152, 137, 142);
  ctx.lineTo(144, 201);
  ctx.lineTo(96, 201);
  ctx.closePath();
  ctx.fillStyle = botColors.tee;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90, 72, 48, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // 夹克开口的金色包边
  ctx.strokeStyle = botColors.gold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(102, 142);
  ctx.bezierCurveTo(98, 160, 95, 180, 95, 201);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(138, 142);
  ctx.bezierCurveTo(142, 160, 145, 180, 145, 201);
  ctx.stroke();
  // 肩线金色罗纹
  ctx.beginPath();
  ctx.moveTo(80, 150);
  ctx.quadraticCurveTo(90, 141, 101, 143);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(139, 143);
  ctx.quadraticCurveTo(150, 141, 158, 149);
  ctx.stroke();
  // 黑色斜挎带
  ctx.strokeStyle = botColors.strap;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(84, 145);
  ctx.lineTo(152, 202);
  ctx.stroke();
  ctx.fillStyle = botColors.goldDeep;
  ctx.fill(roundedRect(115, 170, 11, 9, 2.4));
  // 金色胸针
  ctx.beginPath();
  ctx.arc(133, 157, 3.6, 0, TAU);
  ctx.fillStyle = botColors.gold;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(133, 157, 1.4, 0, TAU);
  ctx.fillStyle = '#3a2c17';
  ctx.fill();
  // 腰间小金相机
  ctx.fillStyle = goldGradient(ctx, 181, 198);
  ctx.fill(roundedRect(85, 183, 23, 15, 4));
  ctx.strokeStyle = botColors.goldDeep;
  ctx.lineWidth = 1.4;
  ctx.stroke(roundedRect(85, 183, 23, 15, 4));
  ctx.beginPath();
  ctx.arc(96.5, 190.5, 4.6, 0, TAU);
  ctx.fillStyle = '#22252f';
  ctx.fill();
  ctx.strokeStyle = botColors.gold;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(94.8, 188.8, 1.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = botColors.goldDeep;
  ctx.fill(roundedRect(93, 180.4, 7, 3.4, 1.4));
  ctx.restore();
}
