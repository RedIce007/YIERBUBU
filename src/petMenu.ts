import './petMenu.css';
import { tauri, type PetSettings } from './desktopApi';
import { hydrate, setLanguage, translate } from './i18n';

const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
const pause = document.querySelector<HTMLButtonElement>('#pause')!;

async function refresh() {
  if (!tauri) {
    hydrate();
    return;
  }
  const [paused, settings] = await Promise.all([
    tauri.core.invoke<boolean>('pet_menu_paused'),
    tauri.core.invoke<PetSettings>('get_pet_settings'),
  ]);
  setLanguage(settings.preferences.language);
  hydrate();
  pause.textContent = translate(paused ? 'menu.resume' : 'menu.pause');
  pause.dataset.action = paused ? 'resume' : 'pause';
}

function opened() {
  items[0].focus({ preventScroll: true });
  void refresh().catch(console.error);
}

function dismiss(action?: string) {
  void tauri?.core.invoke('close_pet_menu', { action: action ?? null }).catch(console.error);
}

for (const item of items) {
  item.addEventListener('click', () => {
    const action = item.dataset.action ?? '';
    if (action.startsWith('play:')) {
      void tauri?.core.invoke('play_pet_action', { kind: action.slice(5) }).catch(console.error);
      dismiss();
      return;
    }
    dismiss(action);
  });
}
document.addEventListener('keydown', event => {
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  switch (event.key) {
    case 'Escape':
    case 'Tab':
      event.preventDefault();
      dismiss();
      return;
    case 'Home': next = 0; break;
    case 'End': next = items.length - 1; break;
    case 'ArrowDown': next = (current + 1) % items.length; break;
    case 'ArrowUp': next = (current - 1 + items.length) % items.length; break;
    default: return;
  }
  event.preventDefault();
  items[next].focus();
});
document.addEventListener('contextmenu', event => event.preventDefault());
window.addEventListener('focus', opened);
if (document.hasFocus()) opened();
