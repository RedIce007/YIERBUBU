import { tauri } from './desktopApi';
import { fillRoundRect, oval, scene } from './drawUtils';

type Tool = 'codex' | 'claude';
type Kind = 'start' | 'join' | 'leave' | 'attention' | 'typing' | 'resume' | 'end' | 'failed' | 'cancel';
export type AiSwitch = Tool | 'reactions' | 'team';
export type ActionKind = 'start' | 'typing' | 'attention' | 'end' | 'failed';
export type AiPreferences = Record<AiSwitch, boolean> & { actions?: Record<ActionKind, string> };
interface Counts { active: number; pending: number; workers?: number }
export interface AiSnapshot {
  revision: number;
  preferences: AiPreferences;
  codex: Counts;
  claude: Counts;
  notice: { tool: Tool; kind: Kind } | null;
}
const labels = { codex: 'Codex', claude: 'Claude Code' };
const tools = ['codex', 'claude'] as const;
function actionFor(preferences: AiPreferences, kind: Kind) {
  if (!preferences.reactions || kind === 'join' || kind === 'leave' || kind === 'resume' || kind === 'cancel') return;
  const choice = preferences.actions?.[kind];
  return choice === 'none' ? undefined : choice;
}

// Each update is a complete snapshot. Subscribe before requesting the initial
// state so a slow startup response cannot replace a newer permission prompt.
export class AiReminders {
  private state?: AiSnapshot;
  private hover = false;
  private lastEnded?: Tool;

  get hasSessions() {
    return Boolean(this.state && (this.state.codex.active || this.state.claude.active));
  }
  private bubble?: { text: string; tool: Tool; kind: Kind };
  private timer?: number;
  private lastMotion = -Infinity;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly live: HTMLElement,
    private readonly render: () => void,
    private readonly canReact: () => boolean,
  ) {}

  async connect() {
    if (!tauri) return;
    await tauri.window.getCurrentWindow().listen<AiSnapshot>('pet-ai-status', ({ payload }) => this.receive(payload));
    const initial = await tauri.core.invoke<AiSnapshot>('ai_status');
    if (initial) this.receive(initial);
    this.canvas.addEventListener('pointerenter', () => this.setHover(true));
    this.canvas.addEventListener('pointerleave', () => this.setHover(false));
  }

  private setHover(value: boolean) {
    this.hover = value;
    if (this.hasSessions) this.render();
  }

  private clearBubble() {
    window.clearTimeout(this.timer);
    this.bubble = undefined;
    this.live.textContent = '';
  }

  hide() {
    this.hover = false;
    this.clearBubble();
  }

  private receive(next: AiSnapshot) {
    if (this.state && next.revision <= this.state.revision) return;
    const prev = this.state;
    this.state = next;
    const { preferences, notice, codex, claude } = next;
    const active = codex.active + claude.active;
    const pending = codex.pending + claude.pending;
    const workers = (codex.workers ?? 0) + (claude.workers ?? 0);
    // A separate consumer may opt into paired reactions. No session metadata
    // leaves the bridge, and no UI event ever grants permission.
    const allowSingle = this.canvas.dispatchEvent(new CustomEvent('pet-ai-group', {
      cancelable: true,
      detail: { enabled: preferences.team, active, workers, pending, kind: notice?.kind },
    }));

    if (!active || !notice || (this.lastEnded && next[this.lastEnded].active)) this.lastEnded = undefined;
    if (active && notice?.kind === 'end' && !next[notice.tool].active) this.lastEnded = notice.tool;
    if (this.bubble) {
      const owner = this.bubble.tool;
      if (!preferences[owner] || (!notice && !next[owner].active)
        || (this.bubble.kind === 'join' && !workers)
        || (this.bubble.kind === 'start' && active < 2)
        || next[owner].pending < (prev?.[owner].pending ?? 0)
        || (notice?.tool === owner && (!next[owner].active || notice.kind === 'start'))) {
        this.clearBubble();
      }
    }
    if (notice && preferences[notice.tool]) {
      const { kind, tool } = notice;
      const label = labels[tool];
      const attention = kind === 'attention';
      const protectedPrompt = pending > 0 || this.bubble?.kind === 'attention';
      let text = '';
      if (attention) {
        text = pending > 1 ? '还有 ' + pending + ' 项待确认' : label + ' 等你确认';
      } else if (!protectedPrompt) {
        if (kind === 'failed') text = label + ' 本轮失败';
        if (kind === 'end' && (!preferences.team || !active)) text = label + ' 本轮已结束';
        if (kind === 'start' && preferences.team && active > 1) text = active + ' 个会话运行中';
        if (kind === 'join' && preferences.team && workers === 1) text = label + ' 开始协作';
      }
      if (text) {
        this.clearBubble();
        this.bubble = { text, tool, kind };
        this.live.textContent = text;
        this.timer = window.setTimeout(() => {
          this.clearBubble();
          this.render();
        }, attention ? 5000 : 2800);
      }
      const now = performance.now();
      const action = actionFor(preferences, kind);
      // A group sign-off consumes the final end, including when it was skipped.
      if (action && allowSingle && (kind !== 'end' || !active) && (attention || !protectedPrompt)
        && ((kind !== 'start' && kind !== 'typing') || now - this.lastMotion >= 8000)
        && this.canReact()) {
        this.lastMotion = now;
        this.canvas.dispatchEvent(new CustomEvent('pet-ai-action', { detail: action }));
      }
    }
    if (prev || active || this.bubble) this.render();
  }

  paint(ctx: CanvasRenderingContext2D, transform: DOMMatrix, top: number, passThroughHover: boolean) {
    if (!this.state) return;
    const { codex, claude } = this.state;
    const pending = codex.pending + claude.pending;
    const hovering = (this.hover || passThroughHover) && (codex.active || claude.active);
    if (!this.bubble && !pending && !hovering) return;
    const lines: string[] = [];
    if (this.bubble) lines.push(this.bubble.text);
    if (hovering) {
      for (const tool of tools) {
        const { active, pending, workers } = this.state[tool];
        if (this.lastEnded === tool && this.bubble?.tool !== tool) lines.push(labels[tool] + ' 本轮已结束');
        if (!active || (this.bubble?.tool === tool && this.bubble.kind === 'attention')) continue;
        const summary = pending ? pending + ' 项待确认'
          : workers ? active + ' 会话 · ' + workers + ' 子任务' : active + ' 个会话运行中';
        lines.push(labels[tool] + ' · ' + summary);
      }
    }
    ctx.save();
    ctx.setTransform(transform);
    ctx.font = '600 25px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#694338';
    let y = 6 - top;
    const right = scene.width - 10;
    for (const text of lines) {
      const width = Math.min(402, Math.ceil(ctx.measureText(text).width) + 36);
      ctx.fillStyle = '#fff9ec';
      fillRoundRect(ctx, right - width, y, width, 43, 20);
      ctx.stroke();
      ctx.fillStyle = '#493332';
      ctx.fillText(text, right - width / 2, y + 22, width - 26);
      y += 48;
    }
    if (pending) {
      ctx.fillStyle = '#b33d31';
      const x = right - 25;
      oval(ctx, x, y + 23, 25, 22);
      ctx.strokeStyle = '#fff9ec';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(pending > 99 ? '99+' : String(pending), x, y + 23, 40);
    }
    ctx.restore();
  }
}
