// WorkBuddy 机器人主题共用的银灰机壳配色与机器人细节（天线、面罩、LED 眼、胸口能量条）。
// 所有坐标都按 bearScene 的 240×200 头部/躯干坐标系给出，调用方负责提前施加变换。

export const robotColors = {
  shell: '#d9e4f0',
  blush: '#7fe6ff',
  rim: '#4fd6f2',
  glow: '#5ff0ff',
  led: '#35d7f5',
  dark: '#25364a',
  seam: '#9fb2c8',
} as const;

// 头部面罩：浅色玻璃 + 青色发光边框，眼睛与嘴巴仍然画在面罩之上。
export function drawRobotFaceVisor(ctx: CanvasRenderingContext2D, outline: Path2D): void {
  const x = 67;
  const y = 94;
  const width = 106;
  const height = 31;
  ctx.save();
  ctx.clip(outline);
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 15);
  const glass = ctx.createLinearGradient(0, y, 0, y + height);
  glass.addColorStop(0, 'rgba(248, 253, 255, 0.92)');
  glass.addColorStop(0.62, 'rgba(216, 239, 251, 0.62)');
  glass.addColorStop(1, 'rgba(191, 227, 245, 0.45)');
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = robotColors.rim;
  ctx.shadowColor = robotColors.glow;
  ctx.shadowBlur = 5;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.roundRect(x + 7, y + 4, width - 14, 6, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fill();
  ctx.restore();
}

// LED 眼睛：深色圆角屏幕 + 青色瞳孔高光。
export function drawRobotEye(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x - 7.6, y - 6, 15.2, 12, 4.2);
  ctx.fillStyle = robotColors.dark;
  ctx.fill();
  ctx.shadowColor = robotColors.glow;
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.arc(x - 1.4, y - 1, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = robotColors.led;
  ctx.fill();
  ctx.restore();
}

// 头顶天线：深色杆 + 发光能量球，画在头部轮廓之外，不受面罩裁切影响。
export function drawRobotAntenna(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(117, 27);
  ctx.quadraticCurveTo(122, 14, 127, 4);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = robotColors.dark;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(117, 27, 5.4, 3.4, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = robotColors.dark;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(127.6, 2.6, 4.6, 0, Math.PI * 2);
  ctx.fillStyle = robotColors.led;
  ctx.shadowColor = robotColors.glow;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(126.3, 1.2, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fill();
  ctx.restore();
}

// 胸口能量条：贴在躯干内，打字时会被前爪自然遮住。
export function drawRobotChestPlate(ctx: CanvasRenderingContext2D, torso: Path2D): void {
  ctx.save();
  ctx.clip(torso);
  ctx.beginPath();
  ctx.roundRect(105, 151, 30, 20, 6);
  ctx.fillStyle = 'rgba(37, 54, 74, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = robotColors.rim;
  ctx.stroke();
  ctx.fillStyle = robotColors.led;
  for (let index = 0; index < 3; index++) {
    ctx.beginPath();
    ctx.roundRect(109.4 + index * 7.2, 156, 5.6, 3.2, 1.6);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(120, 165.4, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = robotColors.glow;
  ctx.fill();
  ctx.restore();
}
