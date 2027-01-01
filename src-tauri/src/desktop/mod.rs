mod language;
mod pet_menu;
mod positioning;
mod preferences;
mod selection;
mod settings;
#[cfg(test)]
mod tests;
mod tray_icon;
mod tray_menu;
mod visibility;
#[cfg(windows)]
mod windows_topmost;

use std::{
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    OnceLock,
};

#[cfg(windows)]
use tauri::tray::TrayIcon;
use tauri::{
    async_runtime::{self, JoinHandle},
    App, AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WebviewWindow,
    WebviewWindowBuilder,
};

pub use self::language::Language;
pub use self::preferences::*;
pub use self::selection::*;
use self::tray_menu::{click_through_label, handle_menu_event, setup_tray, TrayItems};
pub use self::tray_menu::{run_menu_action, MenuAction};
#[cfg(target_os = "linux")]
use self::tray_menu::{setup_context_menu, ContextMenu};
use self::visibility::{set_visible, sync_pass_through_hover};
use crate::character_packs::store::CharacterPackStore;
#[cfg(target_os = "macos")]
use crate::pet_input::macos;

pub use self::pet_menu::*;
pub use self::positioning::remember_position;
#[cfg(target_os = "macos")]
pub use self::positioning::screens_changed;
pub use self::settings::{Character, PreferenceChange, TrayIconStyle, UpdateMode};
use serde::Deserialize;

#[cfg(any(windows, target_os = "macos"))]
use self::pet_menu::PetMenuAnchor;
#[cfg(target_os = "macos")]
use self::positioning::restore_macos_position;
#[cfg(not(target_os = "macos"))]
use self::positioning::{reachable_position, reset_position};
use self::positioning::{SCENE_TOP, STAGE_HEIGHT};
use self::settings::{resolve_saved_selection, SettingsFile};

#[cfg(target_os = "macos")]
const MACOS_SETTINGS_HEIGHT: f64 = 908.0;

fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

struct SavedPartnerZoom {
    size: LogicalSize<f64>,
    position: PhysicalPosition<i32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartnerZoomAnchor {
    from_x: f64,
    from_y: f64,
    to_x: f64,
    to_y: f64,
}

fn partner_anchor_position(
    current: PhysicalPosition<i32>,
    factor: f64,
    anchor: &PartnerZoomAnchor,
) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
        (current.x as f64 + (anchor.from_x - anchor.to_x) * factor).round() as i32,
        (current.y as f64 + (anchor.from_y - anchor.to_y) * factor).round() as i32,
    )
}

fn resize_partner_window(
    window: &WebviewWindow,
    size: LogicalSize<f64>,
    desired: PhysicalPosition<i32>,
) -> Result<(), String> {
    positioning::resize_window(window, size).map_err(|error| error.to_string())?;
    let position = if let Ok(Some(monitor)) = window.current_monitor() {
        let area = monitor.work_area();
        let physical = size.to_physical::<i32>(monitor.scale_factor());
        PhysicalPosition::new(
            desired.x.clamp(
                area.position.x,
                area.position.x + (area.size.width as i32 - physical.width).max(0),
            ),
            desired.y.clamp(
                area.position.y,
                area.position.y + (area.size.height as i32 - physical.height).max(0),
            ),
        )
    } else {
        desired
    };
    window.set_position(position).map_err(|error| error.to_string())
}

pub struct Desktop {
    file: Mutex<SettingsFile>,
    pack_store: CharacterPackStore,
    selection_version: AtomicU64,
    request_seq: AtomicU64,
    pending_selection: Mutex<Option<CharacterActivationRequest>>,
    activating_selection: Mutex<Option<(CharacterActivationRequest, Instant)>>,
    selection_fallback_reason: Mutex<Option<String>>,
    exit_notify: std::sync::Arc<tokio::sync::Notify>,
    base_size: LogicalSize<f64>,
    partner_zoom: Mutex<Option<SavedPartnerZoom>>,
    settings_window: Mutex<()>,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    visible: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    paused: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    team_active: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    partner_present: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    click_through: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    pass_through_hover: Mutex<Option<JoinHandle<()>>>,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    settings_focused: AtomicBool,
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    tray_items: OnceLock<TrayItems>,
    dark_tray: AtomicBool,
    #[cfg(any(windows, target_os = "macos"))]
    pet_menu_window: Mutex<()>,
    #[cfg(any(windows, target_os = "macos"))]
    pet_menu_anchor: Mutex<Option<PetMenuAnchor>>,
    #[cfg(any(windows, target_os = "macos"))]
    pet_menu_layout_seq: AtomicU64,
    #[cfg(any(windows, target_os = "macos"))]
    pet_menu_expand_left: AtomicBool,
    #[cfg(any(windows, target_os = "macos"))]
    pet_menu_focused: AtomicBool,
    #[cfg(target_os = "linux")]
    context_menu: Mutex<Option<ContextMenu>>,
    #[cfg(windows)]
    always_on_top: AtomicBool,
    #[cfg(windows)]
    pending_suspend: Mutex<Option<JoinHandle<()>>>,
    #[cfg(windows)]
    pending_topmost_recheck: Mutex<Option<JoinHandle<()>>>,
}

impl Desktop {
    fn size(&self, scale: u16) -> LogicalSize<f64> {
        let factor = f64::from(scale) / 100.0;
        LogicalSize::new(
            self.base_size.width * factor,
            self.base_size.height * factor * (1.0 + SCENE_TOP / STAGE_HEIGHT),
        )
    }

    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    pub fn input_enabled(&self) -> bool {
        self.visible.load(Ordering::Relaxed)
            && !self.paused.load(Ordering::Relaxed)
            && !self.settings_focused.load(Ordering::Relaxed)
    }

    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    fn pass_through_active(&self) -> bool {
        self.click_through.load(Ordering::Relaxed) && self.visible.load(Ordering::Relaxed)
    }

    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    fn input_enabled(&self) -> bool {
        true
    }

    #[cfg(target_os = "macos")]
    pub fn macos_over_fullscreen(&self) -> bool {
        lock_unpoisoned(&self.file).saved.macos_over_fullscreen
    }

    pub fn update_mode(&self) -> UpdateMode {
        lock_unpoisoned(&self.file).saved.preferences.update_mode
    }

    pub fn ignored_update_version(&self) -> Option<String> {
        lock_unpoisoned(&self.file)
            .saved
            .ignored_update_version
            .clone()
    }

    pub fn set_ignored_update_version(&self, version: Option<String>) -> Result<(), String> {
        let mut file = lock_unpoisoned(&self.file);
        let previous = file.saved.ignored_update_version.clone();
        if previous == version {
            return Ok(());
        }
        file.saved.ignored_update_version = version;
        if let Some(task) = file.pending_save.take() {
            task.abort();
        }
        if let Err(error) = file.save() {
            file.saved.ignored_update_version = previous;
            return Err(error.to_string());
        }
        Ok(())
    }
}

#[tauri::command]
pub fn set_pet_team_active(
    window: WebviewWindow,
    active: bool,
    partner_present: Option<bool>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("窗口无权更新协作状态".into());
    }
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        let present = partner_present.unwrap_or(active) || active;
        let app = window.app_handle();
        let desktop = app.state::<Desktop>();
        let active_changed = desktop.team_active.swap(active, Ordering::Relaxed) != active;
        let present_changed = desktop.partner_present.swap(present, Ordering::Relaxed) != present;
        if active_changed || present_changed {
            #[cfg(target_os = "linux")]
            let _ = tray_menu::rebuild_linux_context_menu(app, &desktop);
            #[cfg(any(windows, target_os = "macos"))]
            let _ = app.emit("pet-team-state", active);
        }
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let _ = (active, partner_present);
    Ok(())
}

/// 悬挂贴图的挂钩顶部中心，以窗口客户区为原点的逻辑像素坐标。
#[derive(Deserialize)]
pub struct DragHook {
    pub x: f64,
    pub y: f64,
}

#[tauri::command]
pub fn start_pet_dragging(
    window: WebviewWindow,
    hook: Option<DragHook>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Ok(());
    }
    #[cfg(windows)]
    {
        use windows::Win32::{
            Foundation::{HWND, LPARAM, POINT, WPARAM},
            UI::{
                Input::KeyboardAndMouse::{
                    GetAsyncKeyState, ReleaseCapture, VK_LBUTTON, VK_RBUTTON,
                },
                WindowsAndMessaging::{
                    GetCursorPos, GetSystemMetrics, PostMessageW, SetWindowPos, HTCAPTION,
                    SM_SWAPBUTTON, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, WM_NCLBUTTONDOWN,
                },
            },
        };
        let hwnd = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
        let hook = hook.map(|DragHook { x, y }| {
            let factor = window.scale_factor().unwrap_or(1.0);
            (x * factor, y * factor)
        });
        window
            .run_on_main_thread(move || unsafe {
                let primary_button = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
                    VK_RBUTTON
                } else {
                    VK_LBUTTON
                };
                if GetAsyncKeyState(i32::from(primary_button.0)) >= 0 {
                    return;
                }
                let mut pos = POINT::default();
                let _ = GetCursorPos(&mut pos);
                if let Some((hook_x, hook_y)) = hook {
                    let _ = SetWindowPos(
                        HWND(hwnd as *mut _),
                        None,
                        pos.x - hook_x.round() as i32,
                        pos.y - hook_y.round() as i32,
                        0,
                        0,
                        SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                    );
                }
                let lparam =
                    LPARAM(((pos.x as u16 as usize) | ((pos.y as u16 as usize) << 16)) as isize);
                let _ = ReleaseCapture();
                let _ = PostMessageW(
                    Some(HWND(hwnd as *mut _)),
                    WM_NCLBUTTONDOWN,
                    WPARAM(HTCAPTION as usize),
                    lparam,
                );
            })
            .map_err(|error| error.to_string())?;
        watch_drag_release(&window);
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let _ = hook;
        return crate::dock_menu::start_drag(&window).map_err(|error| error.to_string());
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = hook;
        window.start_dragging().map_err(|error| error.to_string())
    }
}

/// 系统拖动循环会吞掉鼠标抬起事件，轮询主键松开后通知前端退出悬挂动效。
#[cfg(windows)]
fn watch_drag_release(window: &WebviewWindow) {
    use windows::Win32::{
        Foundation::HWND,
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::{GetSystemMetrics, IsWindow, SM_SWAPBUTTON},
        },
    };
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let hwnd = handle.0 as isize;
    let app = window.app_handle().clone();
    std::thread::spawn(move || unsafe {
        let hwnd = HWND(hwnd as *mut _);
        let primary_button = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
            VK_RBUTTON
        } else {
            VK_LBUTTON
        };
        let started = Instant::now();
        let mut was_down = false;
        loop {
            if !IsWindow(Some(hwnd)).as_bool() {
                return;
            }
            if GetAsyncKeyState(i32::from(primary_button.0)) < 0 {
                was_down = true;
            } else if was_down || started.elapsed() > Duration::from_millis(400) {
                break;
            }
            std::thread::sleep(Duration::from_millis(16));
        }
        let _ = app.emit("pet-drag-ended", ());
    });
}

#[tauri::command]
pub fn hide_pet_window(window: WebviewWindow, desktop: State<'_, Desktop>) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从桌宠主窗口隐藏".into());
    }
    set_visible(&window, &desktop, false).map_err(|e| e.to_string())
}

/// 双人帮忙期间临时加宽桌宠窗口；按主角锚点调整位置，结束后恢复原尺寸并保留拖拽后的位置。
#[tauri::command]
pub fn set_partner_zoom(
    window: WebviewWindow,
    desktop: State<'_, Desktop>,
    active: bool,
    width: f64,
    height: f64,
    anchor: Option<PartnerZoomAnchor>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("窗口无权调整双人放大尺寸".into());
    }
    if active {
        if lock_unpoisoned(&desktop.partner_zoom).is_some() {
            return Ok(());
        }
        let factor = window.scale_factor().map_err(|error| error.to_string())?;
        let current_size = window.inner_size().map_err(|error| error.to_string())?;
        let current_position = window.outer_position().map_err(|error| error.to_string())?;
        let logical_size: LogicalSize<f64> = current_size.to_logical(factor);

        let mut target_width = if width.is_finite() && width > 0.0 { width } else { logical_size.width * 2.0 };
        let mut target_height = if height.is_finite() && height > 0.0 { height } else { logical_size.height * 1.3 };
        if let Ok(Some(monitor)) = window.current_monitor() {
            let area = monitor.work_area();
            let max_w = area.size.width as f64 / monitor.scale_factor() - 16.0;
            let max_h = area.size.height as f64 / monitor.scale_factor() - 16.0;
            let shrink = (max_w / target_width).min(max_h / target_height).min(1.0);
            target_width *= shrink;
            target_height *= shrink;
        }

        lock_unpoisoned(&desktop.partner_zoom).replace(SavedPartnerZoom {
            size: logical_size,
            position: current_position,
        });

        let desired = if let Some(anchor) = anchor.as_ref().filter(|anchor| {
            [anchor.from_x, anchor.from_y, anchor.to_x, anchor.to_y]
                .into_iter()
                .all(f64::is_finite)
        }) {
            partner_anchor_position(current_position, factor, anchor)
        } else {
            let center_x = current_position.x as f64 + current_size.width as f64 / 2.0;
            let center_y = current_position.y as f64 + current_size.height as f64 / 2.0;
            PhysicalPosition::new(
                (center_x - target_width * factor / 2.0).round() as i32,
                (center_y - target_height * factor / 2.0).round() as i32,
            )
        };
        resize_partner_window(&window, LogicalSize::new(target_width, target_height), desired)
    } else {
        let Some(saved) = lock_unpoisoned(&desktop.partner_zoom).take() else {
            return Ok(());
        };
        let factor = window.scale_factor().map_err(|error| error.to_string())?;
        let current = window.outer_position().map_err(|error| error.to_string())?;
        let desired = if let Some(anchor) = anchor.as_ref().filter(|anchor| {
            [anchor.from_x, anchor.from_y, anchor.to_x, anchor.to_y]
                .into_iter()
                .all(f64::is_finite)
        }) {
            partner_anchor_position(current, factor, anchor)
        } else {
            saved.position
        };
        resize_partner_window(&window, saved.size, desired)
    }
}

#[tauri::command]
pub async fn open_pet_settings(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    if !matches!(window.label(), "main" | "pet-menu" | "settings") {
        return Err("窗口无权打开设置".into());
    }
    async_runtime::spawn_blocking(move || show_settings(&app))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

/** 打开或复用设置窗口。 */
fn show_settings(app: &AppHandle) -> tauri::Result<()> {
    let desktop = app.state::<Desktop>();
    let _opening = lock_unpoisoned(&desktop.settings_window);
    if let Some(window) = app.get_webview_window("settings") {
        let was_hidden = !window.is_visible().unwrap_or(true);
        #[cfg(target_os = "macos")]
        crate::dock_menu::set_overlay(&window, desktop.macos_over_fullscreen())?;
        window.unminimize()?;
        window.show()?;
        if was_hidden {
            let _ = window.emit("pet-settings-shown", ());
        }
        return window.set_focus();
    }

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "settings")
        .expect("desktop settings window is configured");
    let builder = WebviewWindowBuilder::from_config(app, config)?
        .title(desktop.language().text(&config.title));
    #[cfg(target_os = "macos")]
    let builder = builder.inner_size(config.width, MACOS_SETTINGS_HEIGHT);
    #[cfg(windows)]
    let builder = {
        let tray = app
            .tray_by_id("pet-tray")
            .expect("Windows tray is configured");
        builder.owner_raw(tray_owner(&tray)?)
    };
    let window = builder.build()?;
    #[cfg(target_os = "macos")]
    crate::dock_menu::set_overlay(&window, desktop.macos_over_fullscreen())?;
    window.show()?;
    window.set_focus()
}

#[cfg(windows)]
fn clear_window_border(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
        };
        let color = DWMWA_COLOR_NONE;
        let _ = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                std::ptr::from_ref(&color).cast(),
                std::mem::size_of_val(&color) as u32,
            )
        };
    }
}

#[cfg(windows)]
fn tray_owner(tray: &TrayIcon) -> tauri::Result<windows::Win32::Foundation::HWND> {
    let owner = tray.with_inner_tray_icon(|icon| icon.window_handle() as usize)?;
    Ok(windows::Win32::Foundation::HWND(owner as *mut _))
}

#[cfg(target_os = "macos")]
fn set_over_fullscreen(app: &AppHandle, enabled: bool) -> tauri::Result<()> {
    app.set_activation_policy(if enabled {
        tauri::ActivationPolicy::Accessory
    } else {
        tauri::ActivationPolicy::Regular
    })?;
    for label in ["main", "pet-menu", "settings", "update"] {
        if let Some(window) = app.get_webview_window(label) {
            crate::dock_menu::set_overlay(&window, enabled)?;
        }
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn with_launch_policy(mut app: App) -> App {
    let over_fullscreen = app.path().app_config_dir().is_ok_and(|directory| {
        SettingsFile::load(directory.join("desktop.json"))
            .saved
            .macos_over_fullscreen
    });
    if over_fullscreen {
        app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    }
    app
}

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
pub fn set_settings_focus(app: &AppHandle, focused: bool) {
    let desktop = app.state::<Desktop>();
    if desktop.settings_focused.swap(focused, Ordering::Relaxed) != focused {
        let _ = app.emit_to("main", "pet-input-enabled", desktop.input_enabled());
    }
}

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .expect("desktop pet window is configured")
        .clone();
    let mut file = SettingsFile::load(app.path().app_config_dir()?.join("desktop.json"));
    let pack_store = CharacterPackStore::new(app.path().app_data_dir()?.join("character-packs"));
    let resolution = resolve_saved_selection(&mut file.saved, &pack_store);
    #[cfg(target_os = "macos")]
    let (version_changed, previous_install) = {
        let version = env!("CARGO_PKG_VERSION");
        let changed = file.saved.last_launch_version.as_deref() != Some(version);
        file.saved.last_launch_version = Some(version.to_owned());
        (changed, file.path.exists())
    };
    #[cfg(not(target_os = "macos"))]
    let version_changed = false;
    if resolution.repaired || version_changed {
        if let Err(err) = file.save() {
            eprintln!("failed to save startup settings: {err}");
        }
    }
    let initial = file.saved.preferences.clone();
    let position = file.saved.position;
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    let click_through = file.saved.click_through;
    #[cfg(target_os = "macos")]
    let macos_input_paused = file.saved.macos_input_paused;
    #[cfg(target_os = "macos")]
    let macos_over_fullscreen = file.saved.macos_over_fullscreen;
    app.manage(Desktop {
        file: Mutex::new(file),
        pack_store,
        selection_version: AtomicU64::new(1),
        request_seq: AtomicU64::new(0),
        pending_selection: Mutex::new(None),
        activating_selection: Mutex::new(None),
        selection_fallback_reason: Mutex::new(resolution.fallback_reason),
        exit_notify: std::sync::Arc::new(tokio::sync::Notify::new()),
        base_size: LogicalSize::new(config.width, config.height),
        partner_zoom: Mutex::new(None),
        settings_window: Mutex::new(()),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        visible: AtomicBool::new(true),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        paused: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        team_active: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        partner_present: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        click_through: AtomicBool::new(click_through),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        pass_through_hover: Mutex::new(None),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        settings_focused: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        tray_items: OnceLock::new(),
        dark_tray: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos"))]
        pet_menu_window: Mutex::new(()),
        #[cfg(any(windows, target_os = "macos"))]
        pet_menu_anchor: Mutex::new(None),
        #[cfg(any(windows, target_os = "macos"))]
        pet_menu_layout_seq: AtomicU64::new(0),
        #[cfg(any(windows, target_os = "macos"))]
        pet_menu_expand_left: AtomicBool::new(false),
        #[cfg(any(windows, target_os = "macos"))]
        pet_menu_focused: AtomicBool::new(false),
        #[cfg(target_os = "linux")]
        context_menu: Mutex::new(None),
        #[cfg(windows)]
        always_on_top: AtomicBool::new(initial.always_on_top),
        #[cfg(windows)]
        pending_suspend: Mutex::new(None),
        #[cfg(windows)]
        pending_topmost_recheck: Mutex::new(None),
    });

    let size = app.state::<Desktop>().size(initial.scale);
    #[cfg(target_os = "linux")]
    {
        config.skip_taskbar = true;
    }
    #[cfg(windows)]
    {
        config.min_width = Some(1.0);
        config.min_height = Some(1.0);
    }
    config.width = size.width;
    config.height = size.height;
    config.always_on_top = initial.always_on_top;
    config.visible = false;
    #[cfg(windows)]
    let tray = app
        .tray_by_id("pet-tray")
        .expect("Windows tray is configured");
    #[cfg(windows)]
    let window = {
        const STAGE: &str = "create main window and WebView2";
        crate::game_mode::log_startup(STAGE, "begin");
        let window = WebviewWindowBuilder::from_config(app, &config)
            .and_then(WebviewWindowBuilder::build)
            .unwrap_or_else(|error| crate::game_mode::fail_startup(STAGE, &error));
        crate::game_mode::log_startup(STAGE, "ok");
        window
    };
    #[cfg(not(windows))]
    let window = {
        let builder = WebviewWindowBuilder::from_config(app, &config)?;
        #[cfg(target_os = "macos")]
        let builder = builder.visible_on_all_workspaces(true);
        builder.build()?
    };
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::{BinExt, WidgetExt};

        if let Some(content) = window.gtk_window()?.child() {
            content.set_size_request(1, 1);
        }
        crate::linux_presentation::install(&window, !crate::pet_input::linux::is_wayland())?;
    }
    #[cfg(windows)]
    clear_window_border(&window);
    #[cfg(target_os = "macos")]
    let result = restore_macos_position(&window, position, size);
    #[cfg(not(target_os = "macos"))]
    let result = match position.and_then(|p| reachable_position(&window, p, size)) {
        Some(at) => window.set_position(at),
        _ => reset_position(&window, size),
    };
    if let Err(error) = result {
        eprintln!("failed to restore pet position: {error}");
    }
    #[cfg(windows)]
    if let Err(error) = window.set_size(size) {
        eprintln!("failed to apply initial pet size: {error}");
    }
    #[cfg(windows)]
    setup_tray(app, &tray)?;
    #[cfg(target_os = "macos")]
    if let Some(tray) = app.tray_by_id("pet-tray") {
        setup_tray(app, &tray)?;
    }
    #[cfg(target_os = "linux")]
    {
        let tray = app
            .tray_by_id("pet-tray")
            .expect("Linux tray is configured");
        setup_tray(app, &tray)?;
    }
    tray_icon::setup(app.handle(), &window, initial.tray_icon_style);
    #[cfg(target_os = "linux")]
    setup_context_menu(app)?;
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    app.on_menu_event(handle_menu_event);
    #[cfg(target_os = "macos")]
    {
        for config in app
            .config()
            .app
            .windows
            .iter()
            .filter(|c| matches!(c.label.as_str(), "settings" | "pet-menu"))
        {
            let builder = WebviewWindowBuilder::from_config(app, config)?
                .title(initial.language.text(&config.title))
                .visible(false)
                .focused(false);
            if config.label == "settings" {
                builder
                    .inner_size(config.width, MACOS_SETTINGS_HEIGHT)
                    .build()?;
            } else {
                builder.visible_on_all_workspaces(true).build()?;
            }
        }
    }
    #[cfg(target_os = "macos")]
    if macos_over_fullscreen {
        set_over_fullscreen(app.handle(), true)?;
    } else if let Some(settings) = app.get_webview_window("settings") {
        crate::dock_menu::set_overlay(&settings, false)?;
    }
    #[cfg(target_os = "macos")]
    crate::dock_menu::install(app.handle(), &window);
    #[cfg(target_os = "linux")]
    app.manage(crate::pet_input::linux::PetInput::start(
        app.handle().clone(),
    ));
    window.show()?;
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    if click_through {
        if let Err(error) = window.set_ignore_cursor_events(true) {
            eprintln!("failed to restore click-through: {error}");
            let desktop = app.state::<Desktop>();
            desktop.click_through.store(false, Ordering::Relaxed);
            if let Some(items) = desktop.tray_items.get() {
                let _ = items
                    .click_through
                    .set_text(desktop.language().text(click_through_label(false)));
            }
        } else {
            sync_pass_through_hover(app.handle());
        }
    }
    #[cfg(windows)]
    {
        windows_topmost::ensure_tool_window_style(&window);
        if initial.always_on_top {
            windows_topmost::reassert_topmost(&window);
        }
        windows_topmost::install(app.handle().clone());
    }
    #[cfg(windows)]
    match crate::pet_input::PetInput::start(app.handle().clone()) {
        Ok(input) => {
            app.manage(input);
        }
        Err(error) => eprintln!("failed to start Windows background input: {error}"),
    }
    #[cfg(target_os = "macos")]
    {
        let status = macos::sync(app.handle(), macos_input_paused);
        if previous_install && version_changed && matches!(status, macos::InputStatus::NeedsPermission) {
            // An ad-hoc signature can change the TCC identity on upgrade.
            let handle = app.handle().clone();
            async_runtime::spawn_blocking(move || show_settings(&handle));
        }
    }
    if let Ok(position) = window.outer_position() {
        remember_position(app.handle(), position);
    }
    crate::updater::schedule_startup_check(app.handle());
    Ok(())
}

fn schedule_settings_save(app: &AppHandle, file: &mut SettingsFile) {
    if let Some(task) = file.pending_save.take() {
        task.abort();
    }
    let app = app.clone();
    file.pending_save = Some(async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if let Some(desktop) = app.try_state::<Desktop>() {
            lock_unpoisoned(&desktop.file).flush_pending();
        }
    }));
}

#[cfg(target_os = "macos")]
pub fn pet_needs_recovery(app: &AppHandle) -> bool {
    app.try_state::<Desktop>().is_some_and(|desktop| {
        !desktop.visible.load(Ordering::Relaxed) || desktop.click_through.load(Ordering::Relaxed)
    })
}

pub fn focus_existing(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    if let Some(desktop) = app.try_state::<Desktop>() {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        if desktop.click_through.load(Ordering::Relaxed) {
            if let Err(error) = run_menu_action(app, MenuAction::DisablePassThrough) {
                eprintln!("恢复桌宠点击失败: {error}");
            }
        }
        let _ = set_visible(&window, &desktop, true);
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let _ = window.show();
    let _ = window.unminimize();
    #[cfg(windows)]
    {
        // Restoring a minimized window recalculates tao's extended styles and can bring back WS_EX_APPWINDOW.
        windows_topmost::ensure_tool_window_style(&window);
        if app
            .try_state::<Desktop>()
            .is_some_and(|desktop| desktop.always_on_top.load(Ordering::Relaxed))
        {
            windows_topmost::reassert_topmost(&window);
        }
    }
    let _ = window.set_focus();
}

pub fn prepare_for_update_exit(app: &AppHandle) {
    #[cfg(windows)]
    shutdown_windows_topmost(app);
    #[cfg(windows)]
    if let Some(input) = app.try_state::<crate::pet_input::PetInput>() {
        input.stop();
    }
    #[cfg(target_os = "macos")]
    crate::pet_input::macos::stop();
    #[cfg(target_os = "linux")]
    if let Some(input) = app.try_state::<crate::pet_input::linux::PetInput>() {
        input.stop();
    }
    flush_settings(app);
}

#[cfg(windows)]
pub fn shutdown_windows_topmost(app: &AppHandle) {
    windows_topmost::uninstall(app);
}

pub fn flush_settings(app: &AppHandle) {
    if let Some(desktop) = app.try_state::<Desktop>() {
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        if let Some(task) = lock_unpoisoned(&desktop.pass_through_hover).take() {
            task.abort();
        }
        #[cfg(windows)]
        if let Some(task) = lock_unpoisoned(&desktop.pending_suspend).take() {
            task.abort();
        }
        #[cfg(windows)]
        windows_topmost::cancel_pending_recheck(&desktop);
        lock_unpoisoned(&desktop.file).flush_pending();
        #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
        sync_pass_through_hover(app);
    }
}
