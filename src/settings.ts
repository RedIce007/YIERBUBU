import './settings.css';
import {
  tauri,
  type MacosInputStatus,
  type PairStatus,
  type PetPreferences,
  type PetSettings,
  type PreferenceChange,
} from './desktopApi';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const fields = document.querySelector<HTMLFieldSetElement>('#settings-fields')!;
const status = document.querySelector<HTMLParagraphElement>('#settings-status')!;
const ranges = (['scale', 'opacity'] as const).map((kind) => ({
  kind,
  input: document.querySelector<HTMLInputElement>(`#pet-${kind}`)!,
  output: document.querySelector<HTMLOutputElement>(`#${kind}-value`)!,
}));
const deviceDirection = document.querySelector<HTMLSelectElement>('#device-direction')!;
const gameMode = document.querySelector<HTMLElement>('#game-mode')!;
const gameModeAction = document.querySelector<HTMLButtonElement>('#game-mode-action')!;
const gameModeActive = document.querySelector<HTMLSpanElement>('#game-mode-active')!;
const gameModeStatus = document.querySelector<HTMLParagraphElement>('#game-mode-status')!;
const gameModeDialog = document.querySelector<HTMLDialogElement>('#game-mode-dialog')!;
const macosInput = document.querySelector<HTMLDivElement>('#macos-input')!;
const macosInputAction = document.querySelector<HTMLButtonElement>('#macos-input-action')!;
const macosInputStatus = document.querySelector<HTMLParagraphElement>('#macos-input-status')!;
const macosOverFullscreen = document.querySelector<HTMLDivElement>('#macos-over-fullscreen')!;
const pairLocal = document.querySelector<HTMLElement>('#pair-local')!;
const pairCopy = document.querySelector<HTMLButtonElement>('#pair-copy')!;
const pairReset = document.querySelector<HTMLButtonElement>('#pair-reset')!;
const pairRemoteLabel = document.querySelector<HTMLLabelElement>('#pair-remote-label')!;
const pairCode = document.querySelector<HTMLInputElement>('#pair-code')!;
const pairToggle = document.querySelector<HTMLButtonElement>('#pair-toggle')!;
const pairRefresh = document.querySelector<HTMLButtonElement>('#pair-refresh')!;
const pairPeer = document.querySelector<HTMLParagraphElement>('#pair-peer')!;
const macosInputLabels: Record<MacosInputStatus, { action?: string; detail: string }> = {
  running: { action: '暂停', detail: '桌宠可在后台响应键鼠。' },
  paused: { action: '恢复', detail: '全局键鼠同步已暂停。' },
  needsPermission: {
    action: '请求授权',
    detail: '请在系统设置的「隐私与安全性 → 输入监控」中允许 YIERBUBU。若系统提示，请重新打开应用。',
  },
  unavailable: { action: '重试', detail: '暂时无法开启键鼠同步，请重试或重新打开应用。' },
  unsupported: { detail: '全局键鼠同步需要 macOS 10.15 或更高版本。' },
};
let macosInputState: MacosInputStatus | undefined;
let macosInputUpdating = false;
let macosInputRefreshPending = false;
let saving = Promise.resolve();
let currentPair: PairStatus | undefined;

function displayPercentage(input: HTMLInputElement, output: HTMLOutputElement): void {
  const label = `${input.value}%`;
  output.value = label;
  input.setAttribute('aria-valuetext', label);
}

function displayPreferences(preferences: PetPreferences, autostart: boolean, overFullscreen?: boolean): void {
  for (const { kind, input, output } of ranges) {
    input.value = String(preferences[kind]);
    displayPercentage(input, output);
  }
  deviceDirection.value = String(preferences.devicesFacePet);
  macosOverFullscreen.hidden = overFullscreen === undefined;
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="radio"], input[type="checkbox"]')) {
    if (input.name === 'autostart' || input.name === 'overFullscreen') {
      input.checked = (input.name === 'autostart' ? autostart : overFullscreen) === true;
      continue;
    }
    const value = preferences[input.name as keyof PetPreferences];
    input.checked = input.type === 'radio' ? input.value === String(value) : value === true;
  }
}

function showError(message: string, error?: unknown): void {
  if (error) console.error(message, error);
  status.textContent = message;
  status.hidden = false;
}

let ageBase: number | null = null;
let ageMarkedAt = 0;

function otherCharacter(): '一二' | '布布' {
  return selectedCharacter() === '布布' ? '一二' : '布布';
}

function paired(statusValue: PairStatus): boolean {
  return statusValue.phase === 'connected' || statusValue.role === 'guest';
}

function rememberAge(statusValue: PairStatus): void {
  if (statusValue.phase !== 'connected' || statusValue.peerAgeSecs == null) {
    ageBase = null;
    return;
  }
  if (ageBase !== statusValue.peerAgeSecs) {
    ageBase = statusValue.peerAgeSecs;
    ageMarkedAt = performance.now();
  }
}

function peerLine(): string {
  if (!currentPair) return '对方状态未知';
  if (currentPair.phase === 'connected' && ageBase != null) {
    const name =
      currentPair.peerState === 'typing' ? '打字'
        : currentPair.peerState === 'playing' ? '在玩'
          : currentPair.peerState === 'slacking' ? '摸鱼'
            : currentPair.peerState === 'sleeping' ? '睡觉'
              : '停手';
    const secs = ageBase + Math.floor((performance.now() - ageMarkedAt) / 1000);
    return `对方${name} · ${secs}秒前`;
  }
  if (currentPair.phase === 'waiting' || currentPair.phase === 'failed' || currentPair.phase === 'addressChanged') {
    return currentPair.detail || '对方状态未知';
  }
  return '对方状态未知';
}

let localDeskCode = '';

function shortenDeskCode(code: string): string {
  const match = /^yb1-\[([^\]]+)\]:(\d+)\/([0-9a-fA-F]+)$/.exec(code.trim());
  if (!match) return code;
  const compact = match[1].replaceAll(':', '');
  const head = compact.slice(0, 2);
  const tail = compact.slice(-2);
  const address = compact.length <= 4 ? compact : `${head}xxxxxxxxxx${tail}`;
  const token = `${match[3].slice(0, 4)}xx`;
  return `yb1-[${address}]:${match[2]}/${token}`;
}

function displayPair(statusValue: PairStatus): void {
  currentPair = statusValue;
  rememberAge(statusValue);
  localDeskCode = statusValue.role === 'host' && statusValue.code ? statusValue.code : '';
  pairLocal.textContent = localDeskCode ? shortenDeskCode(localDeskCode) : '未挂出';
  pairCopy.disabled = !localDeskCode;
  pairRemoteLabel.textContent = `${otherCharacter()}工位号`;
  if (statusValue.role === 'guest' && statusValue.code && document.activeElement !== pairCode) {
    pairCode.value = statusValue.code;
  }
  pairToggle.textContent = paired(statusValue) ? '断开' : '结伴';
  pairPeer.textContent = peerLine();
}

async function refreshPair(): Promise<void> {
  if (!tauri) return;
  try {
    displayPair(await tauri.core.invoke<PairStatus>('get_pair_status'));
  } catch (error) {
    showError('读取结伴状态失败。', error);
  }
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const input = document.createElement('textarea');
    input.value = text;
    document.body.append(input);
    input.select();
    document.execCommand('copy');
    input.remove();
  }
}

function selectedCharacter(): '一二' | '布布' {
  return form.querySelector<HTMLInputElement>('input[name="character"]:checked')?.value === '布布'
    ? '布布'
    : '一二';
}

async function loadSettings(): Promise<void> {
  if (!tauri) {
    showError('请从桌宠打开设置。');
    return;
  }
  try {
    const { preferences, autostart, gameMode: gameModeEnabled, macosInput, overFullscreen } =
      await tauri.core.invoke<PetSettings>('get_pet_settings');
    displayPreferences(preferences, autostart, overFullscreen);
    displayMacosInput(macosInput);
    gameMode.hidden = gameModeEnabled === undefined;
    gameModeAction.hidden = gameModeEnabled === true;
    gameModeActive.hidden = gameModeEnabled !== true;
    fields.disabled = false;
    await refreshPair();
  } catch (error) {
    showError('读取设置失败。', error);
  }
}

gameModeAction.addEventListener('click', () => {
  gameModeStatus.textContent = '';
  gameModeDialog.showModal();
});

gameModeDialog.addEventListener('submit', async (event) => {
  if (!tauri || event.submitter?.getAttribute('value') !== 'restart') return;
  event.preventDefault();
  fields.disabled = true;
  gameModeDialog.close();
  gameModeStatus.textContent = '正在请求 Windows 管理员权限…';
  try {
    await saving;
    await tauri.core.invoke('restart_in_game_mode');
  } catch (error) {
    gameModeStatus.textContent = typeof error === 'string' ? error : '无法重启 YIERBUBU，请重试。';
    fields.disabled = false;
    gameModeAction.focus();
  }
});

function displayMacosInput(state: MacosInputStatus | undefined): void {
  macosInputState = state;
  macosInput.hidden = state === undefined;
  if (state === undefined) return;
  const { action, detail } = macosInputLabels[state];
  macosInputAction.hidden = action === undefined;
  macosInputAction.textContent = action ?? '';
  macosInputStatus.textContent = detail;
}

async function updateMacosInput(enabled?: boolean): Promise<void> {
  if (!tauri || macosInputState === undefined) return;
  const refreshing = enabled === undefined;
  if (macosInputUpdating) {
    if (refreshing) macosInputRefreshPending = true;
    return;
  }
  macosInputUpdating = true;
  macosInputAction.disabled = true;
  try {
    if (refreshing) {
      const settings = await tauri.core.invoke<PetSettings>('get_pet_settings');
      displayMacosInput(settings.macosInput);
    } else {
      displayMacosInput(await tauri.core.invoke<MacosInputStatus>('set_macos_input', { enabled }));
      status.hidden = true;
    }
  } catch (error) {
    showError(refreshing ? '读取键鼠同步状态失败。' : '更新键鼠同步状态失败。', error);
  } finally {
    macosInputUpdating = false;
    macosInputAction.disabled = false;
    if (macosInputRefreshPending) {
      macosInputRefreshPending = false;
      void updateMacosInput();
    }
  }
}

window.addEventListener('focus', () => {
  void updateMacosInput();
});

macosInputAction.addEventListener('click', () => {
  void updateMacosInput(macosInputState !== 'running');
});

function preferenceFor(input: EventTarget | null): PreferenceChange | undefined {
  if (input === deviceDirection) return { kind: 'devicesFacePet', value: deviceDirection.value === 'true' };
  if (!(input instanceof HTMLInputElement)) return;
  switch (input.name) {
    case 'character':
      return { kind: 'character', value: input.value === '布布' ? '布布' : '一二' };
    case 'alwaysOnTop':
      return { kind: 'alwaysOnTop', value: input.checked };
    case 'keyProjection':
      return { kind: 'keyProjection', value: input.checked };
    case 'autostart':
    case 'overFullscreen':
      return { kind: input.name, value: input.checked };
  }
}

async function savePreference(change: PreferenceChange): Promise<void> {
  try {
    await tauri?.core.invoke('set_pet_preference', { change });
    if (change.kind === 'character') {
      await tauri?.core.invoke('pair_set_host_character', { character: change.value });
      pairRemoteLabel.textContent = `${otherCharacter()}工位号`;
    }
    status.hidden = true;
  } catch (error) {
    showError('保存设置失败。', error);
  }
}

pairCopy.addEventListener('click', () => {
  if (!localDeskCode.startsWith('yb1-')) return;
  void copyText(localDeskCode);
});

pairReset.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    try {
      displayPair(await tauri.core.invoke<PairStatus>('pair_reset', { character: selectedCharacter() }));
      status.hidden = true;
    } catch (error) {
      showError(typeof error === 'string' ? error : '重置失败。', error);
    }
  })();
});

pairToggle.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    try {
      if (pairToggle.textContent === '断开') {
        displayPair(await tauri.core.invoke<PairStatus>('pair_disconnect'));
      } else {
        const code = pairCode.value.trim();
        if (!code) {
          showError('请先粘贴对方工位号。');
          pairCode.focus();
          return;
        }
        displayPair(await tauri.core.invoke<PairStatus>('pair_join', { code }));
      }
      status.hidden = true;
    } catch (error) {
      showError(typeof error === 'string' ? error : '结伴失败。', error);
    }
  })();
});

pairRefresh.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    try {
      displayPair(await tauri.core.invoke<PairStatus>('pair_refresh'));
    } catch (error) {
      showError(typeof error === 'string' ? error : '刷新失败。', error);
    }
  })();
});

window.setInterval(() => {
  pairPeer.textContent = peerLine();
}, 1000);

if (tauri) {
  const petWindow = tauri.window.getCurrentWindow();
  void petWindow.listen<PairStatus>('pair-status', ({ payload }) => {
    displayPair(payload);
  });
}

for (const { kind, input, output } of ranges) {
  let pending: number | undefined;
  let queued = false;
  input.addEventListener('input', () => {
    displayPercentage(input, output);
    pending = input.valueAsNumber;
    if (queued) return;
    queued = true;
    saving = saving.then(async () => {
      while (pending !== undefined) {
        const value = pending;
        pending = undefined;
        await savePreference({ kind, value });
      }
      queued = false;
    });
  });
}

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('change', (event) => {
  const change = preferenceFor(event.target);
  if (!change) return;
  saving = saving.then(() => savePreference(change));
});

void loadSettings();
