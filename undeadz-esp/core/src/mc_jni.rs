//! Appels JNI cibles Minecraft 1.20.1. Toutes les signatures ici.
//!
//! Noms SRG 1.20.1 (Forge official-mappings runtime les resout).

use jni_sys::{jclass, jfieldID, jmethodID, jobject, JNIEnv};
use std::ffi::CString;

use crate::jni_bridge;

pub fn with_env<F, R>(f: F) -> Option<R>
where F: FnOnce(*mut JNIEnv) -> R
{
    jni_bridge::with_env(f)
}

pub fn c(s: &str) -> *const std::os::raw::c_char {
    Box::leak(CString::new(s).unwrap().into_boxed_c_str()).as_ptr()
}

pub unsafe fn find_class(env: *mut JNIEnv, name: &str) -> jclass {
    let f = (**env).v1_1;
    let cs = CString::new(name).unwrap();
    (f.FindClass)(env, cs.as_ptr())
}

/// Retourne l'instance singleton Minecraft via Minecraft.getInstance().
pub unsafe fn get_minecraft(env: *mut JNIEnv) -> Option<jobject> {
    let f = (**env).v1_1;
    let cls = find_class(env, "net/minecraft/client/Minecraft");
    if cls.is_null() { return None; }
    let m = (f.GetStaticMethodID)(env, cls, c("m_91087_"),
        c("()Lnet/minecraft/client/Minecraft;"));
    if m.is_null() { return None; }
    let o = (f.CallStaticObjectMethod)(env, cls, m);
    if o.is_null() { None } else { Some(o) }
}

/// Minecraft.player (field LocalPlayer, SRG f_91074_).
pub unsafe fn get_player(env: *mut JNIEnv, mc: jobject) -> Option<jobject> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, mc);
    let fid = (f.GetFieldID)(env, cls, c("f_91074_"),
        c("Lnet/minecraft/client/player/LocalPlayer;"));
    if fid.is_null() { return None; }
    let o = (f.GetObjectField)(env, mc, fid);
    if o.is_null() { None } else { Some(o) }
}

/// Minecraft.level (field ClientLevel, SRG f_91073_).
pub unsafe fn get_level(env: *mut JNIEnv, mc: jobject) -> Option<jobject> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, mc);
    let fid = (f.GetFieldID)(env, cls, c("f_91073_"),
        c("Lnet/minecraft/client/multiplayer/ClientLevel;"));
    if fid.is_null() { return None; }
    let o = (f.GetObjectField)(env, mc, fid);
    if o.is_null() { None } else { Some(o) }
}

/// Minecraft.gameMode (field MultiPlayerGameMode, SRG f_91072_).
pub unsafe fn get_game_mode(env: *mut JNIEnv, mc: jobject) -> Option<jobject> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, mc);
    let fid = (f.GetFieldID)(env, cls, c("f_91072_"),
        c("Lnet/minecraft/client/multiplayer/MultiPlayerGameMode;"));
    if fid.is_null() { return None; }
    let o = (f.GetObjectField)(env, mc, fid);
    if o.is_null() { None } else { Some(o) }
}

/// Entity.getX / getY / getZ (SRG m_20185_/6/9), Entity.getYRot/getXRot (m_146908_/9).
pub struct Pos { pub x: f64, pub y: f64, pub z: f64, pub yaw: f32, pub pitch: f32 }
pub unsafe fn read_pos_rot(env: *mut JNIEnv, entity: jobject) -> Option<Pos> {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, entity);
    let mx = (f.GetMethodID)(env, cls, c("m_20185_"), c("()D"));
    let my = (f.GetMethodID)(env, cls, c("m_20186_"), c("()D"));
    let mz = (f.GetMethodID)(env, cls, c("m_20189_"), c("()D"));
    let myaw = (f.GetMethodID)(env, cls, c("m_146908_"), c("()F"));
    let mpch = (f.GetMethodID)(env, cls, c("m_146909_"), c("()F"));
    if mx.is_null() || my.is_null() || mz.is_null() { return None; }
    Some(Pos {
        x: (f.CallDoubleMethod)(env, entity, mx),
        y: (f.CallDoubleMethod)(env, entity, my),
        z: (f.CallDoubleMethod)(env, entity, mz),
        yaw:   if myaw.is_null() { 0.0 } else { (f.CallFloatMethod)(env, entity, myaw) },
        pitch: if mpch.is_null() { 0.0 } else { (f.CallFloatMethod)(env, entity, mpch) },
    })
}

/// Entity.setYRot(float) SRG m_146922_ / setXRot(float) SRG m_146926_.
pub unsafe fn set_rotation(env: *mut JNIEnv, entity: jobject, yaw: f32, pitch: f32) {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, entity);
    let myaw = (f.GetMethodID)(env, cls, c("m_146922_"), c("(F)V"));
    let mpch = (f.GetMethodID)(env, cls, c("m_146926_"), c("(F)V"));
    if !myaw.is_null() {
        let args = [jni_sys::jvalue { f: yaw }];
        (f.CallVoidMethodA)(env, entity, myaw, args.as_ptr());
    }
    if !mpch.is_null() {
        let args = [jni_sys::jvalue { f: pitch }];
        (f.CallVoidMethodA)(env, entity, mpch, args.as_ptr());
    }
}

/// MultiPlayerGameMode.attack(Player, Entity) SRG m_105223_.
pub unsafe fn attack(env: *mut JNIEnv, gm: jobject, player: jobject, target: jobject) {
    let f = (**env).v1_1;
    let cls = (f.GetObjectClass)(env, gm);
    let m = (f.GetMethodID)(env, cls, c("m_105223_"),
        c("(Lnet/minecraft/world/entity/player/Player;Lnet/minecraft/world/entity/Entity;)V"));
    if m.is_null() { return; }
    let args = [
        jni_sys::jvalue { l: player },
        jni_sys::jvalue { l: target },
    ];
    (f.CallVoidMethodA)(env, gm, m, args.as_ptr());
}

/// Player.swing(InteractionHand MAIN_HAND) SRG m_6674_.
pub unsafe fn swing(env: *mut JNIEnv, player: jobject) {
    let f = (**env).v1_1;
    // InteractionHand.MAIN_HAND enum value
    let hand_cls = find_class(env, "net/minecraft/world/InteractionHand");
    if hand_cls.is_null() { return; }
    let fid_main = (f.GetStaticFieldID)(env, hand_cls, c("MAIN_HAND"),
        c("Lnet/minecraft/world/InteractionHand;"));
    if fid_main.is_null() { return; }
    let main_hand = (f.GetStaticObjectField)(env, hand_cls, fid_main);
    if main_hand.is_null() { return; }

    let cls = (f.GetObjectClass)(env, player);
    let m = (f.GetMethodID)(env, cls, c("m_6674_"),
        c("(Lnet/minecraft/world/InteractionHand;)V"));
    if m.is_null() { return; }
    let args = [jni_sys::jvalue { l: main_hand }];
    (f.CallVoidMethodA)(env, player, m, args.as_ptr());
}
