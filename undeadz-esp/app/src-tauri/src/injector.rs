//! Injection du core DLL dans javaw.exe.
//!
//! Remplace l'approche Java Attach API de ApocalypseCraft-ESP :
//! le Garde d'UndeadZ detecte l'Attach Listener thread, donc on
//! passe par CreateRemoteThread + LoadLibraryA sur un process deja
//! en execution (le Minecraft deja lance par le launcher CZGames).

use std::ffi::CString;
use std::path::{Path, PathBuf};

use sysinfo::{ProcessRefreshKind, RefreshKind, System};
use windows::core::PCSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
use windows::Win32::System::Memory::{
    VirtualAllocEx, VirtualFreeEx, MEM_COMMIT, MEM_RELEASE, MEM_RESERVE, PAGE_READWRITE,
};
use windows::Win32::System::Threading::{
    CreateRemoteThread, OpenProcess, WaitForSingleObject, LPTHREAD_START_ROUTINE,
    PROCESS_CREATE_THREAD, PROCESS_VM_OPERATION, PROCESS_VM_READ, PROCESS_VM_WRITE,
};
use windows::Win32::System::Diagnostics::Debug::WriteProcessMemory;

pub fn inject_dll_into_javaw() -> Result<String, String> {
    let dll = locate_dll().ok_or("undeadz_esp_core.dll introuvable")?;
    let pid = find_javaw_pid().ok_or("javaw.exe introuvable - lance UndeadZ d'abord")?;
    unsafe { do_inject(pid, &dll) }
        .map(|_| format!("DLL injectee dans javaw.exe PID {}", pid))
}

fn find_javaw_pid() -> Option<u32> {
    let sys = System::new_with_specifics(
        RefreshKind::new().with_processes(ProcessRefreshKind::new()),
    );
    for (pid, p) in sys.processes() {
        let name = p.name().to_string_lossy().to_lowercase();
        if name == "javaw.exe" || name == "java.exe" {
            return Some(pid.as_u32());
        }
    }
    None
}

fn locate_dll() -> Option<PathBuf> {
    // En dev : target/release/undeadz_esp_core.dll (depuis app/)
    // En packaged : resources/bin/undeadz_esp_core.dll
    let candidates = [
        PathBuf::from("..\\target\\release\\undeadz_esp_core.dll"),
        PathBuf::from("..\\..\\target\\release\\undeadz_esp_core.dll"),
        PathBuf::from(".\\resources\\bin\\undeadz_esp_core.dll"),
        PathBuf::from("undeadz_esp_core.dll"),
    ];
    for c in candidates.iter() {
        if c.exists() {
            return Some(c.canonicalize().unwrap_or_else(|_| c.clone()));
        }
    }
    None
}

unsafe fn do_inject(pid: u32, dll_path: &Path) -> Result<(), String> {
    let path_str = dll_path.to_str().ok_or("chemin DLL invalide")?;
    let path_cstr = CString::new(path_str).map_err(|e| e.to_string())?;
    let path_bytes = path_cstr.as_bytes_with_nul();

    let hprocess: HANDLE = OpenProcess(
        PROCESS_CREATE_THREAD | PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE,
        false, pid,
    ).map_err(|e| format!("OpenProcess: {}", e))?;

    let remote = VirtualAllocEx(
        hprocess, None, path_bytes.len(), MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE,
    );
    if remote.is_null() {
        let _ = CloseHandle(hprocess);
        return Err("VirtualAllocEx a renvoye NULL".into());
    }

    let mut written: usize = 0;
    WriteProcessMemory(
        hprocess, remote, path_bytes.as_ptr() as _, path_bytes.len(), Some(&mut written),
    ).map_err(|e| format!("WriteProcessMemory: {}", e))?;

    let kernel32 = GetModuleHandleA(PCSTR(b"kernel32.dll\0".as_ptr()))
        .map_err(|e| format!("GetModuleHandleA: {}", e))?;
    let load_library = GetProcAddress(kernel32, PCSTR(b"LoadLibraryA\0".as_ptr()))
        .ok_or("LoadLibraryA introuvable")?;

    let start_routine: LPTHREAD_START_ROUTINE =
        Some(std::mem::transmute(load_library));

    let hthread = CreateRemoteThread(
        hprocess, None, 0, start_routine, Some(remote), 0, None,
    ).map_err(|e| format!("CreateRemoteThread: {}", e))?;

    let _ = WaitForSingleObject(hthread, 5000);
    let _ = CloseHandle(hthread);
    let _ = VirtualFreeEx(hprocess, remote, 0, MEM_RELEASE);
    let _ = CloseHandle(hprocess);

    Ok(())
}
