import {
  bearToScene, bubuHeadSegments, sideHeadSegments, collar, colors, drawBearScene, drawSceneChair, drawWorkstation, ink, outlineWidth,
  type Character, type PawMotion, type Workstation,
} from './bearScene';
import {
  appendRoundRect, bell, clamp, clipAboveKeyboard, mix, oval, plateau, scene, smoothStep,
} from './drawUtils';
import {
  SHOW_ENTRANCE_FRAMES, type EarSpec, type EyeSpec, type MouthSpec, type Pt, type ShowHeadData,
} from './entranceShowData';
import {
  drawEmergerMirroredWork, segmentsToHeadPaths, drawNearBubuEar, showNearEar, drawTongueMouth,
  HOST_GROUP_END_SCALE, HOST_GROUP_END_TX, HOST_GROUP_END_TY, WORK_CAMERA_SETTLE_MS, seatSpacing, drawRestingLaptop,
} from './entranceWork';
import { drawEntranceThink } from './entranceThink';
import { drawHighFive } from './entranceHighFive';
import { entranceMs, guestExitPoseAt, guestExitStartMs, highFiveStartMs, reviewMs, typingBeatMs } from './entranceMotion';
import { drawExitingBear, exitHoldUntil } from './exit';
import { keyForCode, keyPoint, type KeyPlacement } from './keyboard';

// 阶段一（0–3870ms）：逐帧还原 yier-show.gif / bubu-show.gif 头部轮廓、转头、耳朵、五官及钻出动态（无爱心与文字）。
// 左侧键鼠与角色一起拉远，640ms 后开始打字。右侧角色坐转椅滑到工位并打开笔记本，920ms 后进入 work 循环。
const firstFrameMs = 360;
const stepFrameMs = 90;
const showPhaseMs = firstFrameMs + (SHOW_ENTRANCE_FRAMES.length - 1) * stepFrameMs; // 3870ms
const settlePhaseMs = 640; // 拉远后双爪到达键盘
export { entranceMs };

// 将原 240 × 240 GIF 坐标通过刚体缩放对齐到 bearScene 坐姿头部：
// #00 在场人物头心 (124.5, 116.0) -> 对齐至 bearScene 待机头心 (121.5, 88.0)。
const gifScale = 0.928;
const gifToBear = new DOMMatrix()
  .translate(121.5, 88.0)
  .scale(gifScale)
  .translate(-124.5, -116.0);
const gifToScene = bearToScene.multiply(gifToBear);
const gifStroke = 3.5;

const chairPivot = bearToScene.transformPoint({ x: 131, y: 188 });

// 双人场景固定座位，选用靠近键盘中部的按键，避免长键盘上手臂横跨身体。
const HOST_NEAR_KEYS = ['KeyF', 'KeyG', 'KeyT', 'KeyF', 'KeyR', 'KeyG', 'KeyH'] as const;
const HOST_FAR_KEYS = ['KeyK', 'KeyL', 'KeyO', 'KeyP', 'KeyI', 'KeyK', 'KeyO'] as const;

function partnerOf(character: Character): Character {
  return character === '一二' ? '布布' : '一二';
}

function frameIndexAt(elapsedMs: number): number {
  const t = clamp(elapsedMs, 0, showPhaseMs - 1);
  if (t < firstFrameMs) return 0;
  return Math.min(SHOW_ENTRANCE_FRAMES.length - 1, 1 + Math.floor((t - firstFrameMs) / stepFrameMs));
}

// 钻出阶段按原 GIF 帧步进省电；进入整体左缩与右侧 work 过渡后恢复平滑渲染。
export function entranceHoldUntil(elapsedMs: number, review = false): number {
  const exitStart = guestExitStartMs + (review ? reviewMs : 0);
  if (elapsedMs >= exitStart) {
    const hold = exitHoldUntil(elapsedMs - exitStart);
    return hold ? exitStart + hold : 0;
  }
  if (elapsedMs < 0 || elapsedMs >= showPhaseMs) return 0;
  const index = frameIndexAt(elapsedMs);
  return index === 0 ? firstFrameMs : Math.min(showPhaseMs, firstFrameMs + index * stepFrameMs);
}

// 远耳在头后，保留头廓穿过耳根的分隔线。
function drawFarBubuEar(ctx: CanvasRenderingContext2D, ear: EarSpec, strokeW: number, returning: number): void {
  const [x, y, rx, ry, tilt] = ear;
  const border = mix(strokeW, 3 / gifScale, returning);
  ctx.save();
  ctx.fillStyle = ink;
  oval(ctx, x, y, rx, ry, tilt);
  ctx.fillStyle = colors.布布.fur;
  oval(ctx, x, y, rx - border, ry - border, tilt);
  ctx.fillStyle = ink;
  oval(ctx, x, y + mix(ear[6] ?? 0.6, 1 / gifScale, returning),
    mix(rx - 6.7, 9.5 / gifScale, returning), mix(ry - 6.7, 10 / gifScale, returning), tilt);
  ctx.restore();
}

function drawYierEar(ctx: CanvasRenderingContext2D, ear: EarSpec): void {
  const [x, y, rx, ry, tilt] = ear;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.fillStyle = ink;
  oval(ctx, 0, 0, rx, ry);
  ctx.restore();
}

function drawEyeSpec(ctx: CanvasRenderingContext2D, eye: EyeSpec): void {
  ctx.save();
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (eye.k === 'oval') {
    const [x, y, rx, ry] = eye.p;
    oval(ctx, x, y, rx, ry);
  } else if (eye.k === 'blink') {
    const [x, y, rx, ry] = eye.p;
    ctx.beginPath();
    appendRoundRect(ctx, x - rx, y - ry, rx * 2, ry * 2, ry);
    ctx.fill();
  } else {
    const [x0, y0, cx, cy, x1, y1] = eye.p;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSmileMouth(ctx: CanvasRenderingContext2D, mouth: MouthSpec, rotRad: number): void {
  const [x, y, w] = mouth;
  const hw = w * 0.5;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotRad);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-hw, -1.2);
  ctx.bezierCurveTo(-hw * 0.82, 2.7, -hw * 0.24, 2.7, 0, -1.0);
  ctx.bezierCurveTo(hw * 0.24, 2.7, hw * 0.82, 2.7, hw, -1.2);
  ctx.stroke();
  ctx.restore();
}

function drawSimpleTorsoGif(
  ctx: CanvasRenderingContext2D,
  character: Character,
  head: ShowHeadData,
  collarOpacity: number,
): Path2D {
  const { cx, cy } = head;
  const { fur } = colors[character];
  const m = new DOMMatrix()
    .translate(cx, cy)
    .scale(1.06, 1.04)
    .translate(-121.5, -88);

  const rawTorso = new Path2D();
  // 肩线一直延伸到下巴里面，避免裁剪布布的下颌时留下细缝。
  rawTorso.moveTo(79, 134);
  rawTorso.bezierCurveTo(69, 148, 68, 178, 72, 206);
  rawTorso.lineTo(172, 206);
  rawTorso.bezierCurveTo(176, 178, 174, 148, 164, 134);
  rawTorso.closePath();

  const torsoInGif = new Path2D();
  torsoInGif.addPath(rawTorso, m);

  ctx.save();
  ctx.fillStyle = fur;
  ctx.strokeStyle = ink;
  ctx.lineWidth = gifStroke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fill(torsoInGif);
  ctx.stroke(torsoInGif);

  if (character === '一二' && collarOpacity > 0) {
    ctx.save();
    ctx.globalAlpha *= collarOpacity;
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.fillStyle = ink;
    // 领结上沿藏在下巴描边下方。
    const chinY = (head.segs[7][5] - m.f) / m.d;
    ctx.translate(0, Math.min(0, chinY - 152));
    ctx.fill(collar);
    ctx.restore();
  }
  ctx.restore();

  return torsoInGif;
}

function eyeCenterOf(eye: EyeSpec | null): Pt | null {
  if (!eye) return null;
  if (eye.k === 'arc') return [(eye.p[0] + eye.p[4]) * 0.5, (eye.p[1] + eye.p[5]) * 0.5];
  return [eye.p[0], eye.p[1]];
}

function drawExactShowHead(
  ctx: CanvasRenderingContext2D,
  character: Character,
  head: ShowHeadData,
  torsoInGif: Path2D | null,
  strokeW = gifStroke,
  returning = 0,
): void {
  const isBubu = character === '布布';
  const { fur, blush } = colors[character];
  const paths = segmentsToHeadPaths(head.segs);
  const ears = isBubu ? head.bEars : head.yEars;

  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (ears) {
    for (const ear of ears) {
      if (ear[5]) continue;
      if (isBubu) drawFarBubuEar(ctx, ear, strokeW, returning);
      else drawYierEar(ctx, ear);
    }
  }

  // 头部填色 + 腮红
  ctx.fillStyle = fur;
  ctx.fill(paths.outline);

  ctx.save();
  ctx.clip(paths.outline);
  ctx.fillStyle = blush;
  if (head.lb) oval(ctx, head.lb[0], head.lb[1], head.lb[2], head.lb[3]);
  if (head.rb) oval(ctx, head.rb[0], head.rb[1], head.rb[2], head.rb[3]);
  ctx.restore();

  if (isBubu) {
    ctx.save();
    // 转头时耳根分隔线逐渐退到耳廓内沿，与常规坐姿的描边裁剪衔接。
    if (returning > 0 && ears) {
      const [x, y, rx, ry, tilt] = ears[1];
      const clip = new Path2D();
      clip.rect(-60, -60, 380, 380);
      const ear = new Path2D();
      ear.ellipse(x, y, rx - 3 / gifScale, ry - 3 / gifScale, tilt, 0, 2 * Math.PI);
      ctx.save();
      ctx.clip(ear);
      ctx.globalAlpha *= 1 - smoothStep(returning);
      ctx.stroke(paths.cheeks);
      ctx.restore();
      clip.addPath(ear);
      ctx.clip(clip, 'evenodd');
    }
    ctx.stroke(paths.cheeks);

    // show 中下巴整段可见，转回坐姿时再淡去与躯干重叠的部分。
    if (torsoInGif && returning > 0) {
      ctx.save();
      ctx.clip(torsoInGif);
      ctx.globalAlpha *= 1 - returning;
      ctx.stroke(paths.chin);
      ctx.restore();
      const outside = new Path2D();
      outside.rect(-60, -60, 380, 380);
      outside.addPath(torsoInGif);
      ctx.clip(outside, 'evenodd');
    }
    ctx.stroke(paths.chin);
    ctx.restore();
  } else {
    ctx.stroke(paths.outline);
  }
  if (ears) {
    for (const ear of ears) {
      if (!ear[5]) continue;
      if (isBubu) drawNearBubuEar(ctx, showNearEar(ear, !!torsoInGif), strokeW);
      else drawYierEar(ctx, ear);
    }
  }

  // 一二回正时，近耳从头廓外沿逐渐转到脸前。
  if (!isBubu && ears && returning > 0) {
    const [x, y, rx, ry, tilt] = ears[1];
    const front = smoothStep((returning - 0.2) / 0.8);
    drawYierEar(ctx, [x + rx * 0.5 * (1 - front), y - ry * 0.75 * (1 - front),
      rx * front, ry * front, tilt, true]);
  }

  // 眼睛与嘴巴
  if (head.le) drawEyeSpec(ctx, head.le);
  if (head.re) drawEyeSpec(ctx, head.re);

  const lc = eyeCenterOf(head.le);
  const rc = eyeCenterOf(head.re);
  const mouthRot = lc && rc ? clamp(Math.atan2(rc[1] - lc[1], rc[0] - lc[0]), -0.22, 0.22) : 0;

  if (head.m && head.t) {
    drawTongueMouth(ctx, head.m, head.t, mouthRot);
  } else if (head.m) {
    drawSmileMouth(ctx, head.m, mouthRot);
  }

  ctx.restore();
}

// 计算阶段二/三左侧在场人物在自身键鼠上的轻快敲键动作（局部坐标系完全等同常规 600 × 500 场景）
function buildHostShrunkSceneTyping(
  host: Character,
  workstation: Workstation,
  settleP: number,
  typingMs: number,
): {
  leftPaw: PawMotion | null;
  rightPaw: PawMotion | null;
  workstation: Workstation;
  gaze: { x: number; y: number } | undefined;
} {
  const { keyboardLayout: layout, devicesFacePet: reverse } = workstation;
  const pawReach = smoothStep((settleP - 0.73) / 0.27);

  if (pawReach <= 0.01) {
    return {
      leftPaw: null,
      rightPaw: null,
      workstation,
      gaze: undefined,
    };
  }

  const pressed = new Map<KeyPlacement, number>(workstation.pressDepths);
  const isBubu = host === '布布';

  const samplePaw = (isLeft: boolean): PawMotion => {
    const codes: readonly string[] = isLeft !== reverse ? HOST_NEAR_KEYS : HOST_FAR_KEYS;
    const offset = isLeft !== isBubu ? 0 : typingBeatMs / 2;
    const active = Math.max(0, typingMs - offset);
    const step = Math.floor(active / typingBeatMs);
    const phase = active - step * typingBeatMs - 110;
    const currKey = keyForCode(codes[step % codes.length], layout) ?? keyForCode('KeyF', layout)!;
    const depth = typingMs > 0 ? bell(phase, -36, 0, 68) * pawReach : 0;
    const strike = typingMs > 0 ? plateau(phase, -108, -36, 68, 136) : 0;
    const aim = keyPoint(currKey, depth, reverse, layout);

    if (typingMs > 0 && step > 0 && phase < -36) {
      const prevKey = keyForCode(codes[(step - 1) % codes.length], layout) ?? currKey;
      const from = keyPoint(prevKey, 0, reverse, layout);
      const travel = smoothStep((phase + 110) / 74);
      aim.x = mix(from.x, aim.x, travel);
      aim.y = mix(from.y, aim.y, travel);
    }
    if (depth > 0.01) {
      pressed.set(currKey, Math.max(pressed.get(currKey) ?? 0, depth));
    }
    return {
      aim,
      swing: pawReach * (0.78 + 0.22 * strike),
      pressDepth: depth,
    };
  };

  const leftPaw = samplePaw(true);
  const rightPaw = samplePaw(false);
  const gaze = {
    x: pawReach * (6 + 3.5 * Math.sin(typingMs / 160)),
    y: pawReach * 3.5,
  };

  return {
    leftPaw,
    rightPaw,
    workstation: { ...workstation, pressDepths: pressed },
    gaze,
  };
}

// 用最后一帧露出的五官向常规坐姿回正。被前景挡住的右眼、嘴和腮红从一开始就画在后面。
function drawReturningHost(ctx: CanvasRenderingContext2D, host: Character, p: number): void {
  const h = SHOW_ENTRANCE_FRAMES[SHOW_ENTRANCE_FRAMES.length - 1].host;
  const dx = h.cx - SHOW_ENTRANCE_FRAMES[0].host.cx;
  const dy = h.cy - SHOW_ENTRANCE_FRAMES[0].host.cy;
  drawSceneChair(ctx, host, {
    camera: new DOMMatrix().translate(dx * gifScale * 1.1 * (1 - p), dy * gifScale * 0.7 * (1 - p)),
  });
  const bubu = host === '布布';
  const target = bubu ? bubuHeadSegments : sideHeadSegments;
  const inverse = gifToBear.inverse();
  const x = (v: number) => v * inverse.a + inverse.e;
  const y = (v: number) => v * inverse.d + inverse.f;
  const size = (v: number) => v / gifScale;
  const ears = bubu ? h.bEars! : h.yEars!;
  const ear = (index: 0 | 1, ex: number, ey: number, rx: number, ry: number, tilt: number): EarSpec => {
    const e = ears[index];
    return [mix(e[0], x(ex), p), mix(e[1], y(ey), p), mix(e[2], size(rx), p), mix(e[3], size(ry), p),
      mix(e[4], tilt, p), false];
  };
  const pair = [ear(0, bubu ? 66 : 67, bubu ? 40 : 41, bubu ? 16 : 15.2, bubu ? 16.5 : 15.8, -0.32),
    ear(1, 173, 40, bubu ? 16 : 16.6, bubu ? 16.5 : 16.1, 0.35)] as const;
  const cx = mix(h.cx, x(121.5), p);
  const cy = mix(h.cy, y(88), p);
  const eye = h.le!.p;
  const gaze = smoothStep((p - 0.38) / 0.62);
  const head: ShowHeadData = {
    ...h, cx, cy, bEars: pair, yEars: pair,
    segs: h.segs.map((seg, i) => seg.map((v, j) => mix(v, (j % 2 ? y : x)(target[i][j]), p))),
    le: { k: 'oval', p: [mix(eye[0], x(84.5), gaze), mix(eye[1], y(108.5), gaze), mix(eye[2], size(6.9), p), mix(eye[3], size(7.2), p)] },
    re: { k: 'oval', p: [cx + size(16), cy + size(21.5), size(7.1), size(7.2)] },
    m: [cx - size(10.5), cy + size(26.5), size(16)],
    lb: [mix(h.lb![0], x(56.5), p), mix(h.lb![1], y(128), p), mix(h.lb![2], size(14.2), p), mix(h.lb![3], size(14.8), p)],
    rb: [cx + size(34), cy + size(42.5), size(14.7), size(14.6)],
  };
  ctx.save();
  clipAboveKeyboard(ctx, -0.5);
  ctx.transform(gifToScene.a, 0, 0, gifToScene.d, gifToScene.e, gifToScene.f);
  const torso = drawSimpleTorsoGif(ctx, host, head, p);
  drawExactShowHead(ctx, host, head, torso, mix(gifStroke, size(outlineWidth), p), p);
  ctx.restore();
}

// 双人镜头围绕左侧整组工位缩放，收尾时沿原来的路径回到待机。
function applyHostCamera(ctx: CanvasRenderingContext2D, amount: number): void {
  const scale = mix(1, HOST_GROUP_END_SCALE, amount);
  ctx.translate(HOST_GROUP_END_TX * amount, HOST_GROUP_END_TY * amount);
  ctx.scale(scale, scale);
}

function drawGuestExit(
  ctx: CanvasRenderingContext2D, host: Character, guest: Character, workstation: Workstation, ms: number,
): void {
  const { motion, visible, slide, zoom } = guestExitPoseAt(ms);
  const { brace, tremble, kick } = motion;
  ctx.save();
  applyHostCamera(ctx, 1 - zoom);
  drawBearScene(ctx, null, null, workstation, host, 'left', { x: 0, y: 0, amount: 0 }, null);
  ctx.restore();

  // 保留右侧的笔记本和鼠标，只复用下班时的人物、椅子和蹬桌节拍。
  if (zoom === 1) return;
  if (visible) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, 393);
    ctx.clip();
    // 缩小后的原画右边界在画布内，蹬出后继续向右滑行，避免半张脸停在画面中间。
    ctx.translate(seatSpacing + slide, 0);
    applyHostCamera(ctx, 1);
    drawExitingBear(ctx, motion, guest, workstation, 'desk');
    ctx.restore();
  }

  ctx.save();
  // 笔记本和左侧键盘使用同一个镜头，右工位随拉近移出画幅。
  applyHostCamera(ctx, 1 - zoom);
  ctx.scale(1 / HOST_GROUP_END_SCALE, 1 / HOST_GROUP_END_SCALE);
  ctx.translate(-HOST_GROUP_END_TX + 52 * zoom, -HOST_GROUP_END_TY);
  ctx.translate(414 - 7 * kick - brace + tremble, 391 + 10 * kick + brace + 0.4 * tremble);
  ctx.rotate(-0.055 * kick);
  ctx.translate(-414, -391);
  drawRestingLaptop(ctx, guest, 'deck');
  drawRestingLaptop(ctx, guest, 'screen');
  ctx.restore();
}

export function drawEntrance(
  ctx: CanvasRenderingContext2D,
  elapsedMs: number,
  host: Character,
  workstation: Workstation,
  review = false,
): void {
  const extra = review ? reviewMs : 0;
  const t = clamp(elapsedMs, 0, entranceMs + extra);
  // 当前选中的角色留在左边，钻出并在击掌后离开的是同伴。
  const guest = partnerOf(host);
  if (t >= guestExitStartMs + extra) {
    drawGuestExit(ctx, host, guest, workstation, t - guestExitStartMs - extra);
    return;
  }

  // === 阶段一（0–3870ms）：逐帧还原 show.gif 头部动态与钻出动作（无爱心与文字） ===
  if (t < showPhaseMs) {
    const f = frameIndexAt(t);
    const frameData = SHOW_ENTRANCE_FRAMES[f];

    const chairDx = (frameData.host.cx - SHOW_ENTRANCE_FRAMES[0].host.cx) * gifScale * 0.55;
    const chairDy = (frameData.host.cy - SHOW_ENTRANCE_FRAMES[0].host.cy) * gifScale * 0.35;
    const chairCamera = (Math.abs(chairDx) > 0.05 || Math.abs(chairDy) > 0.05)
      ? new DOMMatrix()
        .translate(chairPivot.x + chairDx * 2, chairPivot.y + chairDy * 2)
        .translate(-chairPivot.x, -chairPivot.y)
      : undefined;
    drawSceneChair(ctx, host, chairCamera ? { camera: chairCamera } : undefined);

    ctx.save();
    clipAboveKeyboard(ctx, -0.5);
    ctx.transform(
      gifToScene.a, gifToScene.b, gifToScene.c,
      gifToScene.d, gifToScene.e, gifToScene.f,
    );

    const h = frameData.host;
    const torso = drawSimpleTorsoGif(ctx, host, h, f < 10 ? 1 : 0);
    drawExactShowHead(ctx, host, h, torso);

    if (frameData.emerger) {
      drawExactShowHead(ctx, guest, frameData.emerger, null);
    }
    ctx.restore();

    drawWorkstation(ctx, workstation, host);
    return;
  }

  if (t >= highFiveStartMs + extra) {
    const lastBeat = buildHostShrunkSceneTyping(host, workstation, 1, highFiveStartMs + extra - showPhaseMs - settlePhaseMs);
    drawHighFive(ctx, host, guest, workstation, t - highFiveStartMs - extra, lastBeat, review);
    return;
  }

  // === 阶段二 & 三（3870–6600ms）：
  // 1) 统一镜头拉远：在场人物与转椅、键鼠作为单一刚体整体向左侧缩小（人物与键鼠相对位置 100% 不变）；
  // 2) 钻出人物坐转椅从原键盘后方滑向右侧工位，掀开闭合笔记本进入反转 work 动作。 ===
  const afterShowMs = t - showPhaseMs;
  const settleP = smoothStep(afterShowMs / settlePhaseMs);
  const hostTypingMs = Math.max(0, afterShowMs - settlePhaseMs);

  const cameraP = smoothStep(afterShowMs / WORK_CAMERA_SETTLE_MS);
  const hostScene = buildHostShrunkSceneTyping(host, workstation, settleP, hostTypingMs);
  // 转椅滑出键盘范围后，左侧角色再伸手敲键。
  const returnMs = 420;
  const splitHostKeyboard = afterShowMs < returnMs;

  ctx.save();
  applyHostCamera(ctx, cameraP);
  if (splitHostKeyboard) {
    drawReturningHost(ctx, host, smoothStep(afterShowMs / returnMs));
  } else {
    drawBearScene(ctx, hostScene.leftPaw, hostScene.rightPaw, hostScene.workstation, host, 'left',
      { x: 0, y: 0, amount: 0 }, null, undefined, 1, null, false, hostScene.gaze);
  }
  ctx.restore();

  if (review && t >= highFiveStartMs) {
    drawEntranceThink(ctx, guest, t - highFiveStartMs);
    return;
  }
  const last = SHOW_ENTRANCE_FRAMES[SHOW_ENTRANCE_FRAMES.length - 1];
  drawEmergerMirroredWork(ctx, guest, last.emerger!, gifToScene, afterShowMs);

  if (splitHostKeyboard) {
    ctx.save();
    applyHostCamera(ctx, cameraP);
    drawWorkstation(ctx, hostScene.workstation, host);
    ctx.restore();
  }
}
