/** Aggregate counts only: a worker leaving is never a parent turn ending. */
interface GroupUpdate {
  enabled: boolean;
  active: number;
  workers: number;
  pending: number;
  kind?: string;
}

export class TeamSequence {
  private paired = false;
  private interrupted = false;
  private quietUntil = 0;
  private active = 0;

  /** Consume a group exactly once, even if the scene is too busy to play. */
  finish(update: GroupUpdate, now: number): 'play' | 'skip' | undefined {
    const { enabled, active, workers, pending, kind } = update;
    const previous = this.active;
    this.active = active;
    if (!enabled || !kind) {
      // Settings changes, manual clearing, startup and silent expiry.
      this.paired = false;
      this.interrupted = false;
      return;
    }
    if (pending || kind === 'attention') this.quietUntil = now + 5000;
    if (kind === 'failed' || kind === 'cancel' || active < previous - 1) {
      this.interrupted = true;
    }
    if (active > 0) {
      if (active > 1 || workers > 0) this.paired = true;
      return;
    }
    const groupedEnd = this.paired && kind === 'end';
    const play = previous === 1 && !this.interrupted && now >= this.quietUntil;
    this.paired = false;
    this.interrupted = false;
    if (groupedEnd) return play ? 'play' : 'skip';
  }
}

export function watchTeam(canvas: HTMLCanvasElement, play: (now: number) => void) {
  const group = new TeamSequence();
  canvas.addEventListener('pet-ai-group', event => {
    const update = (event as CustomEvent<GroupUpdate>).detail;
    const now = performance.now();
    const result = update && group.finish(update, now);
    if (!result) return;
    // Never run the single-session end action as well, even when the group
    // was interrupted or the scene is currently busy.
    event.preventDefault();
    if (result === 'play') play(now);
  });
}
