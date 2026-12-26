//! Core DLL : charge dans javaw.exe par l'injecteur.
//!
//! Responsabilites :
//!   1. Hook `wglSwapBuffers` (opengl32.dll) : s'execute APRES que le
//!      Garde a queued son glBlitFramebuffer dans Window.updateDisplay.
//!      On dessine l'ESP ici, le screenshot est propre.
//!   2. Collecte entites via JNI (JVM deja presente dans ce process).
//!   3. Touche `SHIFT DROIT` toggle l'ESP (polling via GetAsyncKeyState).
//!
//! Important : ce fichier est le squelette. Les offsets JNI exacts
//! (field ids pour Minecraft.level, Level.entitiesForRendering, etc.)
//! doivent etre affines a chaque version du client UndeadZ. Voir
//! `entity_scan.rs` pour la liste des noms SRG/obfusques attendus.

mod entity_scan;
mod gl_overlay;
mod hooks;
mod jni_bridge;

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
            // DllMain doit rendre vite : setup dans un thread separe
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
    thread::spawn(input_loop);
    Ok(())
}

fn input_loop() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_RSHIFT};
    let mut was_down = false;
    loop {
        let state = unsafe { GetAsyncKeyState(VK_RSHIFT.0 as i32) };
        let down = (state as u16) & 0x8000 != 0;
        if down && !was_down {
            state_mod::toggle();
        }
        was_down = down;
        thread::sleep(Duration::from_millis(40));
    }
}

pub mod state_mod {
    use std::sync::atomic::{AtomicBool, Ordering};

    pub static ENABLED: AtomicBool = AtomicBool::new(false);
    pub const MAX_DIST: f32 = 128.0;

    pub fn toggle() {
        let was = ENABLED.fetch_xor(true, Ordering::SeqCst);
        crate::log::info(if was { "ESP: off" } else { "ESP: on" });
    }

    pub fn enabled() -> bool {
        ENABLED.load(Ordering::Relaxed)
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
