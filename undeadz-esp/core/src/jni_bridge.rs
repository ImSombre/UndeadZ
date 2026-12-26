//! Pont JNI : attache le thread courant a la JVM presente dans javaw.exe
//! sans passer par l'Attach API externe (donc sans spawn du thread
//! "Attach Listener" que le Garde scanne via aa.java).
//!
//! `JNI_GetCreatedJavaVMs` est exporte par `jvm.dll`, deja charge
//! dans le process. On l'appelle depuis la DLL injectee : c'est une
//! attache **in-process**, autorisee quel que soit le flag
//! `-XX:+DisableAttachMechanism`.

use std::ffi::c_void;
use std::sync::atomic::{AtomicPtr, Ordering};

use jni_sys::{jint, jsize, JNIEnv, JavaVM, JNI_OK, JNI_VERSION_1_8};
use windows::core::s;
use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

type JniGetCreatedJavaVMsFn =
    unsafe extern "system" fn(vm_buf: *mut *mut JavaVM, buf_len: jsize, n_vms: *mut jsize) -> jint;

static JVM: AtomicPtr<JavaVM> = AtomicPtr::new(std::ptr::null_mut());

fn get_jvm() -> Option<*mut JavaVM> {
    let cached = JVM.load(Ordering::Acquire);
    if !cached.is_null() {
        return Some(cached);
    }
    unsafe {
        let m = GetModuleHandleA(s!("jvm.dll")).ok()?;
        let fp = GetProcAddress(m, s!("JNI_GetCreatedJavaVMs"))?;
        let f: JniGetCreatedJavaVMsFn = std::mem::transmute(fp);

        let mut vm: *mut JavaVM = std::ptr::null_mut();
        let mut n: jsize = 0;
        if f(&mut vm, 1, &mut n) != JNI_OK || n == 0 || vm.is_null() {
            return None;
        }
        JVM.store(vm, Ordering::Release);
        Some(vm)
    }
}

/// Appelle `f` avec un `JNIEnv*` attache au thread courant.
pub fn with_env<F, R>(f: F) -> Option<R>
where
    F: FnOnce(*mut JNIEnv) -> R,
{
    let vm = get_jvm()?;
    unsafe {
        let functions = (**vm).v1_2;
        let get_env = functions.GetEnv;
        let mut env: *mut c_void = std::ptr::null_mut();
        let r = get_env(vm, &mut env, JNI_VERSION_1_8);
        if r == JNI_OK && !env.is_null() {
            return Some(f(env as *mut JNIEnv));
        }
        // Thread pas encore attache : AttachCurrentThreadAsDaemon (v1.4)
        let functions4 = (**vm).v1_4;
        let attach = functions4.AttachCurrentThreadAsDaemon;
        let r = attach(vm, &mut env, std::ptr::null_mut());
        if r == JNI_OK && !env.is_null() {
            return Some(f(env as *mut JNIEnv));
        }
    }
    None
}
