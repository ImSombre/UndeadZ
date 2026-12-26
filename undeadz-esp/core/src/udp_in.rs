//! UDP receiver depuis l'app Tauri.
//!
//! Bind 127.0.0.1:47513. Chaque paquet JSON porte la config a appliquer :
//!
//!   { "b": true, "t": true, "a": false, "sa": false, "ab": true,
//!     "af": 90, "as": 60, "range": 60, "aur": 10 ... }
//!
//! Les champs connus sont mappes vers CONFIG (atomics). Les inconnus sont
//! ignores : l'overlay a sa propre interpretation de certains champs
//! (couleurs, styles de box, etc.) qui ne touchent pas le DLL.

use std::net::UdpSocket;
use std::sync::atomic::Ordering;

use serde_json::Value;

use crate::config::{Which, CONFIG};
use crate::log;

pub fn start() {
    std::thread::spawn(|| {
        let sock = match UdpSocket::bind(("127.0.0.1", 47513)) {
            Ok(s) => s,
            Err(e) => { log::err(&format!("udp_in bind 47513: {}", e)); return; }
        };
        log::info("udp_in up on 47513");
        let mut buf = vec![0u8; 65535];
        loop {
            let n = match sock.recv(&mut buf) {
                Ok(n) => n, Err(_) => continue,
            };
            let txt = String::from_utf8_lossy(&buf[..n]);
            let parsed: Value = match serde_json::from_str(&txt) {
                Ok(v) => v, Err(_) => continue,
            };
            apply_config(&parsed);
        }
    });
}

fn apply_config(v: &Value) {
    if let Some(b) = v.get("b").and_then(|x| x.as_bool()) { set(Which::Esp, b); }
    if let Some(b) = v.get("t").and_then(|x| x.as_bool()) { set(Which::Tracers, b); }
    if let Some(b) = v.get("ab").and_then(|x| x.as_bool()) { set(Which::Aimbot, b); }
    if let Some(b) = v.get("ka").and_then(|x| x.as_bool()) { set(Which::Killaura, b); }
    if let Some(b) = v.get("sa").and_then(|x| x.as_bool()) { set(Which::SilentAim, b); }
    if let Some(b) = v.get("rc").and_then(|x| x.as_bool()) { set(Which::Reach, b); }
    if let Some(b) = v.get("nf").and_then(|x| x.as_bool()) { set(Which::NoFall, b); }
    if let Some(b) = v.get("fp").and_then(|x| x.as_bool()) { set(Which::FastPlace, b); }

    if let Some(x) = v.get("af").and_then(|x| x.as_i64()) {
        CONFIG.aim_fov_deg.store((x as i32).clamp(1, 180), Ordering::Relaxed);
    }
    if let Some(x) = v.get("as").and_then(|x| x.as_i64()) {
        CONFIG.aim_smooth.store((x as i32).clamp(1, 100), Ordering::Relaxed);
    }
    if let Some(x) = v.get("range").and_then(|x| x.as_i64()) {
        // range en 1/10 blocs
        CONFIG.attack_range_x10.store((x as i32).clamp(10, 100), Ordering::Relaxed);
    }
    if let Some(x) = v.get("aur").and_then(|x| x.as_i64()) {
        CONFIG.aura_ticks.store((x as i32).clamp(1, 100), Ordering::Relaxed);
    }
    if let Some(x) = v.get("espr").and_then(|x| x.as_i64()) {
        CONFIG.esp_range.store((x as i32).clamp(16, 512), Ordering::Relaxed);
    }
}

fn set(which: Which, want: bool) {
    let cur = CONFIG.get(which);
    if cur != want { CONFIG.toggle_bool(which); }
}
