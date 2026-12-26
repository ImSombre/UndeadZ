//! Collecte des entites via JNI.
//!
//! IMPORTANT : la version actuelle utilise les noms SRG des champs
//! Minecraft 1.20.1 (f_91074_, f_19853_, m_20185_, m_20186_, m_20189_).
//! Avec Forge en official-mappings runtime, ces noms peuvent ne pas
//! resoudre directement — garder les deux formes (SRG + reflection sur
//! getDeclaredFields pour fallback) est la meilleure strategie.
//!
//! Ce module expose `collect()` qui retourne la camera et la liste
//! des entites en world-space. Utilise par `gl_overlay`.

use jni_sys::{jclass, jobject, JNIEnv};
use std::ffi::CString;

use crate::jni_bridge;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub x: f32, pub y: f32, pub z: f32,
    pub yaw: f32, pub pitch: f32,
    pub fov: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct EntityPos {
    pub x: f32, pub y: f32, pub z: f32,
    pub width: f32, pub height: f32,
    pub kind: EntityKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityKind { Player, Monster, Animal, Item, Other }

pub fn collect() -> Option<(Camera, Vec<EntityPos>)> {
    jni_bridge::with_env(|env| unsafe {
        scan(env)
    }).flatten()
}

unsafe fn scan(env: *mut JNIEnv) -> Option<(Camera, Vec<EntityPos>)> {
    let f = (**env).v1_1;

    // Minecraft.getInstance()
    let mc_class = find_class(env, "net/minecraft/client/Minecraft")?;
    let m_get_instance = (f.GetStaticMethodID)(
        env, mc_class,
        c("m_91087_"), c("()Lnet/minecraft/client/Minecraft;"),
    );
    if m_get_instance.is_null() { return None; }
    let mc = (f.CallStaticObjectMethod)(env, mc_class, m_get_instance);
    if mc.is_null() { return None; }

    // Minecraft.level (field f_91073_) - ClientLevel
    let f_level = (f.GetFieldID)(env, mc_class, c("f_91073_"),
        c("Lnet/minecraft/client/multiplayer/ClientLevel;"));
    if f_level.is_null() { return None; }
    let level = (f.GetObjectField)(env, mc, f_level);
    if level.is_null() { return None; }

    // Minecraft.player (field f_91074_) - LocalPlayer
    let f_player = (f.GetFieldID)(env, mc_class, c("f_91074_"),
        c("Lnet/minecraft/client/player/LocalPlayer;"));
    if f_player.is_null() { return None; }
    let player = (f.GetObjectField)(env, mc, f_player);
    if player.is_null() { return None; }

    // Camera depuis player
    let player_class = (f.GetObjectClass)(env, player);
    let cam = read_camera(env, player, player_class)?;

    // level.entitiesForRendering() : Iterable<Entity>
    let level_class = (f.GetObjectClass)(env, level);
    let m_entities = (f.GetMethodID)(env, level_class,
        c("m_104735_"), c("()Ljava/lang/Iterable;"));
    if m_entities.is_null() { return None; }
    let iterable = (f.CallObjectMethod)(env, level, m_entities);
    if iterable.is_null() { return None; }

    let entities = iterate(env, iterable, player);

    Some((cam, entities))
}

unsafe fn read_camera(env: *mut JNIEnv, player: jobject, cls: jclass) -> Option<Camera> {
    let f = (**env).v1_1;
    // Position (m_20185_/6/9 pour x/y/z)
    let m_x = (f.GetMethodID)(env, cls, c("m_20185_"), c("()D"));
    let m_y = (f.GetMethodID)(env, cls, c("m_20186_"), c("()D"));
    let m_z = (f.GetMethodID)(env, cls, c("m_20189_"), c("()D"));
    let m_yaw   = (f.GetMethodID)(env, cls, c("m_146908_"), c("()F"));
    let m_pitch = (f.GetMethodID)(env, cls, c("m_146909_"), c("()F"));
    if m_x.is_null() || m_y.is_null() || m_z.is_null()
        || m_yaw.is_null() || m_pitch.is_null() { return None; }

    let x = (f.CallDoubleMethod)(env, player, m_x) as f32;
    let y = (f.CallDoubleMethod)(env, player, m_y) as f32 + 1.62; // eye height
    let z = (f.CallDoubleMethod)(env, player, m_z) as f32;
    let yaw   = (f.CallFloatMethod)(env, player, m_yaw);
    let pitch = (f.CallFloatMethod)(env, player, m_pitch);
    Some(Camera { x, y, z, yaw, pitch, fov: 70.0 })
}

unsafe fn iterate(env: *mut JNIEnv, iterable: jobject, self_ref: jobject) -> Vec<EntityPos> {
    let f = (**env).v1_1;
    let mut out = Vec::with_capacity(64);

    let iter_class = find_class_u(env, "java/lang/Iterable");
    if iter_class.is_null() { return out; }
    let m_iter = (f.GetMethodID)(env, iter_class,
        c("iterator"), c("()Ljava/util/Iterator;"));
    let iterator_class = find_class_u(env, "java/util/Iterator");
    let m_has = (f.GetMethodID)(env, iterator_class, c("hasNext"), c("()Z"));
    let m_next = (f.GetMethodID)(env, iterator_class, c("next"), c("()Ljava/lang/Object;"));

    let it = (f.CallObjectMethod)(env, iterable, m_iter);
    while (f.CallBooleanMethod)(env, it, m_has) {
        let e = (f.CallObjectMethod)(env, it, m_next);
        if !e.is_null() && !(f.IsSameObject)(env, e, self_ref) {
            if let Some(ep) = extract_entity(env, e) {
                out.push(ep);
            }
            (f.DeleteLocalRef)(env, e);
        }
    }
    (f.DeleteLocalRef)(env, it);
    out
}

unsafe fn extract_entity(env: *mut JNIEnv, entity: jobject) -> Option<EntityPos> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, entity);
    let m_x = (f.GetMethodID)(env, cls, c("m_20185_"), c("()D"));
    let m_y = (f.GetMethodID)(env, cls, c("m_20186_"), c("()D"));
    let m_z = (f.GetMethodID)(env, cls, c("m_20189_"), c("()D"));
    let m_bb_w = (f.GetMethodID)(env, cls, c("m_20205_"), c("()F"));
    let m_bb_h = (f.GetMethodID)(env, cls, c("m_20206_"), c("()F"));
    if m_x.is_null() || m_y.is_null() || m_z.is_null() { return None; }

    let x = (f.CallDoubleMethod)(env, entity, m_x) as f32;
    let y = (f.CallDoubleMethod)(env, entity, m_y) as f32;
    let z = (f.CallDoubleMethod)(env, entity, m_z) as f32;
    let w = if m_bb_w.is_null() { 0.6 } else { (f.CallFloatMethod)(env, entity, m_bb_w) };
    let h = if m_bb_h.is_null() { 1.8 } else { (f.CallFloatMethod)(env, entity, m_bb_h) };

    let kind = classify(env, entity);
    Some(EntityPos { x, y, z, width: w, height: h, kind })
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

unsafe fn find_class(env: *mut JNIEnv, name: &str) -> Option<jclass> {
    let r = find_class_u(env, name);
    if r.is_null() { None } else { Some(r) }
}
unsafe fn find_class_u(env: *mut JNIEnv, name: &str) -> jclass {
    let f = (**env).v1_1;
    let c = CString::new(name).unwrap();
    (f.FindClass)(env, c.as_ptr())
}

fn c(s: &str) -> *const std::os::raw::c_char {
    // retourne un pointeur vers une CString leakee. Appele sporadiquement.
    Box::leak(CString::new(s).unwrap().into_boxed_c_str()).as_ptr()
}
