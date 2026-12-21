import { tauri } from './desktopApi';
import type { AiPreferences, AiSnapshot } from './aiReminders';

export async function loadAiSettings() {
  if (!tauri) return;
  const panel = document.querySelector<HTMLFieldSetElement>('#ai-settings')!;
  const status = panel.querySelector<HTMLElement>('[role=status]')!;
  const controls = [...panel.querySelectorAll<HTMLInputElement>('input[data-ai]')];
  const clear = panel.querySelector<HTMLButtonElement>('button')!;
  const api = tauri.core;
  let saved: AiPreferences;

  function display(state: AiSnapshot) {
    saved = state.preferences;
    for (const input of controls) {
      const key = input.dataset.ai as keyof AiPreferences;
      input.checked = saved[key];
      input.disabled = (key === 'reactions' || key === 'team') && !saved.codex && !saved.claude;
    }
    clear.disabled = !saved.codex && !saved.claude;
  }

  try {
    const snapshot = await api.invoke<AiSnapshot>('ai_status');
    if (!snapshot) return;
    display(snapshot);
    panel.hidden = false;
  } catch (error) {
    if (String(error).includes('ai_status')) return; // Older desktop backend.
    panel.hidden = false;
    panel.disabled = true;
    status.textContent = '无法读取 AI 联动设置，请检查本机事件通道。';
    return;
  }

  async function change(preferences?: AiPreferences) {
    panel.disabled = true;
    try {
      const next = preferences
        ? await api.invoke<AiSnapshot>('set_ai_preferences', { preferences })
        : await api.invoke<AiSnapshot>('clear_ai_sessions', { tool: null });
      display(next);
      status.textContent = preferences ? '已保存。' : '已清除桌宠提醒，原任务继续运行。';
    } catch {
      for (const input of controls) input.checked = saved[input.dataset.ai as keyof AiPreferences];
      status.textContent = '未能更新，请重试。';
    } finally {
      panel.disabled = false;
    }
  }

  for (const input of controls) {
    input.addEventListener('change', () => void change({ ...saved, [input.dataset.ai!]: input.checked }));
  }
  clear.addEventListener('click', () => void change());
}
