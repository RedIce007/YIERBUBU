use std::sync::OnceLock;
use tauri::AppHandle;

use crate::desktop::{run_menu_action, MenuAction};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn configure_pet_overlay(window: *mut std::ffi::c_void);
    fn install_pet_dock_menu() -> bool;
}

pub fn configure_overlay(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let native = window.ns_window()?;
    // SAFETY: Both callers run in main-thread setup and retain the live window.
    unsafe { configure_pet_overlay(native) };
    Ok(())
}

pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    // Setup runs on the AppKit main thread, after Tao installs its delegate.
    if !unsafe { install_pet_dock_menu() } {
        eprintln!("无法注册桌宠 Dock 菜单");
    }
}

fn apply(action: MenuAction) {
    if let Some(app) = APP.get() {
        if let Err(error) = run_menu_action(app, action) {
            eprintln!("Dock 菜单操作失败: {error}");
        }
    }
}

#[no_mangle]
extern "C" fn pet_dock_settings() {
    apply(MenuAction::Settings);
}

#[no_mangle]
extern "C" fn pet_dock_show() {
    apply(MenuAction::Show);
}

#[no_mangle]
extern "C" fn pet_dock_disable_pass_through() {
    apply(MenuAction::DisablePassThrough);
}

#[no_mangle]
extern "C" fn pet_dock_reset() {
    apply(MenuAction::Reset);
}
