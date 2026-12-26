//! Hook `wglSwapBuffers` via `retour`.
//!
//! `wglSwapBuffers` est appele par GLFW tout en bas de la pile de
//! `glfwSwapBuffers`, lui-meme appele depuis `Window.updateDisplay`
//! APRES l'injection HEAD du mixin `FenetreMixin` du Garde.
//!
//! Sequence par frame :
//!   1. Window.updateDisplay HEAD   → Garde queue glBlitFramebuffer+fence
//!   2. corps Window.updateDisplay  → RenderSystem.flipFrame → glfwSwapBuffers
//!   3. glfwSwapBuffers             → wglSwapBuffers  ← **notre hook**
//!   4. notre hook dessine l'ESP dans la FB par-dessus
//!   5. notre hook appelle l'original wglSwapBuffers (swap vers l'ecran)
//!
//! Au point 4 le GPU a deja ingere le blit du Garde (commandes queued).
//! Nos draws sont queued apres : le screenshot reste propre.

use std::sync::OnceLock;

use retour::GenericDetour;
use windows::core::s;
use windows::Win32::Foundation::BOOL;
use windows::Win32::Graphics::Gdi::HDC;
use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

use crate::gl_overlay;

type WglSwapBuffersFn = unsafe extern "system" fn(HDC) -> BOOL;

static DETOUR: OnceLock<GenericDetour<WglSwapBuffersFn>> = OnceLock::new();

pub fn install_wgl_swap_hook() -> Result<(), String> {
    unsafe {
        let m = GetModuleHandleA(s!("opengl32.dll"))
            .map_err(|e| format!("GetModuleHandleA(opengl32): {}", e))?;
        let addr = GetProcAddress(m, s!("wglSwapBuffers"))
            .ok_or_else(|| "wglSwapBuffers introuvable".to_string())?;
        let target: WglSwapBuffersFn = std::mem::transmute(addr);

        let detour = GenericDetour::<WglSwapBuffersFn>::new(target, hooked_swap)
            .map_err(|e| format!("GenericDetour::new: {}", e))?;
        detour.enable().map_err(|e| format!("detour.enable: {}", e))?;

        DETOUR.set(detour).map_err(|_| "DETOUR deja pose".to_string())?;
    }
    Ok(())
}

unsafe extern "system" fn hooked_swap(hdc: HDC) -> BOOL {
    // On tick + draw dans tous les cas : chaque feature teste CONFIG elle-meme.
    // Garde a deja queued son blit avant qu'on arrive ici, donc le screenshot
    // reste propre meme avec toutes les features ON.
    let _ = std::panic::catch_unwind(|| gl_overlay::draw_overlay());
    let d = DETOUR.get().expect("DETOUR non initialise");
    d.call(hdc)
}
