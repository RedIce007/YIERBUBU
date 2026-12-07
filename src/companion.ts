import { colors, drawBearScene, scene, type Character, type HeadRubMotion, type PawMotion, type Workstation } from './bearScene';
import { mouseHome } from './mouse';
import { aKey, type KeyPlacement } from './keyboard';

export type CompanionState = 'idle' | 'typing' | 'playing';

/** Solo desk canvas width; pairing widens the scene for a neighbor desk. */
export const soloSceneWidth = 600;
export const pairedSceneWidth = 980;
/** Horizontal origin of the neighbor desk in paired scene coordinates. */
export const neighborDeskX = 520;

const emptyDepths = new Map<KeyPlacement, number>();
const typingDepths = new Map<KeyPlacement, number>([[aKey, 0.55]]);

function typingPaws(): { left: PawMotion | null; right: PawMotion | null } {
  return {
    left: {
      aim: { x: scene.width * 0.42, y: scene.height * 0.62 },
      swing: 0.82,
      pressDepth: 0.45,
    },
    right: {
      aim: { x: scene.width * 0.58, y: scene.height * 0.62 },
      swing: 0.78,
      pressDepth: 0.4,
    },
  };
}

/** Draw the remote partner at a neighboring desk to the right of the local one. */
export function drawCompanion(
  ctx: CanvasRenderingContext2D,
  character: Character,
  state: CompanionState,
): void {
  const workstation: Workstation = {
    pressDepths: state === 'typing' ? typingDepths : emptyDepths,
    mouse: mouseHome,
    devicesFacePet: false,
  };
  const rub: HeadRubMotion =
    state === 'playing' ? { x: 10, y: -14, amount: 0.7 } : { x: 0, y: 0, amount: 0 };
  const paws = state === 'typing' ? typingPaws() : { left: null, right: null };

  ctx.save();
  // Neighbor desk: same ground line, shifted right, slightly smaller so the local desk stays primary.
  ctx.translate(neighborDeskX, 18);
  ctx.scale(0.88, 0.88);
  drawBearScene(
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
  );
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = colors[character].fur;
  ctx.strokeStyle = '#48241c';
  ctx.lineWidth = 1.2;
  const tagX = neighborDeskX + 168;
  const tagY = 78;
  ctx.beginPath();
  ctx.roundRect(tagX - 30, tagY - 10, 60, 18, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#48241c';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(state === 'typing' ? '打字中' : state === 'playing' ? '在玩' : '停手', tagX, tagY);
  ctx.restore();
}

export function setPairSceneWidth(enabled: boolean): void {
  scene.width = enabled ? pairedSceneWidth : soloSceneWidth;
}
