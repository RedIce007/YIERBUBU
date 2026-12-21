import { teamActions, type TeamPose } from './aiTeam';
import type { WornHeadphones } from './accessories';
import {
  bearToScene, colors, drawBearScene, drawSceneChair, drawWorkstation, ink,
  type Character, type Workstation,
} from './bearScene';
import { bell, clipAboveKeyboard, keyboardBackY, mix, oval, plateau, smoothStep } from './drawUtils';
import { keyForCode, keyPoint, type KeyPlacement } from './keyboard';

const rest = { x: 0, y: 0, amount: 0 };
const center = bearToScene.transformPoint({ x: 120, y: 150 }).x;
// Sample both ends of each deck. The same physical letter row can be far
// off centre on layouts with a number pad.
const narrowKeys = ['CapsLock', 'KeyF', 'Quote', 'ArrowUp'];
const compactKeys = ['CapsLock', 'KeyG', 'Quote', 'Numpad5'];
const wideKeys = ['KeyA', 'KeyH', 'Enter', 'Numpad5'];
const offsets = [0, 180, 90, 270];
type Point = { x: number; y: number };

// The host keeps its own chair, accessories and hit area. Both characters
// share the existing desk projection so the four paws land on the same keys
// as a real press, including when the keyboard is facing the other way.
export function drawTeamFrame(
  ctx: CanvasRenderingContext2D, desk: Workstation, host: Character, pose: TeamPose, worn: WornHeadphones,
) {
  const { kind, teamMs: t } = pose;
  const duration = teamActions[kind].durationMs;
  const amount = plateau(t, 0, 540, duration - 540, duration);
  if (!amount) {
    return drawBearScene(ctx, null, null, desk, host, 'left', rest, null, undefined,
      1, null, false, rest, rest, false, worn);
  }
  const guest = host === '一二' ? '布布' : '一二';
  const coding = kind === 'teamCode';
  const review = kind === 'teamReview';
  const contact = plateau(t, 720, 995, 1120, 1430);
  const recoil = bell(t, 1050, 1205, 1460);
  const jump = kind === 'teamHighFive' ? bell(t, 705, 1000, 1330) : 0;
  const examine = review ? plateau(t, 490, 815, 1590, 1995) : 0;
  const scan = examine * Math.sin((t - 680) / 243);
  const enter = plateau(t, 90, 555, duration - 555, duration - 90);
  const mixIn = plateau(t, 315, 620, duration - 620, duration - 315);
  const hostX = mix(center, review ? 202 : coding ? 182 : 154, amount);
  const guestX = mix(489, review ? 469 : coding ? 435 : 463, enter) - 10 * examine + 10 * scan;
  const hostSize = mix(1, review ? .84 : coding ? .755 : .70, amount);
  const guestSize = review ? .63 : coding ? .738 : .70;
  const hostY = 345 + (coding ? 3 * amount * Math.cos(t / 75) : 7 * examine - 18 * jump);
  const guestY = 354 + 265 * (1 - enter) - 20 * jump - 8 * examine
    + (coding ? 3 * Math.sin(t / 71) : 6 * scan);
  const keys = desk.keyboardLayout === '87' ? narrowKeys : desk.keyboardLayout === '98' ? compactKeys : wideKeys;

  const actor = (visitor: boolean) => {
    const x = visitor ? guestX : hostX;
    const y = visitor ? guestY : hostY;
    const size = visitor ? guestSize : hostSize;
    const angle = visitor
      ? -.08 * enter - .14 * examine + .045 * scan + .10 * jump
      : amount * (.026 + (coding ? Math.sin(t / 172) * .018 : .04 * examine - .05 * jump));
    ctx.save();
    clipAboveKeyboard(ctx, 3);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.translate(-center, -345);
    const character = visitor ? guest : host;
    if (!visitor || !review) drawSceneChair(ctx, character);
    const gaze = visitor ? { x: -4 - 6 * examine, y: 5 + 3 * examine }
      : { x: amount * (13 + 5 * jump + 3 * scan), y: amount * (4 - 7 * jump) };
    const hit = drawBearScene(ctx, null, null, desk, character, 'left', rest, null, undefined,
      1, null, true, gaze, rest, false, visitor ? null : worn);
    ctx.restore();
    return hit;
  };

  const visitorHead = enter ? actor(true) : undefined;
  const hit = actor(false);
  // Keep the lens on the visitor's near eye, even during the head tilt.
  const lens = review && visitorHead && mixIn
    ? ctx.getTransform().inverse().multiply(visitorHead.transform).transformPoint({ x: 82, y: 113 })
    : null;
  if (lens) {
    lens.y = mix(416, lens.y - 4 + 4 * scan, mixIn);
    lens.x += 6 * scan - 14;
  }
  const presses = new Map<KeyPlacement, number>();
  const hands: { character: Character; shoulder: Point; paw: Point; size: number }[] = [];
  for (let i = 0; i < 4 && mixIn; i++) {
    const visitor = i >= 2;
    const sign = i % 2 ? 1 : -1;
    if (review && i !== 2) continue;
    if (kind === 'teamHighFive' && i !== 1 && i !== 2) continue;
    const size = visitor ? guestSize : hostSize;
    const root = {
      x: (visitor ? guestX : hostX) + sign * (coding ? 70 : 98) * size,
      y: (visitor ? guestY : hostY) - (coding ? 18 : 24) * size,
    };
    let x: number, y: number;
    if (coding) {
      const key = keyForCode(keys[desk.devicesFacePet ? 3 - i : i], desk.keyboardLayout)!;
      const phase = (t - 730 - offsets[i] + 2160) % 360;
      const keyTime = phase > 180 ? phase - 360 : phase;
      const depth = bell(keyTime, -54, 0, 82) * mixIn;
      const point = keyPoint(key, depth, desk.devicesFacePet, desk.keyboardLayout);
      if (depth > 0) presses.set(key, depth);
      x = point.x;
      y = point.y - 18 - 23 * (1 - plateau(keyTime, -144, -54, 82, 164));
    } else if (lens) {
      x = lens.x - 29;
      y = lens.y + 49;
    } else {
      const pull = bell(t, 520, 680, 850);
      x = mix(root.x - sign * (18 * pull + 15 * recoil), 303 - sign * 23, contact);
      y = mix(279 + 11 * pull - 18 * recoil, 192, contact);
    }
    const paw = { x: mix(root.x, x, mixIn), y: mix(385, y, mixIn) };
    hands.push({ character: visitor ? guest : host, shoulder: root, paw, size });
  }

  drawWorkstation(ctx, { ...desk, pressDepths: presses }, host);
  if (!mixIn) return hit;
  ctx.save();
  if (!coding) clipAboveKeyboard(ctx);
  if (lens) {
    ctx.save();
    ctx.translate(lens.x, lens.y);
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-14, 25);
    ctx.lineTo(-34, 58);
    ctx.stroke();
    ctx.fillStyle = '#ccefff88';
    oval(ctx, 0, 0, 30, 30);
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 21, Math.PI * 1.08, Math.PI * 1.42);
    ctx.stroke();
    ctx.restore();
  }
  for (const { character, shoulder, paw, size } of hands) {
    ctx.save();
    const r = size * 27;
    if (coding) {
      // The paws emerge over the keyboard while it stays fixed.
      ctx.globalAlpha *= smoothStep(mixIn * 2);
      paw.y -= (1 - mixIn) * (385 - keyboardBackY(paw.x) - 3);
    }
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    const bend = kind === 'teamHighFive' ? (character === host ? 1 : -1) * (19 + 8 * contact) : 0;
    ctx.quadraticCurveTo(shoulder.x + bend, mix(shoulder.y, paw.y, .64), paw.x, paw.y);
    ctx.lineWidth = r * 2 + 11;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineWidth = r * 2;
    ctx.strokeStyle = colors[character].fur;
    ctx.stroke();
    ctx.restore();
  }
  if (jump && t >= 995) {
    const flash = bell(t, 995, 1060, 1270);
    ctx.strokeStyle = '#b7742d';
    ctx.lineWidth = 5 * flash;
    ctx.lineCap = 'round';
    ctx.globalAlpha *= flash;
    for (const tilt of [-.7, 0, .7]) {
      ctx.save();
      ctx.translate(303, 192);
      ctx.rotate(tilt);
      ctx.beginPath();
      ctx.moveTo(0, -35);
      ctx.lineTo(0, -35 - 17 * flash);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
  return hit;
}
