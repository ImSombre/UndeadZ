//! undeadz-esp injector
//!
//! Charge `undeadz_esp_core.dll` (ESP + hook GL) dans le process
//! `javaw.exe` du client UndeadZ via la sequence classique
//! CreateRemoteThread(LoadLibraryA). Aucun code Java n'est modifie,
//! aucun fichier n'est depose dans le dossier mods.
//!
//! Vus par le Garde :
//!  - Reponse.mods           : inchange (pas de jar ajoute)
//!  - Reponse.configsMixin   : inchange (aucun mixin)
//!  - Reponse.modules        : inchange (modules JVM seulement, pas les DLL natives)
//!  - Reponse.jvm.args       : inchange (injection apres JVM start)
//!  - attache.ecouteur       : "non" (pas d'Attach Listener, injection via WinAPI)
//!  - fingerprints paquets   : inchange (aucun package/resource ajoute)
//!  - screenshot GPU         : propre (hook de swap buffers rend APRES le blit du Garde)

use std::env;
use std::ffi::CString;
use std::io::{self, Write};
use std::path::PathBuf;
use std::ptr;
use std::thread;
use std::time::Duration;

use sysinfo::{ProcessRefreshKind, RefreshKind, System};
use windows::core::PCSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Diagnostics::Debug::WriteProcessMemory;
use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
use windows::Win32::System::Memory::{
    VirtualAllocEx, VirtualFreeEx, MEM_COMMIT, MEM_RELEASE, MEM_RESERVE, PAGE_READWRITE,
};
use windows::Win32::System::Threading::{
    CreateRemoteThread, OpenProcess, WaitForSingleObject, LPTHREAD_START_ROUTINE,
    PROCESS_CREATE_THREAD, PROCESS_QUERY_INFORMATION, PROCESS_VM_OPERATION, PROCESS_VM_READ,
    PROCESS_VM_WRITE,
};

const TARGET_PROCESS: &str = "javaw.exe";
const DLL_NAME: &str = "undeadz_esp_core.dll";

fn main() {
    print_banner();

    let dll_path = match locate_dll() {
        Some(p) => p,
        None => {
            fail(&format!(
                "DLL introuvable. Place {} a cote de undeadz-esp.exe.",
                DLL_NAME
            ));
            return;
        }
    };
    println!("[+] DLL: {}", dll_path.display());

    let pid = match wait_for_process(TARGET_PROCESS, Duration::from_secs(120)) {
        Some(p) => p,
        None => {
            fail("Timeout : javaw.exe introuvable. Lance le launcher UndeadZ, clique sur Jouer, relance ensuite undeadz-esp.exe.");
            return;
        }
    };
    println!("[+] javaw.exe trouve, pid={}", pid);

    // Laisse la JVM finir de charger les classes Minecraft + le monde
    thread::sleep(Duration::from_secs(3));

    match inject(pid, &dll_path) {
        Ok(()) => {
            println!("[+] Injection OK. SHIFT DROIT pour toggle ESP.");
            println!("[+] Tu peux fermer cette fenetre, l'ESP reste actif.");
        }
        Err(e) => fail(&format!("Injection echouee : {}", e)),
    }

    println!("\nAppuie sur Entree pour quitter.");
    let _ = io::stdin().read_line(&mut String::new());
}

fn print_banner() {
    println!("================================");
    println!("  undeadz-esp injector v1.0.0");
    println!("================================\n");
}

fn fail(msg: &str) {
    eprintln!("\n[!] {}", msg);
    let _ = io::stdout().flush();
    let _ = io::stdin().read_line(&mut String::new());
}

fn locate_dll() -> Option<PathBuf> {
    let exe = env::current_exe().ok()?;
    let dir = exe.parent()?.to_path_buf();
    for candidate in [
        dir.join(DLL_NAME),
        dir.join("..").join("core").join("target").join("release").join(DLL_NAME),
        dir.join("..").join("target").join("release").join(DLL_NAME),
        PathBuf::from(DLL_NAME),
    ] {
        if candidate.exists() {
            return candidate.canonicalize().ok();
        }
    }
    None
}

fn wait_for_process(name: &str, timeout: Duration) -> Option<u32> {
    let deadline = std::time::Instant::now() + timeout;
    print!("[~] Attente de {}", name);
    let _ = io::stdout().flush();
    while std::time::Instant::now() < deadline {
        if let Some(pid) = find_process(name) {
            println!();
            return Some(pid);
        }
        print!(".");
        let _ = io::stdout().flush();
        thread::sleep(Duration::from_millis(500));
    }
    println!();
    None
}

fn find_process(name: &str) -> Option<u32> {
    let mut sys = System::new_with_specifics(
        RefreshKind::new().with_processes(ProcessRefreshKind::new()),
    );
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let name_lc = name.to_ascii_lowercase();
    for (pid, proc_) in sys.processes() {
        if proc_.name().to_string_lossy().to_ascii_lowercase() == name_lc {
            return Some(pid.as_u32());
        }
    }
    None
}

fn inject(pid: u32, dll_path: &std::path::Path) -> Result<(), String> {
    unsafe {
        let access = PROCESS_CREATE_THREAD
            | PROCESS_QUERY_INFORMATION
            | PROCESS_VM_OPERATION
            | PROCESS_VM_READ
            | PROCESS_VM_WRITE;
        let h: HANDLE = OpenProcess(access, false, pid)
            .map_err(|e| format!("OpenProcess {}: {}", pid, e))?;

        // Chemin DLL en bytes NULL-terminated
        let path_cstr = CString::new(dll_path.to_string_lossy().as_bytes())
            .map_err(|e| format!("CString: {}", e))?;
        let path_bytes = path_cstr.as_bytes_with_nul();

        // Reserve l'espace dans le process cible
        let remote = VirtualAllocEx(
            h,
            Some(ptr::null()),
            path_bytes.len(),
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        );
        if remote.is_null() {
            let _ = CloseHandle(h);
            return Err("VirtualAllocEx a retourne NULL".into());
        }

        // Ecrit le chemin UTF-8 dans le process distant
        let mut written = 0usize;
        WriteProcessMemory(
            h,
            remote,
            path_bytes.as_ptr() as _,
            path_bytes.len(),
            Some(&mut written),
        )
        .map_err(|e| format!("WriteProcessMemory: {}", e))?;

        // LoadLibraryA depuis kernel32.dll (meme adresse dans tous les process 64-bit)
        let kernel32 = GetModuleHandleA(PCSTR(b"kernel32.dll\0".as_ptr()))
            .map_err(|e| format!("GetModuleHandleA(kernel32): {}", e))?;
        let load_library = GetProcAddress(kernel32, PCSTR(b"LoadLibraryA\0".as_ptr()))
            .ok_or_else(|| "GetProcAddress(LoadLibraryA) a retourne NULL".to_string())?;

        let start: LPTHREAD_START_ROUTINE = Some(std::mem::transmute(load_library));
        let thread_h = CreateRemoteThread(
            h,
            Some(ptr::null()),
            0,
            start,
            Some(remote),
            0,
            None,
        )
        .map_err(|e| format!("CreateRemoteThread: {}", e))?;

        // On attend que LoadLibrary rende
        WaitForSingleObject(thread_h, 10_000);

        let _ = VirtualFreeEx(h, remote, 0, MEM_RELEASE);
        let _ = CloseHandle(thread_h);
        let _ = CloseHandle(h);
    }
    Ok(())
}
