export const teamActions = {
  teamCode: { durationMs: 2920 },
  teamReview: { durationMs: 2640 },
  teamHighFive: { durationMs: 2260 },
} as const;
export type TeamAction = keyof typeof teamActions;
export interface TeamPose { kind: TeamAction; teamMs: number }
export function isTeamAction(kind: string): kind is TeamAction {
  return Object.prototype.hasOwnProperty.call(teamActions, kind);
}

/** Aggregate counts only. A worker leaving is never a parent turn ending. */
interface GroupUpdate {
  enabled: boolean;
  active: number;
  workers: number;
  pending: number;
  kind?: string;
}

export class TeamSequence {
  private paired = false;
  private reviewed = false;
  private interrupted = false;
  private quietUntil = 0;
  private active = 0;

  interrupts({ active, kind }: GroupUpdate) {
    // An end accounts for one departure. A further drop means silent expiry,
    // which can arrive in the same snapshot as an unrelated activity.
    return kind === 'failed' || kind === 'cancel' || active < this.active - (kind === 'end' ? 1 : 0);
  }

  advance(update: GroupUpdate, now: number): TeamAction | 'skip' | undefined {
    const { enabled, active, workers, pending, kind } = update;
    const previous = this.active;
    const interrupted = this.interrupts(update);
    this.active = active;
    if (!enabled || (!kind && !active)) {
      this.paired = this.reviewed = this.interrupted = false;
      return;
    }
    if (interrupted) this.interrupted = true;
    // Settings snapshots preserve the current group but never start a pose.
    if (!kind) return;
    if (pending || kind === 'attention') this.quietUntil = now + 5000;
    const quiet = this.interrupted || now < this.quietUntil;
    if (active > 0) {
      if (active < 2 && !workers) return;
      const first = !this.paired;
      this.paired = true;
      if (kind === 'testing' && !this.reviewed) {
        this.reviewed = true;
        if (!quiet) return 'teamReview';
      }
      const implicitStart = previous < 2 && active >= 2 && (kind === 'command' || kind === 'typing');
      if (first && !quiet && (kind === 'start' || kind === 'join' || implicitStart)) return 'teamCode';
      return;
    }
    const groupedEnd = this.paired && kind === 'end';
    this.paired = this.reviewed = this.interrupted = false;
    if (groupedEnd) return previous === 1 && !quiet ? 'teamHighFive' : 'skip';
  }
}

export function watchTeam(canvas: HTMLCanvasElement, play: (action: TeamAction, now: number) => void, stop: () => void) {
  const group = new TeamSequence();
  // A verification result owns its own reaction, but doesn't end the
  // sessions currently working together.
  canvas.addEventListener('pet-ai-result', stop);
  canvas.addEventListener('pet-ai-group', event => {
    const update = (event as CustomEvent<GroupUpdate>).detail;
    if (!update) return;
    const now = performance.now();
    const action = group.advance(update, now);
    if (!update.enabled || !update.kind || update.pending || update.kind === 'attention'
      || update.kind === 'cancel' || update.kind === 'failed' || update.active === 0) stop();
    // Consume each selected phase even when the scene is busy. Never enqueue
    // it or play both a group and a single reaction for the same event.
    if (!action) return;
    event.preventDefault();
    if (action !== 'skip') play(action, now);
  });
}
