import type { AiMotion } from './aiMotion';
import type { PawMotion, Workstation } from './bearScene';
import { bell, clamp, mix, oval, plateau, smoothStep } from './drawUtils';
import { keyForCode, keyPoint, typingShiftFor, type KeyPlacement } from './keyboard';

// A separate, frame-local key map. Never call the input handlers, add a held
// key, or change the real workstation (including projections and key counts).
const nearKeys = ['KeyD', 'KeyF', 'KeyR', 'KeyS', 'KeyE', 'KeyD'];
const farKeys = ['KeyJ', 'KeyI', 'KeyK', 'KeyU', 'KeyJ', 'KeyL'];

export function typingGesture(motion: AiMotion, desk: Workstation) {
  const { keyboardLayout: layout, devicesFacePet: reverse } = desk;
  const pressed = new Map<KeyPlacement, number>();
  function paw(left: boolean): PawMotion {
    const keys = left !== reverse ? nearKeys : farKeys;
    // The paws alternate in two phrases, lifting clear before changing keys.
    const start = 370 + (left !== motion.bubu ? 0 : 142);
    const elapsed = motion.t - start;
    const step = clamp(Math.floor((elapsed + 142) / 284), 0, keys.length - 1);
    const phase = elapsed - step * 284;
    const key = keyForCode(keys[step], layout)!;
    const depth = bell(phase, -34, 0, 62);
    const strike = plateau(phase, -112, -34, 62, 132);
    const aim = keyPoint(key, depth, reverse, layout);
    if (step && phase < -35) {
      const from = keyPoint(keyForCode(keys[step - 1], layout)!, 0, reverse, layout);
      const travel = smoothStep((phase + 142) / 107);
      aim.x = mix(from.x, aim.x, travel);
      aim.y = mix(from.y, aim.y, travel);
    }
    if (depth > 0) pressed.set(key, depth);
    return { aim, swing: motion.amount * (.76 + .24 * strike), pressDepth: depth };
  }
  return {
    left: paw(true), right: paw(false),
    workstation: { ...desk, pressDepths: pressed },
    shift: typingShiftFor(layout, reverse) * motion.amount,
  };
}

export function drawAiEyes(ctx: CanvasRenderingContext2D, pose: AiMotion): void {
  const { kind, amount, blink } = pose;
  const happy = kind === 'aiCelebrate';
  const upset = kind === 'aiFrustrated';
  const calling = kind === 'aiRaise';
  const change = smoothStep((amount - .23) / .55);
  for (const side of [-1, 1]) {
    const x = 111 + side * 26.5;
    const y = 109 + side * .5;
    if (happy || upset) {
      if (change < 1) oval(ctx, x, y, 7 * (1 - change), 7.2 * (1 - change));
      if (change > 0) {
        ctx.lineWidth = 4.3 * change;
        ctx.beginPath();
        if (happy) {
          ctx.moveTo(x - 7 * change, y + 1);
          ctx.quadraticCurveTo(x, y - 12 * change, x + 7 * change, y + 1);
        } else {
          ctx.moveTo(x + side * 6 * change, y - 5 * change);
          ctx.lineTo(x - side * 5 * change, y);
          ctx.lineTo(x + side * 6 * change, y + 5 * change);
        }
        ctx.stroke();
      }
    } else {
      const focus = kind === 'aiType' ? .08 * amount : 0;
      oval(ctx, x, y, 7 + (calling ? .7 * change : 0), 7.2 * (1 - focus) * (1 - .84 * blink));
      if (kind === 'aiThink' && side === (pose.bubu ? 1 : -1) && change > 0) {
        ctx.save();
        ctx.lineWidth = 2.6;
        ctx.globalAlpha *= change;
        ctx.beginPath();
        ctx.moveTo(x - 6, y - 14);
        ctx.quadraticCurveTo(x, y - 20, x + 6, y - 14);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

export function drawAiMouth(ctx: CanvasRenderingContext2D, pose: AiMotion, smile: Path2D) {
  const change = smoothStep((pose.amount - .23) / .55);
  ctx.lineWidth = 2.9;
  if (pose.kind === 'aiThink' || pose.kind === 'aiType' || change < .01) {
    ctx.stroke(smile);
    return;
  }
  ctx.save();
  ctx.globalAlpha *= 1 - change;
  ctx.stroke(smile);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha *= change;
  if (pose.kind === 'aiCelebrate') {
    ctx.beginPath();
    ctx.moveTo(102, 112);
    ctx.quadraticCurveTo(107, 115, 111, 111);
    ctx.quadraticCurveTo(115, 115, 120, 112);
    ctx.bezierCurveTo(118, 131, 104, 131, 102, 112);
    ctx.fillStyle = '#f39b90';
    ctx.fill();
    ctx.stroke();
  } else if (pose.kind === 'aiRaise') {
    ctx.fillStyle = '#ffb4a5';
    oval(ctx, 111, 116, 4.6, 4.7 + 2 * pose.beat);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(104, 119);
    ctx.quadraticCurveTo(111, 107, 118, 119);
    ctx.stroke();
    ctx.translate(85, 115 + 11 * smoothStep((pose.t - 570) / 950));
    ctx.scale(1, .6 + .4 * smoothStep((pose.t - 390) / 330));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-13, 17, 13, 17, 0, 0);
    ctx.fillStyle = '#aedef7';
    ctx.fill();
    ctx.strokeStyle = '#5586ae';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    oval(ctx, -1, 7, 1.1, 1.6);
  }
  ctx.restore();
}

// Reach in a curved arc from behind the keyboard. Cheek contacts are in
// head-local coordinates so the paws stay planted through tilts and nods.
export function drawAiArms(
  ctx: CanvasRenderingContext2D, state: AiMotion, head: DOMMatrix, fur: string, overEar: boolean,
) {
  const { amount, kind, bubu, beat, t } = state;
  if (!amount || kind === 'aiType') return;
  for (const side of [-1, 1]) {
    if (kind === 'aiRaise' && (side > 0) !== bubu) continue;
    const rootX = 121 + side * 39;
    let x: number, y: number;
    if (kind === 'aiThink' || kind === 'aiFrustrated') {
      const thinking = kind === 'aiThink';
      const target = head.transformPoint({
        x: thinking ? 120 + side * (bubu ? 27 : 37) : 122 + side * (overEar ? 56 : 62),
        y: thinking ? (bubu ? 137 - side * 5 : 128) : (overEar ? 98 : 88) + side * 2 * beat,
      });
      x = target.x;
      y = target.y;
      if (thinking && !bubu && side > 0) {
        x = 141;
        y = 159;
      }
    } else if (kind === 'aiRaise') {
      x = 122 + side * (88 + 13 * beat);
      y = 101 - 10 * beat - 6 * bell(t, 210, 350, 540);
    } else {
      x = 122 + side * (78 + 10 * beat);
      y = 128 - 34 * beat;
    }
    const arc = Math.sin(Math.PI * amount);
    // Draw a round paw at the end of a bent forearm. The open base stays
    // below the back of the keyboard, even at the peak of the jump.
    const px = mix(rootX, x, amount) + side * 11 * arc;
    const py = mix(185, y, amount);
    const r = 12.8 + 1.5 * amount;
    const spread = Math.max(0, side * (px - rootX));
    const bow = Math.min(10, spread * .18 + 3 * amount);
    const wrist = Math.max(2, (190 - py) * .35);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(side, 1);
    const elbow = (rootX - px) * side;
    ctx.beginPath();
    ctx.moveTo(elbow - r, 201 - py);
    ctx.bezierCurveTo(elbow - r, 159 - py + wrist, -r, wrist, -r, 0);
    ctx.arc(0, 0, r, Math.PI, Math.PI * 2);
    ctx.bezierCurveTo(r, wrist, elbow + r + bow, 163 - py + wrist, elbow + r, 201 - py);
    ctx.fillStyle = fur;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
