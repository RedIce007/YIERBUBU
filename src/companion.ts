import { colors, drawBearScene, scene, type Character, type HeadHitArea, type HeadRubMotion, type PawMotion, type Workstation } from './bearScene';
import { deskIdlePoseAt } from './idleActions';
import { mouseHomeFor } from './mouse';
import { defaultKeyboardLayout, keyForCode, keyPoint, type KeyPlacement } from './keyboard';

export type CompanionState = 'idle' | 'typing' | 'playing' | 'slacking' | 'sleeping';

const stateLabel: Record<CompanionState, string> = {
  idle: '停手',
  typing: '打字中',
  playing: '在玩',
  slacking: '摸鱼',
  sleeping: '睡觉',
};

let shownState: CompanionState = 'idle';
let stateStartedAt = 0;

/** Solo desk canvas width; pairing widens the scene for a neighbor desk. */
export const soloSceneWidth = 600;
export const pairedSceneWidth = 980;
/** Horizontal origin of the neighbor desk in paired scene coordinates. */
export const neighborDeskX = 400;

const emptyDepths = new Map<KeyPlacement, number>();
const typingDepths = new Map<KeyPlacement, number>();
const leftKeys = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyC'].flatMap(code => {
  const key = keyForCode(code);
  return key ? [key] : [];
});
const rightKeys = ['KeyJ', 'KeyK', 'KeyL', 'KeyH'].flatMap(code => {
  const key = keyForCode(code);
  return key ? [key] : [];
});

function wave(now: number, periodMs: number, phase = 0): number {
  return (Math.sin((now / periodMs) * Math.PI * 2 + phase) + 1) / 2;
}

function typingPaw(now: number, keys: KeyPlacement[], phase: number): PawMotion | null {
  if (keys.length === 0) return null;
  const beat = Math.floor(now / 180 + phase);
  const key = keys[beat % keys.length];
  const press = wave(now, 180, phase * Math.PI);
  const point = keyPoint(key, press);
  return {
    aim: { x: point.x, y: point.y },
    swing: 0.45 + 0.5 * press,
    pressDepth: press,
  };
}

function typingPose(now: number): { left: PawMotion | null; right: PawMotion | null } {
  typingDepths.clear();
  const left = typingPaw(now, leftKeys, 0);
  const right = typingPaw(now, rightKeys, 1);
  const beat = Math.floor(now / 180);
  const keys = beat % 2 === 0 ? leftKeys : rightKeys;
  const key = keys.length > 0 ? keys[beat % keys.length] : undefined;
  if (key) typingDepths.set(key, 0.35 + 0.65 * wave(now, 180, beat % 2 === 0 ? 0 : Math.PI));
  return { left, right };
}

/** Draw the remote partner at a neighboring desk to the right of the local one. */
export function drawCompanion(
  ctx: CanvasRenderingContext2D,
  character: Character,
  state: CompanionState,
  now = 0,
  touched: HeadRubMotion | null = null,
): HeadHitArea | null {
  if (state !== shownState) {
    shownState = state;
    stateStartedAt = now;
  }
  const elapsed = Math.max(0, now - stateStartedAt);
  const idlePose = state === 'sleeping'
    ? deskIdlePoseAt('sleep', elapsed, character)
    : state === 'slacking'
      ? deskIdlePoseAt('phone', elapsed, character)
      : null;
  const deskIdle = idlePose?.kind === 'phone' || idlePose?.kind === 'sleep' ? idlePose : null;
  const paws = touched || state !== 'typing' ? { left: null, right: null } : typingPose(now);
  const workstation: Workstation = {
    pressDepths: state === 'typing' ? typingDepths : emptyDepths,
    mouse: mouseHomeFor(),
    devicesFacePet: false,
    keyboardLayout: defaultKeyboardLayout,
  };
  const play = wave(now, 700);
  const rub: HeadRubMotion = touched
    ? { x: -touched.x, y: touched.y, amount: touched.amount }
    : state === 'playing'
    ? {
      x: Math.cos(now / 280) * 18,
      y: Math.sin(now / 280) * 12 - 6,
      amount: 0.45 + 0.5 * play,
    }
    : { x: 0, y: 0, amount: 0 };

  ctx.save();
  // Neighbor desk faces the local one: flip the whole workstation, then sit it closer.
  ctx.translate(neighborDeskX, 18);
  ctx.scale(0.88, 0.88);
  ctx.translate(soloSceneWidth, 0);
  ctx.scale(-1, 1);
  const head = drawBearScene(
    ctx,
    paws.left,
    paws.right,
    workstation,
    character,
    'left',
    rub,
    null,
    undefined,
    state === 'idle' ? 0.7 : 1,
    deskIdle,
    false,
    undefined,
    0,
    touched !== null,
  );
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = colors[character].fur;
  ctx.strokeStyle = '#48241c';
  ctx.lineWidth = 1.2;
  const tagX = neighborDeskX + soloSceneWidth * 0.44 * 0.88;
  const tagY = 78;
  ctx.beginPath();
  ctx.roundRect(tagX - 30, tagY - 10, 60, 18, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#48241c';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(touched ? '被摸' : stateLabel[state], tagX, tagY);
  ctx.restore();
  return head;
}

export function setPairSceneWidth(enabled: boolean): void {
  scene.width = enabled ? pairedSceneWidth : soloSceneWidth;
}
