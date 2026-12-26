//! Core DLL : charge dans javaw.exe par l'injecteur.
//!
//! Responsabilites :
//!   1. Hook `wglSwapBuffers` : s'execute APRES la capture du Garde,
//!      dessine l'overlay, tick combat, menu.
//!   2. Attache in-process a la JVM via JNI_GetCreatedJavaVMs.
//!   3. Polling clavier : INSERT ouvre menu, fleches navigation,
//!      ENTER toggle. Toggles aussi exposes directement :
//!      - SHIFT DROIT = ESP (shortcut)
//!      - F9           = toggle menu alternatif

mod config;
mod entity_scan;
mod features;
mod gl_overlay;
mod hooks;
mod ipc;
mod jni_bridge;
mod mc_jni;
mod menu;

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use windows::Win32::Foundation::{BOOL, HINSTANCE};

const DLL_PROCESS_ATTACH: u32 = 1;

static INIT_DONE: AtomicBool = AtomicBool::new(false);

#[no_mangle]
#[allow(non_snake_case)]
pub extern "system" fn DllMain(
    _hinst: HINSTANCE,
    reason: u32,
    _reserved: *mut c_void,
) -> BOOL {
    if reason == DLL_PROCESS_ATTACH {
        if !INIT_DONE.swap(true, Ordering::SeqCst) {
            thread::spawn(|| {
                thread::sleep(Duration::from_millis(500));
                if let Err(e) = startup() {
                    log::err(&format!("startup: {}", e));
                }
            });
        }
    }
    BOOL(1)
}

fn startup() -> Result<(), String> {
    log::info("undeadz-esp-core chargee dans javaw.exe");
    hooks::install_wgl_swap_hook()?;
    log::info("hook wglSwapBuffers installe");
    ipc::start();
    thread::spawn(shortcut_loop);
    Ok(())
}

/// Shortcuts globaux, pour les joueurs qui ne veulent pas passer par le menu :
/// SHIFT DROIT = ESP toggle ; F9 = menu toggle.
fn shortcut_loop() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_RSHIFT, VK_F9};
    let mut shift_was = false;
    let mut f9_was = false;
    loop {
        let shift = unsafe { GetAsyncKeyState(VK_RSHIFT.0 as i32) };
        let f9 = unsafe { GetAsyncKeyState(VK_F9.0 as i32) };
        let shift_down = (shift as u16) & 0x8000 != 0;
        let f9_down = (f9 as u16) & 0x8000 != 0;
        if shift_down && !shift_was {
            config::CONFIG.toggle_bool(config::Which::Esp);
        }
        if f9_down && !f9_was {
            config::CONFIG.toggle_bool(config::Which::MenuOpen);
        }
        shift_was = shift_down;
        f9_was = f9_down;
        thread::sleep(Duration::from_millis(40));
    }
}

pub mod log {
    use std::ffi::CString;

    extern "system" {
        fn OutputDebugStringA(lp: *const u8);
    }

    pub fn info(msg: &str) { emit("info", msg); }
    pub fn err(msg: &str) { emit("err", msg); }
    fn emit(level: &str, msg: &str) {
        let s = format!("[undeadz-esp] {}: {}\n", level, msg);
        if let Ok(c) = CString::new(s) {
            unsafe { OutputDebugStringA(c.as_ptr() as _) };
        }
    }
}
