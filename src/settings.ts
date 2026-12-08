import './settings.css';
import {
  tauri,
  type MacosInputStatus,
  type Ipv6Check,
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
const pairWait = document.querySelector<HTMLButtonElement>('#pair-wait')!;
const pairVisit = document.querySelector<HTMLButtonElement>('#pair-visit')!;
const pairLeave = document.querySelector<HTMLButtonElement>('#pair-leave')!;
const pairCopy = document.querySelector<HTMLButtonElement>('#pair-copy')!;
const pairCode = document.querySelector<HTMLInputElement>('#pair-code')!;
const pairStatus = document.querySelector<HTMLParagraphElement>('#pair-status')!;
const pairCheck = document.querySelector<HTMLButtonElement>('#pair-check')!;
const pairCheckResult = document.querySelector<HTMLParagraphElement>('#pair-check-result')!;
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

function pairBusy(statusValue: PairStatus): boolean {
  return (
    statusValue.phase === 'waiting' ||
    statusValue.phase === 'connected' ||
    statusValue.phase === 'addressChanged' ||
    statusValue.phase === 'failed' ||
    Boolean(statusValue.code && statusValue.role)
  );
}

function statusText(statusValue: PairStatus): string {
  const remaining =
    statusValue.remainingSecs != null
      ? `工位号大约还能用 ${Math.max(1, Math.round(statusValue.remainingSecs / 3600))} 小时。`
      : '';
  if (statusValue.phase === 'connected') {
    const peer =
      statusValue.peerState === 'typing'
        ? '对方打字中'
        : statusValue.peerState === 'playing'
          ? '对方在玩'
          : '对方停手';
    return [`对方在旁边 · ${peer}`, remaining].filter(Boolean).join(' ');
  }
  if (statusValue.phase === 'waiting' && statusValue.role === 'host') {
    return [statusValue.detail || '工位号挂着，等对方过来。', remaining].filter(Boolean).join(' ');
  }
  if (statusValue.phase === 'waiting' && statusValue.role === 'guest') {
    return statusValue.detail || '正在去对方工位…';
  }
  return [statusValue.detail, remaining].filter(Boolean).join(' ') || '尚未结伴。';
}

function displayPair(statusValue: PairStatus, note?: string): void {
  currentPair = statusValue;
  pairStatus.textContent = note ?? statusText(statusValue);
  const hosting = statusValue.role === 'host' && Boolean(statusValue.code);
  const visiting = statusValue.role === 'guest' && pairBusy(statusValue);
  const canHost = statusValue.canHost !== false;

  pairWait.hidden = hosting;
  pairWait.disabled = !canHost || visiting;
  pairWait.textContent = canHost ? '我来等' : '这台不能挂牌';
  pairCopy.hidden = !hosting;
  pairLeave.hidden = !pairBusy(statusValue);
  pairLeave.textContent = hosting ? '摘掉工位号' : '离开';
  pairVisit.disabled = hosting;
  pairVisit.textContent = visiting ? '继续去找' : '我去找';

  if (hosting) {
    pairCode.value = '';
    pairCode.placeholder = '工位号已挂出，请用「复制工位号」发给对方';
  } else {
    pairCode.placeholder = '粘贴整段工位号';
  }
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

async function confirmRoleSwitch(next: 'host' | 'guest'): Promise<boolean> {
  if (!currentPair || !pairBusy(currentPair)) return true;
  if (currentPair.role === next) return true;
  return window.confirm('要改角色吗？你现在这块工位号会摘掉，对方手里的旧号也会失效。');
}

async function confirmLeave(): Promise<boolean> {
  if (!currentPair) return true;
  if (currentPair.role === 'host') {
    return window.confirm('摘掉工位号后，对方手里的旧号会失效。确定摘掉？');
  }
  return window.confirm('离开后需要再粘贴工位号才能继续找对方。确定离开？');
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
    }
    status.hidden = true;
  } catch (error) {
    showError('保存设置失败。', error);
  }
}

pairCheck.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    pairCheck.disabled = true;
    pairCheckResult.textContent = '正在检查本机地址和外网 IPv6 出站…';
    try {
      const result = await tauri.core.invoke<Ipv6Check>('check_ipv6_connectivity');
      pairCheckResult.textContent = result.detail;
      status.hidden = true;
    } catch (error) {
      pairCheckResult.textContent = typeof error === 'string' ? error : '检查失败。';
    } finally {
      pairCheck.disabled = false;
    }
  })();
});

pairWait.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    if (!(await confirmRoleSwitch('host'))) return;
    try {
      if (currentPair?.role === 'guest' && pairBusy(currentPair)) {
        await tauri.core.invoke('pair_disconnect');
      }
      const next = await tauri.core.invoke<PairStatus>('pair_create', {
        character: selectedCharacter(),
      });
      displayPair(next);
      if (next.code) {
        await copyText(next.code);
        displayPair(next, `${next.detail} 工位号已复制。`);
      }
      status.hidden = true;
    } catch (error) {
      showError(typeof error === 'string' ? error : '挂工位号失败。', error);
    }
  })();
});

pairVisit.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    let code = pairCode.value.trim();
    if (!code) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip.startsWith('yb1-')) {
          if (!window.confirm('用刚复制的工位号？')) return;
          code = clip;
          pairCode.value = code;
        }
      } catch {
        /* clipboard may be denied */
      }
    }
    if (!code) {
      showError('请先粘贴对方的工位号。');
      pairCode.focus();
      return;
    }
    if (!(await confirmRoleSwitch('guest'))) return;
    try {
      if (currentPair?.role === 'host' && pairBusy(currentPair)) {
        await tauri.core.invoke('pair_disconnect');
      }
      displayPair(await tauri.core.invoke<PairStatus>('pair_join', { code }));
      status.hidden = true;
    } catch (error) {
      showError(typeof error === 'string' ? error : '去找对方失败。', error);
    }
  })();
});

pairLeave.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    if (!(await confirmLeave())) return;
    try {
      displayPair(await tauri.core.invoke<PairStatus>('pair_disconnect'));
      status.hidden = true;
    } catch (error) {
      showError(typeof error === 'string' ? error : '离开失败。', error);
    }
  })();
});

pairCopy.addEventListener('click', () => {
  void (async () => {
    if (!tauri) return;
    try {
      const next = currentPair?.role === 'host'
        ? await tauri.core.invoke<PairStatus>('pair_create', { character: selectedCharacter() })
        : currentPair;
      if (!next?.code) return;
      displayPair(next);
      await copyText(next.code);
      displayPair(next, `${next.detail} 工位号已复制。`);
    } catch (error) {
      showError(typeof error === 'string' ? error : '复制失败。', error);
    }
  })();
});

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
