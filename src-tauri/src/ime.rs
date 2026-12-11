// 读取系统当前输入法的中英文状态，供桌宠角标展示。仅 macOS / Windows 有实现。
use serde::Serialize;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ImeLanguage {
    Zh,
    En,
}

#[tauri::command]
pub fn ime_language() -> Option<ImeLanguage> {
    platform::current()
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::{c_char, c_void};

    use super::ImeLanguage;

    #[link(name = "Carbon", kind = "framework")]
    extern "C" {
        fn TISCopyCurrentKeyboardInputSource() -> *mut c_void;
        fn TISGetInputSourceProperty(source: *const c_void, property: *const c_void) -> *mut c_void;
        static kTISPropertyInputSourceID: *const c_void;
        static kTISPropertyInputSourceLanguages: *const c_void;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFStringGetCString(string: *const c_void, buffer: *mut c_char, size: isize, encoding: u32) -> u8;
        fn CFArrayGetCount(array: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(array: *const c_void, index: isize) -> *const c_void;
        fn CFRelease(value: *const c_void);
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceFlagsState(state: u32) -> u64;
    }

    const UTF8: u32 = 0x0800_0100;
    const COMBINED_SESSION_STATE: u32 = 0;
    const ALPHA_SHIFT_MASK: u64 = 0x0001_0000;

    // 搜狗等第三方输入法用 Caps Lock 切换中英时不会改变系统输入源，用大写锁定状态补齐。
    fn english_by_caps_lock() -> bool {
        unsafe { CGEventSourceFlagsState(COMBINED_SESSION_STATE) & ALPHA_SHIFT_MASK != 0 }
    }

    unsafe fn cf_string(value: *const c_void) -> Option<String> {
        if value.is_null() {
            return None;
        }
        let mut buffer = [0 as c_char; 256];
        let ok = unsafe { CFStringGetCString(value, buffer.as_mut_ptr(), buffer.len() as isize, UTF8) };
        if ok == 0 {
            return None;
        }
        Some(unsafe { std::ffi::CStr::from_ptr(buffer.as_ptr()) }.to_string_lossy().into_owned())
    }

    // 优先看输入源支持的语言（中文输入法返回 zh-Hans），拿不到时再按输入源 ID 判断。
    unsafe fn classify(source: *const c_void) -> Option<ImeLanguage> {
        let languages = unsafe { TISGetInputSourceProperty(source, kTISPropertyInputSourceLanguages) };
        if !languages.is_null() {
            let count = unsafe { CFArrayGetCount(languages) };
            for index in 0..count {
                let language = unsafe { CFArrayGetValueAtIndex(languages, index) };
                if let Some(language) = unsafe { cf_string(language) } {
                    let language = language.to_lowercase();
                    if language.starts_with("zh") {
                        return Some(ImeLanguage::Zh);
                    }
                    if !language.is_empty() {
                        return Some(ImeLanguage::En);
                    }
                }
            }
        }

        let id = unsafe { cf_string(TISGetInputSourceProperty(source, kTISPropertyInputSourceID)) }?
            .to_lowercase();
        if id.starts_with("com.apple.keylayout") {
            return Some(ImeLanguage::En);
        }
        let chinese = [
            "inputmethod", "pinyin", "scim", "tcim", "zhuyin", "cangjie", "wubi", "sogou", "baidu",
            "iflytek", "rime", "fcitx", "wetype",
        ];
        Some(if chinese.iter().any(|keyword| id.contains(keyword)) {
            ImeLanguage::Zh
        } else {
            ImeLanguage::En
        })
    }

    pub fn current() -> Option<ImeLanguage> {
        unsafe {
            let source = TISCopyCurrentKeyboardInputSource();
            if source.is_null() {
                return None;
            }
            let language = classify(source);
            CFRelease(source);
            match language {
                // 中文输入源 + 大写锁定：多数输入法此时处于英文模式。
                Some(ImeLanguage::Zh) if english_by_caps_lock() => Some(ImeLanguage::En),
                other => other,
            }
        }
    }
}

#[cfg(windows)]
mod platform {
    use std::ffi::c_void;

    use super::ImeLanguage;

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
    }

    #[link(name = "imm32")]
    extern "system" {
        fn ImmGetContext(window: *mut c_void) -> *mut c_void;
        fn ImmGetConversionStatus(context: *mut c_void, conversion: *mut u32, sentence: *mut u32) -> i32;
        fn ImmReleaseContext(window: *mut c_void, context: *mut c_void) -> i32;
    }

    const IME_CMODE_NATIVE: u32 = 0x0001;

    pub fn current() -> Option<ImeLanguage> {
        unsafe {
            let window = GetForegroundWindow();
            if window.is_null() {
                return None;
            }
            let context = ImmGetContext(window);
            if context.is_null() {
                // 前台窗口没有输入法上下文时按英文处理。
                return Some(ImeLanguage::En);
            }
            let mut conversion = 0u32;
            let mut sentence = 0u32;
            let ok = ImmGetConversionStatus(context, &mut conversion, &mut sentence);
            ImmReleaseContext(window, context);
            if ok == 0 {
                return None;
            }
            Some(if conversion & IME_CMODE_NATIVE != 0 {
                ImeLanguage::Zh
            } else {
                ImeLanguage::En
            })
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    use super::ImeLanguage;

    pub fn current() -> Option<ImeLanguage> {
        None
    }
}
