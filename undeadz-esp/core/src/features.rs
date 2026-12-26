//! Features combat & utilitaires.

use jni_sys::{jobject, JNIEnv};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::config::{Which, CONFIG};
use crate::entity_scan::{self, Camera, EntityKind, EntityPos};
use crate::mc_jni;

pub fn tick_combat() {
    let do_aim = CONFIG.get(Which::Aimbot);
    let do_aura = CONFIG.get(Which::Killaura);
    if !do_aim && !do_aura { return; }

    mc_jni::with_env(|env| unsafe {
        let Some(mc) = mc_jni::get_minecraft(env) else { return };
        let Some(player) = mc_jni::get_player(env, mc) else { return };

        let Some(cam) = entity_scan::collect_camera(env, player) else { return };
        let entities = entity_scan::collect_entities(env, player);
        let Some(idx) = pick_target(&cam, &entities) else { return };
        let (pos, target_obj) = (entities[idx].0.clone(), entities[idx].1);

        let tx = pos.x as f32;
        let ty = pos.y as f32 + pos.height * 0.5;
        let tz = pos.z as f32;
        let (yaw, pitch) = aim_angles(&cam, tx, ty, tz);

        if do_aim {
            apply_aim(env, player, &cam, yaw, pitch);
        }
        if do_aura {
            let Some(gm) = mc_jni::get_game_mode(env, mc) else { return };
            tick_killaura(env, player, gm, target_obj, &cam, &pos);
        }
    });
}

fn pick_target(cam: &Camera, entities: &[(EntityPos, jobject)]) -> Option<usize> {
    let max_range = CONFIG.attack_range_x10.load(Ordering::Relaxed) as f32 / 10.0;
    let max_range_sq = max_range.max(3.0).powi(2);
    let fov = CONFIG.aim_fov_deg.load(Ordering::Relaxed) as f32;
    let fov_cos = (fov * 0.5).to_radians().cos();
    let (cam_dx, cam_dy, cam_dz) = look_dir(cam.yaw, cam.pitch);

    let mut best: Option<(usize, f32)> = None;
    for (i, (e, _)) in entities.iter().enumerate() {
        if !matches!(e.kind, EntityKind::Player | EntityKind::Monster) { continue; }
        let dx = e.x as f32 - cam.x;
        let dy = (e.y as f32 + e.height * 0.5) - cam.y;
        let dz = e.z as f32 - cam.z;
        let d2 = dx*dx + dy*dy + dz*dz;
        if d2 > max_range_sq { continue; }

        let inv_d = 1.0 / d2.sqrt();
        let dot = dx * cam_dx * inv_d + dy * cam_dy * inv_d + dz * cam_dz * inv_d;
        if dot < fov_cos { continue; }

        match best {
            None => best = Some((i, d2)),
            Some((_, bd)) if d2 < bd => best = Some((i, d2)),
            _ => {}
        }
    }
    best.map(|(i, _)| i)
}

fn look_dir(yaw: f32, pitch: f32) -> (f32, f32, f32) {
    let yaw = yaw.to_radians();
    let pitch = pitch.to_radians();
    let cp = pitch.cos();
    (-yaw.sin() * cp, -pitch.sin(), yaw.cos() * cp)
}

fn aim_angles(cam: &Camera, tx: f32, ty: f32, tz: f32) -> (f32, f32) {
    let dx = tx - cam.x;
    let dy = ty - cam.y;
    let dz = tz - cam.z;
    let yaw = (-dx.atan2(dz)).to_degrees();
    let horiz = (dx*dx + dz*dz).sqrt();
    let pitch = (-dy.atan2(horiz)).to_degrees();
    (yaw, pitch)
}

unsafe fn apply_aim(env: *mut JNIEnv, player: jobject, cam: &Camera, yaw: f32, pitch: f32) {
    let smooth = CONFIG.aim_smooth.load(Ordering::Relaxed) as f32 / 100.0;
    let smooth = smooth.clamp(0.05, 1.0);
    let dy = wrap_deg(yaw - cam.yaw);
    let dp = pitch - cam.pitch;
    let new_yaw = cam.yaw + dy * smooth;
    let new_pitch = (cam.pitch + dp * smooth).clamp(-89.0, 89.0);
    mc_jni::set_rotation(env, player, new_yaw, new_pitch);
}

fn wrap_deg(d: f32) -> f32 {
    let mut d = d % 360.0;
    if d > 180.0 { d -= 360.0; }
    if d < -180.0 { d += 360.0; }
    d
}

unsafe fn tick_killaura(env: *mut JNIEnv, player: jobject, gm: jobject, target: jobject,
                        cam: &Camera, target_pos: &EntityPos) {
    static LAST_ATTACK_MS: AtomicU64 = AtomicU64::new(0);
    let aura_ticks = CONFIG.aura_ticks.load(Ordering::Relaxed) as u64;
    let cd_ms = aura_ticks * 50;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let last = LAST_ATTACK_MS.load(Ordering::Relaxed);
    if now < last + cd_ms { return; }

    let max_range = CONFIG.attack_range_x10.load(Ordering::Relaxed) as f32 / 10.0;
    let dx = target_pos.x as f32 - cam.x;
    let dy = (target_pos.y as f32 + target_pos.height * 0.5) - cam.y;
    let dz = target_pos.z as f32 - cam.z;
    if (dx*dx + dy*dy + dz*dz).sqrt() > max_range { return; }

    mc_jni::attack(env, gm, player, target);
    mc_jni::swing(env, player);
    LAST_ATTACK_MS.store(now, Ordering::Relaxed);
}
