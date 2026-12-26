//! UDP sender vers l'app Tauri.
//!
//! Appele chaque frame depuis le hook wglSwapBuffers. Collecte les entites,
//! projete en screen-space, serialise en JSON au meme format que
//! ApocalypseCraft-ESP attend cote overlay.html/overlay.js :
//!
//!   { "p": [[x1, y1, x2, y2, dist, tcx, tcy, name, hp, maxHp, armor,
//!           eType, weapon, isLowHp, armorTiers, ghost], ...] }
//!
//!   eType : 0 player, 1 mob, 2 item, 3 friend, 4 chest

use std::net::UdpSocket;
use std::sync::OnceLock;

use serde_json::{json, Value};

use crate::entity_scan::{self, EntityKind};

static SOCKET: OnceLock<Option<UdpSocket>> = OnceLock::new();

fn sock() -> Option<&'static UdpSocket> {
    SOCKET.get_or_init(|| UdpSocket::bind(("127.0.0.1", 0)).ok()).as_ref()
}

#[link(name = "opengl32")]
extern "system" {
    fn glGetIntegerv(pname: u32, data: *mut i32);
}
const GL_VIEWPORT: u32 = 0x0BA2;

pub fn tick_send() {
    let Some((cam, entities)) = entity_scan::collect() else { return };

    let mut vp = [0i32; 4];
    unsafe { glGetIntegerv(GL_VIEWPORT, vp.as_mut_ptr()); }
    let w = vp[2] as f32;
    let h = vp[3] as f32;
    if w <= 0.0 || h <= 0.0 { return; }

    let mut players: Vec<Value> = Vec::with_capacity(entities.len());
    for e in &entities {
        let p = crate::projector::project(&cam, e, w, h);
        if !p.on_screen { continue; }
        let etype = match e.kind {
            EntityKind::Player  => 0,
            EntityKind::Monster => 1,
            EntityKind::Item    => 2,
            EntityKind::Animal  => 1,
            EntityKind::Other   => 0,
        };
        // array format meme indexation que overlay.js attend
        players.push(json!([
            p.x1, p.y1, p.x2, p.y2, p.dist, p.tcx, p.tcy,
            "",                          // 7  name (TODO JNI getName)
            -1, -1, -1,                  // 8-10 hp/maxHp/armor (TODO)
            etype,                       // 11 eType
            "",                          // 12 weapon
            false,                       // 13 isLowHp
            "",                          // 14 armorTiers
            false,                       // 15 ghost (vanish detector)
        ]));
    }

    let packet = json!({ "p": players });
    let bytes = packet.to_string().into_bytes();
    if let Some(s) = sock() {
        let _ = s.send_to(&bytes, ("127.0.0.1", 47512));
    }
}
