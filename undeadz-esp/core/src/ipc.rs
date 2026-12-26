//! Serveur WebSocket localhost pour l'UI Electron externe.
//!
//! Protocole JSON :
//!   -> client (UI vers DLL) :
//!        {"type":"toggle","key":"aimbot"}
//!        {"type":"set","key":"aim_fov_deg","value":45}
//!        {"type":"state"}                      -- demande l'etat complet
//!
//!   <- serveur (DLL vers UI) :
//!        {"type":"state","data":{...}}         -- snapshot complet des toggles+valeurs
//!        {"type":"ok"}
//!        {"type":"err","msg":"..."}

use std::io::ErrorKind;
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::Ordering;
use std::thread;

use serde_json::{json, Value};
use tungstenite::{accept, Message, WebSocket};

use crate::config::{Which, CONFIG};
use crate::log;

pub const PORT: u16 = 17077;

pub fn start() {
    thread::spawn(|| {
        let addr = format!("127.0.0.1:{}", PORT);
        let listener = match TcpListener::bind(&addr) {
            Ok(l) => l,
            Err(e) => { log::err(&format!("bind {}: {}", addr, e)); return; }
        };
        log::info(&format!("WS server up on {}", addr));
        for stream in listener.incoming() {
            match stream {
                Ok(s) => { thread::spawn(move || handle(s)); }
                Err(e) if e.kind() == ErrorKind::WouldBlock => continue,
                Err(e) => { log::err(&format!("accept: {}", e)); }
            }
        }
    });
}

fn handle(stream: TcpStream) {
    let mut ws = match accept(stream) {
        Ok(w) => w,
        Err(e) => { log::err(&format!("ws handshake: {}", e)); return; }
    };
    // Snapshot initial
    let _ = ws.send(Message::Text(state_json().to_string()));
    loop {
        match ws.read() {
            Ok(Message::Text(t)) => {
                let reply = handle_cmd(&t);
                if let Some(r) = reply {
                    if ws.send(Message::Text(r.to_string())).is_err() { break; }
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => continue,
            Err(_) => break,
        }
    }
}

fn handle_cmd(text: &str) -> Option<Value> {
    let v: Value = serde_json::from_str(text).ok()?;
    match v.get("type")?.as_str()? {
        "toggle" => {
            let key = v.get("key")?.as_str()?;
            toggle_by_name(key)?;
            Some(state_json())
        }
        "set" => {
            let key = v.get("key")?.as_str()?;
            let val = v.get("value")?.as_i64()? as i32;
            set_by_name(key, val)?;
            Some(state_json())
        }
        "state" => Some(state_json()),
        _ => Some(json!({"type":"err","msg":"unknown command"})),
    }
}

fn toggle_by_name(name: &str) -> Option<()> {
    let which = match name {
        "esp"       => Which::Esp,
        "tracers"   => Which::Tracers,
        "aimbot"    => Which::Aimbot,
        "silent_aim"=> Which::SilentAim,
        "killaura"  => Which::Killaura,
        "reach"     => Which::Reach,
        "nofall"    => Which::NoFall,
        "fastplace" => Which::FastPlace,
        _ => return None,
    };
    CONFIG.toggle_bool(which);
    Some(())
}

fn set_by_name(name: &str, val: i32) -> Option<()> {
    match name {
        "attack_range_x10" => CONFIG.attack_range_x10.store(val.clamp(10, 100), Ordering::Relaxed),
        "aim_fov_deg"      => CONFIG.aim_fov_deg.store(val.clamp(1, 180), Ordering::Relaxed),
        "aim_smooth"       => CONFIG.aim_smooth.store(val.clamp(1, 100), Ordering::Relaxed),
        "esp_range"        => CONFIG.esp_range.store(val.clamp(16, 512), Ordering::Relaxed),
        "aura_ticks"       => CONFIG.aura_ticks.store(val.clamp(1, 100), Ordering::Relaxed),
        _ => return None,
    }
    Some(())
}

fn state_json() -> Value {
    json!({
        "type": "state",
        "data": {
            "esp":       CONFIG.get(Which::Esp),
            "tracers":   CONFIG.get(Which::Tracers),
            "aimbot":    CONFIG.get(Which::Aimbot),
            "silent_aim":CONFIG.get(Which::SilentAim),
            "killaura":  CONFIG.get(Which::Killaura),
            "reach":     CONFIG.get(Which::Reach),
            "nofall":    CONFIG.get(Which::NoFall),
            "fastplace": CONFIG.get(Which::FastPlace),
            "attack_range_x10": CONFIG.attack_range_x10.load(Ordering::Relaxed),
            "aim_fov_deg":      CONFIG.aim_fov_deg.load(Ordering::Relaxed),
            "aim_smooth":       CONFIG.aim_smooth.load(Ordering::Relaxed),
            "esp_range":        CONFIG.esp_range.load(Ordering::Relaxed),
            "aura_ticks":       CONFIG.aura_ticks.load(Ordering::Relaxed),
        }
    })
}
