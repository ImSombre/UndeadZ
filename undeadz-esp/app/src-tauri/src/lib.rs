//! UndeadZ ESP — Tauri app (port de ApocalypseCraft-ESP).
//!
//! Role :
//!   1. deux fenetres : main (config) + overlay (HUD transparent)
//!   2. UDP recv sur 127.0.0.1:47512 (depuis la DLL injectee)
//!   3. forward des paquets vers le webview overlay via event `esp-data`
//!   4. UDP send sur 127.0.0.1:47513 pour pousser la config a la DLL
//!   5. command `inject(pid)` qui injecte la DLL dans javaw.exe

use std::net::UdpSocket;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

mod injector;

pub const GUI_PORT: u16 = 47512; // agent -> app
pub const CFG_PORT: u16 = 47513; // app -> agent

#[derive(Default)]
pub struct AppState {
    pub current_config: Value,
    pub cfg_sock: Option<UdpSocket>,
    pub injected: bool,
    pub profiles: std::collections::HashMap<String, Value>,
}

// ====================== Commandes principales ======================

#[tauri::command]
fn inject(app: AppHandle, _pid: Option<String>) -> Result<String, String> {
    let st = app.state::<Mutex<AppState>>();
    {
        let g = st.lock().unwrap();
        if g.injected { return Ok("deja injecte".into()); }
    }
    let r = injector::inject_dll_into_javaw()?;
    let mut g = st.lock().unwrap();
    g.injected = true;
    let _ = app.emit("inject-status", json!({ "ok": true, "msg": r.clone() }));
    Ok(r)
}

#[tauri::command]
fn send_config(app: AppHandle, cfg: Value) -> Result<(), String> {
    let st = app.state::<Mutex<AppState>>();
    let mut g = st.lock().unwrap();
    g.current_config = cfg.clone();
    if let Some(sock) = &g.cfg_sock {
        let bytes = cfg.to_string().into_bytes();
        let _ = sock.send_to(&bytes, ("127.0.0.1", CFG_PORT));
    }
    Ok(())
}

#[tauri::command]
fn save_config(app: AppHandle, cfg: Value) -> Result<(), String> {
    let p = config_path();
    if let Some(parent) = p.parent() { let _ = std::fs::create_dir_all(parent); }
    let _ = std::fs::write(&p, cfg.to_string());
    send_config(app, cfg)
}

#[tauri::command]
fn load_config() -> Result<Value, String> {
    match std::fs::read_to_string(config_path()) {
        Ok(s) => Ok(serde_json::from_str(&s).unwrap_or(Value::Null)),
        Err(_) => Ok(Value::Null),
    }
}

#[tauri::command]
fn find_mc() -> Result<Value, String> {
    use sysinfo::{ProcessRefreshKind, RefreshKind, System};
    let sys = System::new_with_specifics(
        RefreshKind::new().with_processes(ProcessRefreshKind::new()),
    );
    for (pid, p) in sys.processes() {
        let name = p.name().to_string_lossy().to_lowercase();
        if name == "javaw.exe" || name == "java.exe" {
            return Ok(json!({ "pid": pid.as_u32(), "name": name, "server": "" }));
        }
    }
    Ok(Value::Null)
}

// ==================== Commandes stub (UI non-wired) ====================

#[tauri::command] fn check_license() -> Result<Value, String> { Ok(json!({ "valid": true, "user": "local", "expires": "" })) }
#[tauri::command] fn activate_license(_key: String) -> Result<Value, String> { Ok(json!({ "valid": true })) }
#[tauri::command] fn unload_agent(app: AppHandle) -> Result<(), String> { app.state::<Mutex<AppState>>().lock().unwrap().injected = false; Ok(()) }
#[tauri::command] fn take_reload_marker() -> Result<bool, String> { Ok(false) }
#[tauri::command] fn toggle_anti_capture(_on: bool) -> Result<(), String> { Ok(()) }
#[tauri::command] fn set_random_title(_on: bool) -> Result<(), String> { Ok(()) }
#[tauri::command] fn set_panic_key(_key: String) -> Result<(), String> { Ok(()) }
#[tauri::command] fn set_module_hotkeys(_keys: Value) -> Result<(), String> { Ok(()) }
#[tauri::command] fn set_allowed_servers(_list: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn save_profile(app: AppHandle, name: String, config: Value) -> Result<(), String> {
    let st = app.state::<Mutex<AppState>>();
    st.lock().unwrap().profiles.insert(name, config);
    Ok(())
}
#[tauri::command]
fn load_profiles(app: AppHandle) -> Result<Value, String> {
    let st = app.state::<Mutex<AppState>>();
    Ok(serde_json::to_value(&st.lock().unwrap().profiles).unwrap_or(Value::Null))
}
#[tauri::command]
fn delete_profile(app: AppHandle, name: String) -> Result<(), String> {
    let st = app.state::<Mutex<AppState>>();
    st.lock().unwrap().profiles.remove(&name);
    Ok(())
}
#[tauri::command] fn apply_update() -> Result<(), String> { Ok(()) }
#[tauri::command] fn open_external(_url: String) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn window_minimize(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") { let _ = w.minimize(); }
    Ok(())
}
#[tauri::command]
fn window_close(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") { let _ = w.close(); }
    Ok(())
}

// ==================== Helpers ====================

fn config_path() -> std::path::PathBuf {
    if let Some(mut p) = dirs_like_appdata() {
        p.push("UndeadZESP");
        p.push("config.json");
        p
    } else {
        std::path::PathBuf::from("config.json")
    }
}

fn dirs_like_appdata() -> Option<std::path::PathBuf> {
    std::env::var("APPDATA").ok().map(std::path::PathBuf::from)
}

fn merge_cfg_into(obj: &mut serde_json::Map<String, Value>, cfg: &Value) {
    if let Value::Object(m) = cfg {
        for (k, v) in m { obj.insert(k.clone(), v.clone()); }
    }
}

fn spawn_udp_recv(app: AppHandle) {
    std::thread::spawn(move || {
        let sock = loop {
            match UdpSocket::bind(("127.0.0.1", GUI_PORT)) {
                Ok(s) => break s,
                Err(_) => std::thread::sleep(Duration::from_millis(500)),
            }
        };
        let mut buf = vec![0u8; 65535];
        loop {
            let n = match sock.recv(&mut buf) {
                Ok(n) => n,
                Err(_) => continue,
            };
            let txt = String::from_utf8_lossy(&buf[..n]);
            let parsed: Value = match serde_json::from_str(&txt) {
                Ok(v) => v, Err(_) => continue,
            };
            let mut obj = match parsed {
                Value::Object(m) => m, _ => continue,
            };
            let cfg = {
                let st = app.state::<Mutex<AppState>>();
                let g = st.lock().unwrap();
                g.current_config.clone()
            };
            merge_cfg_into(&mut obj, &cfg);
            let count = obj.get("p").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
            let _ = app.emit("esp-data", Value::Object(obj));
            let _ = app.emit("player-count", count);
        }
    });
}

fn init_cfg_sock(app: &AppHandle) {
    if let Ok(sock) = UdpSocket::bind(("127.0.0.1", 0)) {
        let st = app.state::<Mutex<AppState>>();
        st.lock().unwrap().cfg_sock = Some(sock);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Mutex::new(AppState::default()))
        .invoke_handler(tauri::generate_handler![
            inject, send_config, save_config, load_config, find_mc,
            check_license, activate_license, unload_agent, take_reload_marker,
            toggle_anti_capture, set_random_title, set_panic_key, set_module_hotkeys,
            set_allowed_servers, save_profile, load_profiles, delete_profile,
            apply_update, open_external, window_minimize, window_close
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            init_cfg_sock(&handle);
            spawn_udp_recv(handle.clone());
            if let Some(w) = app.get_webview_window("overlay") {
                let _ = w.set_ignore_cursor_events(true);
                let _ = w.show();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri app");
}
