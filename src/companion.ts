import { colors, drawBearScene, scene, type Character, type HeadRubMotion, type PawMotion, type Workstation } from './bearScene';
import { mouseHome } from './mouse';
import { aKey, type KeyPlacement } from './keyboard';

export type CompanionState = 'idle' | 'typing' | 'playing';

const emptyDepths = new Map<KeyPlacement, number>();
const typingDepths = new Map<KeyPlacement, number>([[aKey, 0.55]]);

function typingPaws(devicesFacePet: boolean): { left: PawMotion | null; right: PawMotion | null } {
  const left: PawMotion = {
    aim: { x: scene.width * 0.42, y: scene.height * 0.62 },
    swing: 0.82,
    pressDepth: 0.45,
  };
  const right: PawMotion = {
    aim: { x: scene.width * 0.58, y: scene.height * 0.62 },
    swing: 0.78,
    pressDepth: 0.4,
  };
  return devicesFacePet ? { left: right, right: left } : { left, right };
}

/** Draw the remote partner smaller, behind and to the side of the local desk. */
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
  const paws = state === 'typing' ? typingPaws(false) : { left: null, right: null };

  ctx.save();
  ctx.globalAlpha = 0.78;
  // Sit the guest behind the far edge of the keyboard, slightly to the right.
  ctx.translate(scene.width * 0.55, scene.height * 0.02);
  ctx.scale(0.46, 0.46);
  ctx.translate(-scene.width * 0.55, 0);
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
    state === 'idle' ? 0.55 : 0.85,
  );
  // Soft label so the silhouette is readable as the partner.
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = colors[character].fur;
  ctx.strokeStyle = '#48241c';
  ctx.lineWidth = 1.2;
  const tagX = scene.width * 0.78;
  const tagY = scene.height * 0.18;
  ctx.beginPath();
  ctx.roundRect(tagX - 28, tagY - 10, 56, 18, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#48241c';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(state === 'typing' ? '打字中' : state === 'playing' ? '在玩' : '停手', tagX, tagY);
  ctx.restore();
}
