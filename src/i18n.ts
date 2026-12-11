// 中英文展示的文案字典与页面翻译工具。所有界面文字都从这里取，切换语言后重新 hydrate 即可。
import type { Character } from './bearScene';

export type Language = 'zh' | 'en';

const messages: Record<string, { zh: string; en: string }> = {
  // 桌宠主窗口
  'app.title': { zh: '一二和布布敲键盘 · YIERBUBU', en: 'YIERBUBU · Desktop Pet' },
  'app.heading': { zh: '一二和布布敲键盘', en: 'Yier & Bubu Typing' },
  'app.characterGroup': { zh: '选择角色', en: 'Choose a character' },
  'app.keyProjection': { zh: '按键投影', en: 'Key projection' },
  'app.devicesFace': { zh: '键鼠朝向角色', en: 'Devices face the pet' },
  'app.canvasAlt': { zh: '一二坐在键盘和鼠标前', en: 'The pet sits in front of the keyboard and mouse' },
  'app.canvasFallback': {
    zh: '一二和布布的动画需要浏览器支持 Canvas。',
    en: 'This animation needs a browser with Canvas support.',
  },
  'app.hint': {
    zh: '移动鼠标、敲键盘、点按键帽，按住头顶揉一揉，或按住左脸颊捏一捏',
    en: 'Move the mouse, type on the keyboard, tap a keycap, hold the head to rub it, or hold the left cheek to pinch it',
  },
  'app.canvasTitle': {
    zh: '按住头顶揉一揉，按住左脸颊捏一捏，拖动身体或键盘移动桌宠，右键打开桌宠菜单',
    en: 'Hold the head to rub it, hold the left cheek to pinch it, drag the pet or keyboard to move it, right-click for the pet menu',
  },
  'app.canvasError': {
    zh: '一二和布布的画面需要 Canvas 2D、角色选择和按键状态提示。',
    en: 'The pet scene needs Canvas 2D, a character selector and a key status line.',
  },
  'app.menuError': { zh: '打开桌宠菜单失败', en: 'Could not open the pet menu' },
  'app.settingsError': { zh: '读取桌宠设置失败', en: 'Could not read the pet settings' },
  'app.frameError': { zh: '呈现桌宠帧失败', en: 'Could not present the pet frame' },

  // 角色名
  'character.一二': { zh: '一二', en: 'Yier' },
  'character.布布': { zh: '布布', en: 'Bubu' },
  'character.WorkBuddy': { zh: 'WorkBuddy', en: 'WorkBuddy' },
  'character.WorkBuddyBot': { zh: 'WorkBuddy 机器人', en: 'WorkBuddy Bot' },

  // 状态栏与无障碍标签
  'status.selected': { zh: '已选择{name}', en: 'Selected {name}' },
  'status.switching': { zh: '正在切换到{name}', en: 'Switching to {name}' },
  'status.exit': { zh: '{name}正在蹬桌下班', en: '{name} is heading home' },
  'status.entrance': { zh: '{name}正在从键盘后粗现', en: '{name} is popping out from behind the keyboard' },
  'status.handoff': { zh: '{name}正在交接给{to}', en: '{name} is handing over to {to}' },
  'status.pinching': { zh: '{name}正在被捏脸', en: '{name} is having its cheek pinched' },
  'status.sitting': { zh: '{name}坐在键盘和鼠标前', en: '{name} sits in front of the keyboard and mouse' },
  'status.keyDown': { zh: '{name}按下 {key} 键', en: '{name} pressed {key}' },
  'status.keyUp': { zh: '{name}松开 {key} 键', en: '{name} released {key}' },
  'status.rubbing': { zh: '正在揉{name}的头', en: 'Rubbing {name}\'s head' },
  'status.cheek': { zh: '正在捏{name}的脸', en: 'Pinching {name}\'s cheek' },

  // 输入法中英文角标
  'ime.zh': { zh: '输入法：中文输入', en: 'IME: Chinese input' },
  'ime.en': { zh: '输入法：英文输入', en: 'IME: English input' },

  // 待机动作
  'idle.fishing': { zh: '正在摸鱼', en: ' is slacking off' },
  'idle.phone': { zh: '正在偷偷玩手机', en: ' is secretly on the phone' },
  'idle.tea': { zh: '正在喝热茶', en: ' is sipping hot tea' },
  'idle.boba': { zh: '正在喝珍珠奶茶', en: ' is drinking bubble tea' },
  'idle.stretch': { zh: '正在伸懒腰', en: ' is stretching' },
  'idle.whistle': { zh: '正在吹口哨', en: ' is whistling' },
  'idle.makeup': { zh: '正在补妆', en: ' is touching up makeup' },
  'idle.nosePick': { zh: '正在抠鼻屎', en: ' is picking its nose' },
  'idle.sleep': { zh: '正在打瞌睡', en: ' is dozing off' },

  // 设置窗口
  'settings.title': { zh: '一二和布布 · 设置', en: 'YIERBUBU · Settings' },
  'settings.heading': { zh: '桌宠设置', en: 'Desktop pet settings' },
  'settings.language': { zh: '界面语言', en: 'Language' },
  'settings.appearance': { zh: '外观', en: 'Appearance' },
  'settings.character': { zh: '角色', en: 'Character' },
  'settings.scale': { zh: '尺寸', en: 'Size' },
  'settings.opacity': { zh: '透明度', en: 'Opacity' },
  'settings.window': { zh: '窗口', en: 'Window' },
  'settings.alwaysOnTop': { zh: '始终置顶', en: 'Always on top' },
  'settings.overFullscreen': {
    zh: '在全屏应用上方显示（隐藏程序坞图标）',
    en: 'Show above fullscreen apps (hide Dock icon)',
  },
  'settings.autostart': { zh: '开机自启动', en: 'Launch at login' },
  'settings.gameMode': { zh: '游戏模式', en: 'Game mode' },
  'settings.gameModeEnable': { zh: '开启', en: 'Enable' },
  'settings.gameModeActive': { zh: '已开启', en: 'Enabled' },
  'settings.interaction': { zh: '交互', en: 'Interaction' },
  'settings.keyProjection': { zh: '按键投影', en: 'Key projection' },
  'settings.numpad': { zh: '小键盘', en: 'Numpad' },
  'settings.deviceDirection': { zh: '键鼠方向', en: 'Device orientation' },
  'settings.imeIndicator': { zh: '显示输入法中英文', en: 'Show IME language' },
  'settings.directionForward': { zh: '正向', en: 'Normal' },
  'settings.directionReverse': { zh: '反向', en: 'Reversed' },
  'settings.globalInput': { zh: '全局键鼠同步', en: 'Global input sync' },
  'settings.notFromPet': { zh: '请从桌宠打开设置。', en: 'Open the settings from the desktop pet.' },
  'settings.loadError': { zh: '读取设置失败。', en: 'Could not load settings.' },
  'settings.saveError': { zh: '保存设置失败。', en: 'Could not save settings.' },
  'settings.input.readError': { zh: '读取键鼠同步状态失败。', en: 'Could not read the input sync status.' },
  'settings.input.updateError': { zh: '更新键鼠同步状态失败。', en: 'Could not update the input sync status.' },
  'settings.restarting': { zh: '正在请求 Windows 管理员权限…', en: 'Requesting Windows administrator rights…' },
  'settings.restartError': { zh: '无法重启 YIERBUBU，请重试。', en: 'Could not restart YIERBUBU. Please try again.' },
  'settings.dialogTitle': { zh: '是否重启 YIERBUBU 进入游戏模式？', en: 'Restart YIERBUBU in game mode?' },
  'settings.dialogDescription': {
    zh: '重启后，YIERBUBU 将以管理员身份运行。',
    en: 'After restarting, YIERBUBU will run as administrator.',
  },
  'settings.dialogCancel': { zh: '取消', en: 'Cancel' },
  'settings.dialogRestart': { zh: '重启', en: 'Restart' },
  'settings.input.pause': { zh: '暂停', en: 'Pause' },
  'settings.input.resume': { zh: '恢复', en: 'Resume' },
  'settings.input.request': { zh: '请求授权', en: 'Grant access' },
  'settings.input.retry': { zh: '重试', en: 'Retry' },
  'settings.input.running': { zh: '桌宠可在后台响应键鼠。', en: 'The pet can respond to input in the background.' },
  'settings.input.paused': { zh: '全局键鼠同步已暂停。', en: 'Global input sync is paused.' },
  'settings.input.needsPermission': {
    zh: '请在系统设置的「隐私与安全性 → 输入监控」中允许 YIERBUBU。若系统提示，请重新打开应用。',
    en: 'Allow YIERBUBU in System Settings › Privacy & Security › Input Monitoring. If prompted, reopen the app.',
  },
  'settings.input.unavailable': {
    zh: '暂时无法开启键鼠同步，请重试或重新打开应用。',
    en: 'Input sync is temporarily unavailable. Try again or reopen the app.',
  },
  'settings.input.unsupported': {
    zh: '全局键鼠同步需要 macOS 10.15 或更高版本。',
    en: 'Global input sync needs macOS 10.15 or later.',
  },
  'settings.input.linuxRunning': {
    zh: 'X11 全局键鼠同步已就绪，可通过桌宠右键菜单暂停。',
    en: 'X11 global input sync is ready. Pause it from the pet right-click menu.',
  },
  'settings.input.linuxWayland': {
    zh: '当前为 Wayland 会话，仅响应桌宠窗口内的键鼠。要在其他应用输入时同步动作，请注销后在登录界面选择「Ubuntu on Xorg」。窗口置顶和位置恢复也可能受 Wayland 限制。',
    en: 'This is a Wayland session, so only input inside the pet window is captured. Log out and choose “Ubuntu on Xorg” at the login screen to sync input from other apps. Always-on-top and position restore may also be limited under Wayland.',
  },
  'settings.input.linuxUnavailable': {
    zh: '无法启动全局键鼠同步。请确认使用「Ubuntu on Xorg」会话，并已安装 libx11-6 和 libxi6，然后重新打开应用。',
    en: 'Global input sync could not start. Make sure you are on an “Ubuntu on Xorg” session with libx11-6 and libxi6 installed, then reopen the app.',
  },

  // 右键快捷菜单
  'menu.label': { zh: '桌宠快捷菜单', en: 'Pet quick menu' },
  'menu.settings': { zh: '设置…', en: 'Settings…' },
  'menu.actions': { zh: '动作 ▸', en: 'Actions ▸' },
  'menu.actionsLabel': { zh: '动作', en: 'Actions' },
  'menu.tea': { zh: '喝茶', en: 'Tea' },
  'menu.boba': { zh: '奶茶', en: 'Bubble tea' },
  'menu.stretch': { zh: '伸懒腰', en: 'Stretch' },
  'menu.whistle': { zh: '吹口哨', en: 'Whistle' },
  'menu.style': { zh: '打扮', en: 'Get styled' },
  'menu.fishing': { zh: '摸鱼', en: 'Slack off' },
  'menu.phone': { zh: '玩手机', en: 'Phone time' },
  'menu.sleep': { zh: '睡觉', en: 'Sleep' },
  'menu.hide': { zh: '隐藏桌宠', en: 'Hide pet' },
  'menu.pause': { zh: '暂停键鼠响应', en: 'Pause input sync' },
  'menu.resume': { zh: '恢复键鼠响应', en: 'Resume input sync' },
  'menu.enablePassThrough': { zh: '开启鼠标穿透', en: 'Enable click-through' },
  'menu.reset': { zh: '重置位置', en: 'Reset position' },
  'menu.quit': { zh: '退出', en: 'Quit' },
};

let language: Language = 'zh';

export function getLanguage(): Language {
  return language;
}

export function setLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
}

export function translate(key: string): string {
  return messages[key]?.[language] ?? key;
}

export function format(key: string, values: Record<string, string | number>): string {
  return translate(key).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}

export function characterName(character: Character): string {
  return translate(`character.${character}`);
}

export function idleLabel(character: Character, kind: string): string {
  // 中文习惯把「正在…」接在角色名后，英文则是「Yier is …」，所以英文文案自带前导空格。
  return `${characterName(character)}${translate(`idle.${kind}`)}`;
}

// 按 data-i18n / data-i18n-title / data-i18n-aria 把当前语言写回页面。
export function hydrate(root: ParentNode = document): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = translate(element.dataset.i18n!);
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    element.title = translate(element.dataset.i18nTitle!);
  }
  for (const element of root.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    element.setAttribute('aria-label', translate(element.dataset.i18nAria ?? ''));
  }
  const pageTitle = document.documentElement.dataset.pageTitle;
  if (pageTitle) document.title = translate(pageTitle);
}
