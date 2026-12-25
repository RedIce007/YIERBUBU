import { colors, ink, type Character } from './bearScene';
import { mix, smoothStep } from './drawUtils';
import { reviewPoseAt } from './entranceMotion';
import {
  drawExactKeyboardDeck, drawLaptopFront, drawTongueMouth, drawWorkChair, drawWorkHead, drawWorkSmile,
  WORK_EXACT_FRAMES, workStroke, workToScene, type WorkFrameExactSpec,
} from './entranceWork';

type Ctx = CanvasRenderingContext2D;
type Pose = ReturnType<typeof reviewPoseAt>;

// think.gif 按两颊宽度和下巴位置对齐原工位，保持笔记本、椅背和肩线不动。
const thinkingHead = [
  [76, 158], [61, 152, 57, 144, 59, 127], [58, 104, 57, 81, 76, 62],
  [90, 47, 110, 40, 134, 40], [157, 40, 179, 48, 193, 63],
  [206, 77, 212, 95, 211, 117], [210, 139, 200, 151, 185, 157],
  [171, 163, 155, 165, 134, 165], [110, 165, 90, 164, 76, 158],
];

function headAt(from: WorkFrameExactSpec, p: number): WorkFrameExactSpec {
  const blend = <T extends readonly number[]>(a: T, b: T) =>
    a.map((v, i) => mix(v, b[i], p)) as { [I in keyof T]: number };
  const ear = from.bubuRightEar;
  return {
    ...from,
    headShape: from.headShape.map((s, i) => blend(s, thinkingHead[i])),
    yierLeftEar: blend(from.yierLeftEar, [76, 55, 16, 15, -0.4]),
    yierRightEar: blend(from.yierRightEar, [193, 55, 16, 15, 0.4]),
    bubuLeftEar: {
      outer: blend(from.bubuLeftEar.outer, [75, 55, 16, 15.5, -0.4]),
      inner: blend(from.bubuLeftEar.inner, [75, 55, 9, 9, -0.4]),
    },
    bubuRightEar: {
      rim: blend(ear.rim, [178, 56, 182, 43, 194, 40, 202, 47, 214, 57, 206, 68, 200, 69]),
      cup: blend(ear.cup, [183, 57, 186, 49, 194, 48, 198, 52, 204, 57, 202, 63, 197, 65]),
      root: blend(ear.root, [190, 62]),
    },
    bubuChinMaskBox: blend(from.bubuChinMaskBox, [98, 150, 76, 24]),
    yierChinMaskBox: undefined,
    yierCollarPath: WORK_EXACT_FRAMES[1].yierCollarPath,
    bubuLeftBlush: blend(from.bubuLeftBlush, [74, 147, 14, 14, 0]),
    yierLeftBlush: blend(from.yierLeftBlush, [74, 147, 14, 14, 0]),
    bubuRightBlush: blend(from.bubuRightBlush, [171, 147, 14, 14, 0]),
    yierRightBlush: blend(from.yierRightBlush, [171, 147, 14, 14, 0]),
    leftEye: blend(from.leftEye, [95, 130, 6.7, 6.7]),
    rightEye: blend(from.rightEye, [149, 130, 6.7, 6.7]),
    leftBrow: [blend(from.leftBrow[0], [95, 115]), blend(from.leftBrow[1], [100, 117])],
    rightBrow: [blend(from.rightBrow[0], [144, 117]), blend(from.rightBrow[1], [149, 115])],
    mouth: blend(from.mouth, [122, 134]),
  };
}

// 每只爪子分别绕固定支点转动。先对齐两端腕部朝向，再在手臂自身坐标内过渡指尖和肘弯。
function armSwing(x: number, y: number, degrees: number, from: number[], to: number[], wrist = false) {
  const angle = degrees * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const local: number[] = [];
  for (let i = 0; i < to.length; i += 2) {
    // 敲键时藏在胸前的两段腕部曲线从掌缘展开。
    const j = Math.min(i, from.length - 2);
    const dx = from[j] - x, dy = from[j + 1] - y;
    local.push(x + c * dx - s * dy, y + s * dx + c * dy);
  }
  return (ctx: Ctx, amount: number) => {
    const rotation = (amount - 1) * angle;
    const cos = Math.cos(rotation), sin = Math.sin(rotation);
    const p: number[] = [];
    for (let i = 0; i < to.length; i += 2) {
      const u = mix(local[i], to[i], amount) - x;
      const v = mix(local[i + 1], to[i + 1], amount) - y;
      p.push(x + u * cos - v * sin, y + u * sin + v * cos);
    }
    if (wrist) {
      // 转腕时肩侧轮廓沿着下巴走，不随掌尖抬高。
      const gap = Math.max(0, mix(from[1], 165, amount) - p[1]);
      p[1] += gap;
      p[3] += gap * 0.64;
    }
    const path = new Path2D();
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 6) {
      path.bezierCurveTo(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]);
    }
    if (wrist) {
      // 腕根向身体内部补色，挡住抬爪离开脸颊时的下巴线。
      const fill = new Path2D(path);
      fill.lineTo(p[0], p[1] + 10);
      ctx.fill(fill);
    } else ctx.fill(path);
    ctx.stroke(path);
  };
}

// 远爪从屏幕后探出，食指托住下巴，拇指搭在脸颊下方。
const chinPaw = [
  87, 185, 88, 174, 97, 168, 103, 157,
  105, 152, 106, 151, 109, 151, 112, 151, 113, 154, 114, 156,
  120, 156, 127, 156, 127, 161, 127, 163, 126, 165, 123, 165,
  123, 171, 121, 175, 116, 175, 114, 175, 114, 183, 114, 188,
];
const chinFromKeys = armSwing(98, 194, 43, [
  70, 181, 69, 174, 67, 168, 69.2, 164.5,
  70, 161, 72, 159, 75, 158, 77, 157, 80, 157, 83, 157.7,
  87, 158.5, 90, 160, 93, 162, 94, 163, 95, 164, 96.5, 164.5,
], chinPaw);
// 一二抬高右爪时，另一只爪子大半藏在屏幕后。托腮结束后也循此弧线退回桌后。
const chinFromDesk = armSwing(98, 194, 53, [
  62, 187, 60, 180, 62, 174, 66, 171,
  68, 169, 70, 168, 73, 168, 76, 168, 79, 169, 81, 171,
  84, 174, 85, 177, 87, 180, 88, 182, 89, 184, 90, 185,
  91, 186, 92, 187, 93, 188, 94, 189, 95, 191, 96, 193,
], chinPaw);

// 镜像旧 think 的前臂。掌尖藏在托腮手腕后面，只露出腕边的短横线。
const tuckedPaw = [
  134, 172, 131, 172, 128, 172, 125, 172,
  120, 172, 110, 180.6, 112, 186.6, 114.4, 193.8, 122, 195.4, 131, 195.4,
];
// 将同一段掌缘平分成两段，保持两端姿势的轮廓，腕弯和指尖分别对齐。
function splitPalm([x, y, a, b, c, d, u, v, ...rest]: number[]) {
  return [
    x, y, (x + a) / 2, (y + b) / 2, (x + 2 * a + c) / 4, (y + 2 * b + d) / 4,
    (x + 3 * a + 3 * c + u) / 8, (y + 3 * b + 3 * d + v) / 8,
    (a + 2 * c + u) / 4, (b + 2 * d + v) / 4, (c + u) / 2, (d + v) / 2, u, v, ...rest,
  ];
}

const tuckFromKeys = armSwing(171, 168, -12, splitPalm([
  157, 165, 143.5, 160.8, 133.5, 169, 133.5, 177.2, 133.5, 186, 146, 188.5, 155.5, 181.8,
]), tuckedPaw, true);
const tuckFromLift = armSwing(171, 168, -69, splitPalm([
  171.8, 169.2, 170.5, 157.5, 165.5, 146, 154.5, 146, 142.2, 146, 142, 161, 148, 172,
]), tuckedPaw, true);

// 收手时从肩下直接垂到桌沿，下一拍从同一条轮廓开始转身。
export const loweredPaw = [
  161, 177, 160, 184, 164, 192, 173, 192,
  181, 192, 185, 186, 185, 179, 185, 171, 179, 163, 170, 157,
];
const lowered = splitPalm(loweredPaw);

// 掌尖沿四分之一椭圆垂下，肘部沿着身体外侧收圆，始终在桌沿后面。
function dropFromChest(ctx: Ctx, p: number): void {
  const across = mix(1 - Math.cos(p * Math.PI / 2), p, 0.35);
  const down = Math.sin(p * Math.PI / 2);
  const x = (i: number) => mix(tuckedPaw[i], lowered[i], across);
  const y = (i: number) => mix(tuckedPaw[i], lowered[i], down);
  const path = new Path2D();
  path.moveTo(x(0), y(1));
  path.bezierCurveTo(x(2), y(3), x(4), y(5), x(6), y(7));
  path.bezierCurveTo(x(8), y(9), x(10), y(11), x(12), y(13));
  const elbow = mix(197, lowered[18], down);
  const round = p * p;
  path.bezierCurveTo(x(14), mix(198, lowered[15], round), elbow, mix(212, lowered[17], round),
    elbow, mix(196, lowered[19], round));
  path.bezierCurveTo(mix(196, lowered[20], p), mix(181, lowered[21], p),
    mix(190, lowered[22], p), mix(166, lowered[23], p), mix(182, lowered[24], p), mix(151, lowered[25], p));
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 240, 197);
  ctx.clip();
  ctx.fill(path);
  ctx.stroke(path);
  ctx.restore();
}

function drawThought(ctx: Ctx, guest: Character, pose: Pose): void {
  const lifted = guest === '一二' && !pose.releasing;
  const from = WORK_EXACT_FRAMES[1];
  const spec = headAt(lifted ? WORK_EXACT_FRAMES[2] : from, pose.amount);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = workStroke;
  ctx.strokeStyle = ink;
  drawWorkChair(ctx, guest);
  ctx.fillStyle = colors[guest].fur;
  const side = lifted ? 79 : 67;
  const edge = new Path2D();
  edge.moveTo(mix(side, 82, pose.amount), 175);
  edge.quadraticCurveTo(mix(side + 1, 84, pose.amount), 161, mix(lifted ? 94 : 79, 92, pose.amount), 151);
  edge.lineTo(182, 151);
  if (!pose.releasing) edge.bezierCurveTo(190, 166, 196, 181, 197, 196);
  const torso = new Path2D(edge);
  if (pose.releasing) torso.lineTo(176, mix(196, 191, 1 - pose.brace));
  torso.lineTo(82, 196);
  ctx.fill(torso);
  ctx.stroke(edge);
  const [x, y] = spec.mouth;
  const open = smoothStep((pose.amount - 0.16) / 0.7);
  const height = mix(pose.releasing ? 0.6 : 1, 0.19, pose.amount);
  const collar = guest === '一二'
    ? new DOMMatrix().translate(120, 165).scale(0.72, height).translate(-120, -164)
    : undefined;
  if (pose.releasing) dropFromChest(ctx, 1 - pose.brace);
  drawWorkHead(ctx, guest, spec, workStroke, pose.blink, 1, collar, c => {
    if (!open) drawWorkSmile(c, spec.mouth);
    else drawTongueMouth(c, [x, y, 12.5], [x, y + 3.1 * open, 4.8, 3.6 * open], 0);
  }, pose.releasing ? 0 : 1 - pose.amount);
  const liftChin = guest === '一二' || pose.releasing ? chinFromDesk : chinFromKeys;
  if (!pose.releasing) {
    const tuckArm = lifted ? tuckFromLift : tuckFromKeys;
    tuckArm(ctx, pose.brace);
  }
  liftChin(ctx, pose.chin);
  drawExactKeyboardDeck(ctx, guest, from.laptop);
  ctx.beginPath();
  ctx.moveTo(102, 186.8);
  ctx.lineTo(176, 196.3);
  ctx.lineTo(176 + 12.5 * (pose.releasing ? pose.brace : 1), 197.2);
  ctx.stroke();
  drawLaptopFront(ctx, guest, from.laptop, from.mouseOffset);
}

export function drawEntranceThink(ctx: Ctx, guest: Character, ms: number): void {
  ctx.save();
  ctx.transform(workToScene.a, 0, 0, workToScene.d, workToScene.e, workToScene.f);
  drawThought(ctx, guest, reviewPoseAt(ms));
  ctx.restore();
}
