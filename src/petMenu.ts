import './petMenu.css';
import { tauri, type PairStatus } from './desktopApi';

const pairStatus = document.querySelector<HTMLParagraphElement>('#pair-status')!;
const pairPrimary = document.querySelector<HTMLButtonElement>('#pair-primary')!;

type PrimaryKind = 'pair' | 'copy' | 'leave';

let primaryKind: PrimaryKind = 'pair';
let latest: PairStatus | undefined;

function menuItems(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].filter(
    (item) => !item.disabled && !item.hidden,
  );
}

function statusLabel(status: PairStatus): string {
  switch (status.phase) {
    case 'waiting':
      if (status.detail) return status.detail;
      return status.role === 'guest' ? '正在去对方工位…' : '工位号挂着，等对方过来';
    case 'connected': {
      const peer =
        status.peerState === 'typing' ? '对方打字中'
          : status.peerState === 'playing' ? '对方在玩'
            : status.peerState === 'slacking' ? '对方摸鱼'
              : status.peerState === 'sleeping' ? '对方睡觉'
                : '对方停手';
      return `对方在旁边 · ${peer}`;
    }
    case 'addressChanged':
      return status.detail || '地址变了，请再复制一次工位号';
    case 'failed':
      return status.detail || '还连不上，请换谁挂牌';
    default:
      return status.detail || '未结伴';
  }
}

function showPair(status: PairStatus, note?: string): void {
  latest = status;
  pairStatus.textContent = note ?? statusLabel(status);
  const hosting = status.role === 'host' && Boolean(status.code);
  const visiting =
    status.role === 'guest' &&
    (status.phase === 'waiting' ||
      status.phase === 'connected' ||
      status.phase === 'failed' ||
      status.phase === 'addressChanged');

  if (hosting) {
    primaryKind = 'copy';
    pairPrimary.textContent = '复制工位号';
    pairPrimary.hidden = false;
    pairPrimary.disabled = false;
  } else if (visiting) {
    primaryKind = 'leave';
    pairPrimary.textContent = '离开';
    pairPrimary.hidden = false;
    pairPrimary.disabled = false;
  } else {
    primaryKind = 'pair';
    pairPrimary.textContent = '结伴…';
    pairPrimary.hidden = false;
    pairPrimary.disabled = false;
  }
}

async function refreshPair(note?: string): Promise<void> {
  if (!tauri) return;
  const status = await tauri.core.invoke<PairStatus>('get_pair_status');
  showPair(status, note);
}

async function copyCode(): Promise<void> {
  if (!tauri) return;
  const character = latest?.hostCharacter === '布布' ? '布布' : '一二';
  const status = await tauri.core.invoke<PairStatus>('pair_create', { character });
  const code = status.code?.trim();
  if (!code) {
    showPair(status, '还没有工位号');
    return;
  }
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const input = document.createElement('textarea');
    input.value = code;
    document.body.append(input);
    input.select();
    document.execCommand('copy');
    input.remove();
  }
  showPair(status, '工位号已复制');
}

async function leavePair(): Promise<void> {
  if (!tauri) return;
  if (!window.confirm('离开后需要再粘贴工位号才能继续找对方。确定离开？')) return;
  try {
    showPair(await tauri.core.invoke<PairStatus>('pair_disconnect'), '已离开');
  } catch (error) {
    pairStatus.textContent = typeof error === 'string' ? error : '离开失败';
  }
}

function opened(): void {
  void refreshPair()
    .catch(() => {
      pairStatus.textContent = '读取结伴状态失败';
    })
    .finally(() => {
      menuItems()[0]?.focus({ preventScroll: true });
    });
}

function dismiss(action?: string): void {
  void tauri?.core.invoke('close_pet_menu', { action: action ?? null }).catch(console.error);
}

document.addEventListener('click', (event) => {
  const item = (event.target as Element | null)?.closest<HTMLButtonElement>('[role="menuitem"]');
  if (!item || item.disabled || item.hidden) return;
  switch (item.dataset.action) {
    case 'pair-primary':
      if (primaryKind === 'copy') {
        void copyCode();
        return;
      }
      if (primaryKind === 'leave') {
        void leavePair();
        return;
      }
      dismiss('settings');
      return;
    default:
      dismiss(item.dataset.action);
  }
});

document.addEventListener('keydown', (event) => {
  const items = menuItems();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  switch (event.key) {
    case 'Escape':
    case 'Tab':
      event.preventDefault();
      dismiss();
      return;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = items.length - 1;
      break;
    case 'ArrowDown':
      next = (current + 1) % items.length;
      break;
    case 'ArrowUp':
      next = (current - 1 + items.length) % items.length;
      break;
    default:
      return;
  }
  event.preventDefault();
  items[next]?.focus();
});

document.addEventListener('contextmenu', (event) => event.preventDefault());

if (tauri) {
  void tauri.window.getCurrentWindow().listen<PairStatus>('pair-status', () => {
    void refreshPair().catch(() => {});
  });
}

window.addEventListener('focus', opened);
if (document.hasFocus()) opened();
