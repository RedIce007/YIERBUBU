import './settings.css';
import { tauri, type LinuxInputStatus, type MacosInputStatus, type PetPreferences, type PetSettings, type PreferenceChange } from './desktopApi';
import { hydrate, setLanguage, translate, type Language } from './i18n';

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
const linuxInputStatus = document.querySelector<HTMLParagraphElement>('#linux-input-status')!;
const linuxInputLabels: Record<LinuxInputStatus, string> = {
  running: 'settings.input.linuxRunning',
  wayland: 'settings.input.linuxWayland',
  unavailable: 'settings.input.linuxUnavailable',
};
const macosInputLabels: Record<MacosInputStatus, { action?: string; detail: string }> = {
  running: { action: 'settings.input.pause', detail: 'settings.input.running' },
  paused: { action: 'settings.input.resume', detail: 'settings.input.paused' },
  needsPermission: {
    action: 'settings.input.request',
    detail: 'settings.input.needsPermission',
  },
  unavailable: { action: 'settings.input.retry', detail: 'settings.input.unavailable' },
  unsupported: { detail: 'settings.input.unsupported' },
};
let macosInputState: MacosInputStatus | undefined;
let linuxInputState: LinuxInputStatus | undefined;
let lastErrorKey: string | undefined;
let macosInputUpdating = false;
let macosInputRefreshPending = false;
let saving = Promise.resolve();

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

function showError(messageKey: string, error?: unknown): void {
  if (error) console.error(messageKey, error);
  lastErrorKey = messageKey;
  status.textContent = translate(messageKey);
  status.hidden = false;
}

function applyLanguage(language: Language): void {
  setLanguage(language);
  hydrate();
  displayMacosInput(macosInputState);
  linuxInputStatus.textContent = linuxInputState === undefined ? '' : translate(linuxInputLabels[linuxInputState]);
  if (lastErrorKey && !status.hidden) status.textContent = translate(lastErrorKey);
  void tauri?.window.getCurrentWindow().setTitle(translate('settings.title')).catch(() => {});
}

// 支持 ?lang=en 预览英文界面；正式运行时语言来自桌宠偏好设置。
applyLanguage(new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh');

async function loadSettings(): Promise<void> {
  if (!tauri) {
    showError('settings.notFromPet');
    return;
  }
  try {
    const { preferences, autostart, gameMode: gameModeEnabled, macosInput, overFullscreen, linuxInput } =
      await tauri.core.invoke<PetSettings>('get_pet_settings');
    applyLanguage(preferences.language);
    displayPreferences(preferences, autostart, overFullscreen);
    displayMacosInput(macosInput);
    gameMode.hidden = gameModeEnabled === undefined;
    gameModeAction.hidden = gameModeEnabled === true;
    gameModeActive.hidden = gameModeEnabled !== true;
    linuxInputState = linuxInput;
    linuxInputStatus.hidden = linuxInput === undefined;
    linuxInputStatus.textContent = linuxInput === undefined ? '' : translate(linuxInputLabels[linuxInput]);
    fields.disabled = false;
  } catch (error) {
    showError('settings.loadError', error);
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
  gameModeStatus.textContent = translate('settings.restarting');
  try {
    await saving;
    await tauri.core.invoke('restart_in_game_mode');
  } catch (error) {
    gameModeStatus.textContent = typeof error === 'string' ? error : translate('settings.restartError');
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
  macosInputAction.textContent = action === undefined ? '' : translate(action);
  macosInputStatus.textContent = translate(detail);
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
    showError(refreshing ? 'settings.input.readError' : 'settings.input.updateError', error);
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
      return {
        kind: 'character',
        value: input.value === '布布' || input.value === 'WorkBuddy' || input.value === 'WorkBuddyBot'
          ? input.value : '一二',
      };
    case 'language':
      return { kind: 'language', value: input.value === 'en' ? 'en' : 'zh' };
    case 'alwaysOnTop':
      return { kind: 'alwaysOnTop', value: input.checked };
    case 'keyProjection':
      return { kind: 'keyProjection', value: input.checked };
    case 'numpad':
      return { kind: 'numpad', value: input.checked };
    case 'imeIndicator':
      return { kind: 'imeIndicator', value: input.checked };
    case 'autostart':
    case 'overFullscreen':
      return { kind: input.name, value: input.checked };
  }
}

async function savePreference(change: PreferenceChange): Promise<void> {
  try {
    await tauri?.core.invoke('set_pet_preference', { change });
    lastErrorKey = undefined;
    status.hidden = true;
  } catch (error) {
    showError('settings.saveError', error);
  }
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
      // 拖动快于设置更新时，跳过中间值，保留最后一次选择。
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
  // 语言切换立即生效，不用等保存结果。
  if (change.kind === 'language') applyLanguage(change.value);
  saving = saving.then(() => savePreference(change));
});

void loadSettings();
