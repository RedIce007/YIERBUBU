import { bell, plateau, smoothStep } from './drawUtils';
import type { Character } from './bearScene';
import { EARPODS_MODEL_ID, isBeihaiBearColor, type WornHeadphones } from './accessories';

// These one-shots share the idle clock, but are never picked at random.
export const aiActions = {
  aiThink: { durationMs: 2380, description: '正在托腮思考' },
  aiType: { durationMs: 2460, description: '正在专注敲键' },
  aiRaise: { durationMs: 2060, description: '正在举爪提醒' },
  aiCelebrate: { durationMs: 1980, description: '正在开心庆祝' },
  aiFrustrated: { durationMs: 2300, description: '正在抱头懊恼' },
} as const;

export type AiAction = keyof typeof aiActions;
export interface AiDeskPose {
  kind: AiAction;
  elapsedMs: number;
}

export function isAiAction(kind: string): kind is AiAction {
  return Object.prototype.hasOwnProperty.call(aiActions, kind);
}

// Positions are in the same 240-unit bear coordinates as the normal seated
// pose. The head rotates about the chin, keeping its ears and hit test together.
export function aiMotion({ kind, elapsedMs: t }: AiDeskPose, character: Character, worn: WornHeadphones = null) {
  const headset = isBeihaiBearColor(worn);
  const overEar = worn !== null && worn !== EARPODS_MODEL_ID;
  const bubu = character === '布布';
  const duration = aiActions[kind].durationMs;
  const amount = plateau(t, 0, kind === 'aiThink' ? 460 : 330, duration - 390, duration);
  const pose = {
    kind, t, amount, bubu, lift: 0, lean: 0, nod: 0, tilt: 0,
    gazeX: 0, gazeY: 0, blink: 0, beat: 0,
  };
  switch (kind) {
    case 'aiThink': {
      // Look up first, then let the head follow the change of gaze.
      const look = smoothStep((t - 1000) / 235);
      const follow = smoothStep((t - 1110) / 405);
      pose.lean = (bubu ? 3 : -7) * amount;
      pose.nod = amount * (overEar ? 1 : -3);
      pose.tilt = amount * (bubu ? 8 - 11 * follow : -11 + 9 * follow);
      pose.gazeX = amount * (bubu ? 21 - 24 * look : -3 + 24 * look);
      pose.gazeY = -amount * (14 + 3 * bell(t, 880, 1120, 1470));
      break;
    }
    case 'aiType':
      pose.nod = amount * (2 + .7 * Math.cos((t - 370) * Math.PI / 142));
      pose.tilt = amount * 1.5 * Math.sin(t / 155);
      pose.blink = bell(t, 1130, 1190, 1270);
      pose.gazeX = amount * (8 + 4 * Math.sin(t / 145));
      pose.gazeY = amount * 4;
      break;
    case 'aiRaise':
      pose.beat = bell(t, 460, 645, 845) + bell(t, 890, 1085, 1310);
      pose.lean = (bubu ? 5 : -5) * amount;
      pose.nod = (headset ? 0 : -4) * amount + 3 * pose.beat;
      pose.tilt = (bubu ? 1 : -1) * (5 * amount + 3 * pose.beat);
      pose.gazeX = 10 * amount;
      pose.gazeY = -4 * amount;
      break;
    case 'aiCelebrate': {
      // Anticipation, two progressively smaller springs and a soft landing.
      const jump = bell(t, 230, 515, 805) + .7 * bell(t, 870, 1110, 1370);
      const squat = bell(t, 0, 185, 365) + .7 * bell(t, 660, 822, 990) + .5 * bell(t, 1240, 1390, 1550);
      pose.beat = jump;
      // A tall headband leaves only a few pixels above the head. Spring
      // from a deeper crouch instead of pushing the band out of frame.
      pose.lift = (overEar ? 8 : 5) * squat - (headset ? 5 : overEar ? 9 : 15) * jump;
      pose.nod = 3 * squat + (headset ? 2 : overEar ? -1 : -2) * jump;
      pose.tilt = (bubu ? -1 : 1) * amount * 5 * Math.sin((t - 160) / 200);
      pose.gazeX = 10 * amount;
      break;
    }
    case 'aiFrustrated':
      pose.beat = plateau(t, 420, 610, 1250, 1630) * Math.sin(t / 61);
      pose.lean = 3 * pose.beat;
      pose.nod = 10 * amount + 2 * pose.beat;
      pose.tilt = (bubu ? 5 : -5) * amount + 3 * pose.beat;
      pose.gazeX = 9 * amount;
      pose.gazeY = 2 * amount;
      break;
  }
  return pose;
}

export type AiMotion = ReturnType<typeof aiMotion>;
