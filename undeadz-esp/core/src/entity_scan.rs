//! Collecte des entites via JNI.
//!
//! IMPORTANT : noms SRG Minecraft 1.20.1. Forge en official-mappings
//! runtime les resout. Si FindMethod retourne NULL c'est que la
//! session utilise un autre mapping — dumper via DbgView.

use jni_sys::{jclass, jobject, JNIEnv};
use std::ffi::CString;

use crate::{jni_bridge, mc_jni};

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub x: f32, pub y: f32, pub z: f32,
    pub yaw: f32, pub pitch: f32,
    pub fov: f32,
}

#[derive(Clone, Debug)]
pub struct EntityPos {
    pub x: f64, pub y: f64, pub z: f64,
    pub width: f32, pub height: f32,
    pub kind: EntityKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityKind { Player, Monster, Animal, Item, Other }

/// API utilisee par gl_overlay : collecte camera + entities + world-matrices.
pub fn collect() -> Option<(Camera, Vec<EntityPos>)> {
    jni_bridge::with_env(|env| unsafe {
        let mc = mc_jni::get_minecraft(env)?;
        let player = mc_jni::get_player(env, player_ok(mc)?)?;
        let cam = collect_camera(env, player)?;
        let entities: Vec<EntityPos> = collect_entities(env, player)
            .into_iter().map(|(p, _)| p).collect();
        Some((cam, entities))
    }).flatten()
}

fn player_ok(mc: jobject) -> Option<jobject> { Some(mc) }

pub unsafe fn collect_camera(env: *mut JNIEnv, player: jobject) -> Option<Camera> {
    let p = mc_jni::read_pos_rot(env, player)?;
    Some(Camera {
        x: p.x as f32,
        y: (p.y + 1.62) as f32, // eye height
        z: p.z as f32,
        yaw: p.yaw,
        pitch: p.pitch,
        fov: 70.0,
    })
}

pub unsafe fn collect_entities(env: *mut JNIEnv, self_ref: jobject) -> Vec<(EntityPos, jobject)> {
    let f = (**env).v1_1;
    let mut out = Vec::with_capacity(64);
    let Some(mc) = mc_jni::get_minecraft(env) else { return out };
    let Some(level) = mc_jni::get_level(env, mc) else { return out };

    let level_class = (f.GetObjectClass)(env, level);
    let m_entities = (f.GetMethodID)(env, level_class,
        mc_jni::c("m_104735_"), mc_jni::c("()Ljava/lang/Iterable;"));
    if m_entities.is_null() { return out; }
    let iterable = (f.CallObjectMethod)(env, level, m_entities);
    if iterable.is_null() { return out; }

    let iter_class = find_class_u(env, "java/lang/Iterable");
    let m_iter = (f.GetMethodID)(env, iter_class,
        mc_jni::c("iterator"), mc_jni::c("()Ljava/util/Iterator;"));
    let iterator_class = find_class_u(env, "java/util/Iterator");
    let m_has = (f.GetMethodID)(env, iterator_class, mc_jni::c("hasNext"), mc_jni::c("()Z"));
    let m_next = (f.GetMethodID)(env, iterator_class, mc_jni::c("next"), mc_jni::c("()Ljava/lang/Object;"));

    let it = (f.CallObjectMethod)(env, iterable, m_iter);
    while (f.CallBooleanMethod)(env, it, m_has) {
        let e = (f.CallObjectMethod)(env, it, m_next);
        if !e.is_null() && !(f.IsSameObject)(env, e, self_ref) {
            if let Some(ep) = extract_entity(env, e) {
                out.push((ep, e));
                continue;
            }
            (f.DeleteLocalRef)(env, e);
        } else if !e.is_null() {
            (f.DeleteLocalRef)(env, e);
        }
    }
    (f.DeleteLocalRef)(env, it);
    out
}

unsafe fn extract_entity(env: *mut JNIEnv, entity: jobject) -> Option<EntityPos> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, entity);
    let mx = (f.GetMethodID)(env, cls, mc_jni::c("m_20185_"), mc_jni::c("()D"));
    let my = (f.GetMethodID)(env, cls, mc_jni::c("m_20186_"), mc_jni::c("()D"));
    let mz = (f.GetMethodID)(env, cls, mc_jni::c("m_20189_"), mc_jni::c("()D"));
    let mw = (f.GetMethodID)(env, cls, mc_jni::c("m_20205_"), mc_jni::c("()F"));
    let mh = (f.GetMethodID)(env, cls, mc_jni::c("m_20206_"), mc_jni::c("()F"));
    if mx.is_null() || my.is_null() || mz.is_null() { return None; }

    let x = (f.CallDoubleMethod)(env, entity, mx);
    let y = (f.CallDoubleMethod)(env, entity, my);
    let z = (f.CallDoubleMethod)(env, entity, mz);
    let w = if mw.is_null() { 0.6 } else { (f.CallFloatMethod)(env, entity, mw) };
    let h = if mh.is_null() { 1.8 } else { (f.CallFloatMethod)(env, entity, mh) };
    Some(EntityPos { x, y, z, width: w, height: h, kind: classify(env, entity) })
}

unsafe fn classify(env: *mut JNIEnv, entity: jobject) -> EntityKind {
    let f = (**env).v1_1;
    for (name, kind) in [
        ("net/minecraft/world/entity/player/Player", EntityKind::Player),
        ("net/minecraft/world/entity/monster/Monster", EntityKind::Monster),
        ("net/minecraft/world/entity/animal/Animal", EntityKind::Animal),
        ("net/minecraft/world/entity/item/ItemEntity", EntityKind::Item),
    ] {
        let c = find_class_u(env, name);
        if !c.is_null() && (f.IsInstanceOf)(env, entity, c) {
            return kind;
        }
    }
    EntityKind::Other
}

unsafe fn find_class_u(env: *mut JNIEnv, name: &str) -> jclass {
    let f = (**env).v1_1;
    let c = CString::new(name).unwrap();
    (f.FindClass)(env, c.as_ptr())
}
