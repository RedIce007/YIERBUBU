import { easeOutBack, fillRoundRect, oval, smoothStep } from './drawUtils';

const names = ['signalThink', 'signalType', 'signalWave', 'signalCheer', 'signalOops'] as const;
type Reaction = typeof names[number];
type Context = CanvasRenderingContext2D;
const ink = '#443038';
const shell = '#fff2d7';
const mint = '#99f4cf';
const coral = '#ff826d';
const duration = 2400;

export function isReaction(value: unknown): value is Reaction {
  return typeof value === 'string' && names.some(name => name === value);
}

function line(ctx: Context, x: number, y: number, endX: number, endY: number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
}

function hand(ctx: Context, side: number, x: number, y: number) {
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  line(ctx, side * 36, 15, x, y);
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#edb37b';
  line(ctx, side * 36, 15, x, y);
  ctx.strokeStyle = ink;
  ctx.fillStyle = shell;
  oval(ctx, x, y, 10, 11, side * 0.4);
  ctx.stroke();
}

function effects(ctx: Context, kind: Reaction, t: number) {
  ctx.lineWidth = 4;
  if (kind === 'signalThink') {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ink;
      oval(ctx, 14 + 15 * i, -48 - 6 * Math.max(0, Math.sin(t * 7 - i)), 5, 5);
    }
  } else if (kind === 'signalWave') {
    ctx.save();
    ctx.translate(49, -50);
    ctx.rotate(0.18 * Math.sin(t * 10));
    ctx.fillStyle = coral;
    fillRoundRect(ctx, -6, -16, 12, 22, 6);
    ctx.stroke();
    oval(ctx, 0, 16, 5, 5);
    ctx.stroke();
    ctx.restore();
  } else if (kind === 'signalCheer') {
    for (let i = 0; i < 10; i++) {
      const phase = (t * 0.85 + i * 0.37) % 1;
      ctx.save();
      ctx.translate((i % 2 ? 1 : -1) * (25 + 46 * phase), -44 - 28 * Math.sin(Math.PI * phase) + 85 * phase);
      ctx.rotate(phase * 5);
      ctx.globalAlpha *= 1 - phase * phase;
      ctx.strokeStyle = [coral, '#4ebfae', '#ffc334'][i % 3];
      line(ctx, 0, -5, 0, 5);
      if (i % 3 === 0) line(ctx, -5, 0, 5, 0);
      ctx.restore();
    }
  } else if (kind === 'signalOops') {
    ctx.fillStyle = '#80d4f0';
    oval(ctx, 36, -40 + (t * 18) % 11, 6, 9, -0.35);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#ffbe76';
    fillRoundRect(ctx, -43, 29, 86, 18, 7);
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = i === Math.floor(t * 10) % 5 - 2 ? coral : shell;
      fillRoundRect(ctx, 15 * i - 6, 30, 12, 9, 3);
    }
  }
}

// A self-contained terminal sticker. It never drives the real keyboard, mutates
// the active character, or contributes a hit region to the transparent window.
export function drawReaction(ctx: Context, kind: Reaction, elapsedMs: number, reduced: boolean) {
  const t = reduced ? 0.54 : elapsedMs / 1000;
  const beat = Math.sin(t * 11);
  const enter = reduced ? 1 : easeOutBack(elapsedMs / 230);
  const exit = reduced ? 1 : smoothStep((duration - elapsedMs) / 180);
  ctx.save();
  ctx.translate(87, 109 + (kind === 'signalCheer' ? -14 * Math.abs(beat) : 3 * Math.sin(t * 5)));
  ctx.scale(enter * exit, enter * exit);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5;
  if (kind === 'signalThink') ctx.rotate(-0.14);
  if (kind === 'signalOops') ctx.rotate(0.07 * beat);
  ctx.fillStyle = '#e89f74';
  fillRoundRect(ctx, -42, -29, 84, 68, 16);
  ctx.stroke();
  ctx.fillStyle = shell;
  fillRoundRect(ctx, -42, -34, 84, 66, 16);
  ctx.stroke();
  ctx.fillStyle = '#344149';
  fillRoundRect(ctx, -33, -25, 66, 43, 11);
  ctx.stroke();
  ctx.fillStyle = coral;
  oval(ctx, 25, 25, 4, 3);
  ctx.strokeStyle = ctx.fillStyle = mint;
  for (const side of [-1, 1]) {
    const x = side * 15;
    if (kind === 'signalCheer') {
      line(ctx, x - 5, -5, x, -11);
      line(ctx, x, -11, x + 5, -5);
    } else if (kind === 'signalOops') {
      line(ctx, x - 5, -12, x + 5, -2);
      line(ctx, x - 5, -2, x + 5, -12);
    } else if (kind === 'signalType') {
      line(ctx, x - 5, -6 + side * 2, x + 5, -6 - side * 2);
    } else {
      oval(ctx, x + (kind === 'signalThink' ? 5 : 0), kind === 'signalThink' ? -11 : -6, 4, 6);
    }
  }
  ctx.beginPath();
  ctx.moveTo(-5, 4);
  ctx.quadraticCurveTo(0, kind === 'signalOops' ? -4 : kind === 'signalThink' ? 4 : 12, 5, 4);
  ctx.stroke();
  ctx.strokeStyle = ink;
  effects(ctx, kind, t);
  for (const side of [-1, 1]) {
    switch (kind) {
      case 'signalWave':
        hand(ctx, side, side > 0 ? 58 + 7 * beat : -47, side > 0 ? -8 + beat * 5 : 24);
        break;
      case 'signalCheer': hand(ctx, side, side * 56, -17 + 6 * beat); break;
      case 'signalOops': hand(ctx, side, side * 41, -6 + beat * 2); break;
      case 'signalType': hand(ctx, side, side * 23, 25 + side * 8 * Math.sin(t * 23)); break;
      case 'signalThink': hand(ctx, side, side > 0 ? 13 : -48, side > 0 ? 21 : 24); break;
    }
  }
  ctx.restore();
}

export class ReactionPlayer {
  private current?: { kind: Reaction; start: number };
  private timer?: number;

  constructor(private readonly render: () => void) {}

  play(kind: Reaction) {
    this.stop();
    this.current = { kind, start: performance.now() };
    this.render();
  }

  stop() {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.current = undefined;
  }

  paint(ctx: Context, transform: DOMMatrix, reduced: boolean, lowPower: boolean) {
    if (!this.current) return;
    const elapsed = performance.now() - this.current.start;
    if (elapsed >= duration) return this.stop();
    ctx.save();
    ctx.setTransform(transform);
    drawReaction(ctx, this.current.kind, elapsed, reduced);
    ctx.restore();
    // A keyboard/music frame already repainted the sticker. Postpone the fallback
    // wake-up instead of running a second redraw loop alongside it.
    window.clearTimeout(this.timer);
    const remaining = duration - elapsed;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      this.render();
    }, Math.ceil(reduced ? remaining : Math.min(remaining, lowPower ? 80 : 40)));
  }
}
