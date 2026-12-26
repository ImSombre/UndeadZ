//! Core DLL v5 : charge dans javaw.exe par l'app Tauri.
//!
//! Chronologie par frame (wglSwapBuffers hook) :
//!   1. features::tick_combat()  aimbot + killaura via JNI
//!   2. udp_out::tick_send()     projette entites, envoie UDP 47512
//!   3. swap reel
//!
//! IPC avec l'app Tauri :
//!   DLL -> app : UDP 47512 (positions, 60Hz)
//!   app -> DLL : UDP 47513 (config)

mod config;
mod entity_scan;
mod features;
mod hooks;
mod jni_bridge;
mod mc_jni;
mod projector;
mod udp_in;
mod udp_out;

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
    if reason == DLL_PROCESS_ATTACH && !INIT_DONE.swap(true, Ordering::SeqCst) {
        thread::spawn(|| {
            thread::sleep(Duration::from_millis(500));
            if let Err(e) = startup() {
                log::err(&format!("startup: {}", e));
            }
        });
    }
    BOOL(1)
}

fn startup() -> Result<(), String> {
    log::info("undeadz-esp-core v5 chargee dans javaw.exe");
    hooks::install_wgl_swap_hook()?;
    log::info("hook wglSwapBuffers OK");
    udp_in::start();
    Ok(())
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
