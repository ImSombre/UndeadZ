//! Overlay OpenGL dessine pendant le hook `wglSwapBuffers`.
//!
//! On trace un cadre 2D en screen-space autour de chaque entite
//! visible. Projection via matrice MVP calculee ici depuis la
//! camera JNI (pas de dependance sur les matrices que Minecraft
//! a deja retire a ce stade de la frame).

use crate::entity_scan::{self, Camera, EntityKind, EntityPos};
use crate::state_mod;

// === Bindings OpenGL fixed-pipeline via opengl32.lib ===
#[link(name = "opengl32")]
extern "system" {
    fn glGetIntegerv(pname: u32, data: *mut i32);
    fn glEnable(cap: u32);
    fn glDisable(cap: u32);
    fn glBlendFunc(sfactor: u32, dfactor: u32);
    fn glLineWidth(width: f32);
    fn glMatrixMode(mode: u32);
    fn glLoadIdentity();
    fn glPushMatrix();
    fn glPopMatrix();
    fn glOrtho(l: f64, r: f64, b: f64, t: f64, n: f64, f: f64);
    fn glColor4f(r: f32, g: f32, b: f32, a: f32);
    fn glBegin(mode: u32);
    fn glEnd();
    fn glVertex2f(x: f32, y: f32);
    fn glPushAttrib(mask: u32);
    fn glPopAttrib();
}

// Constantes GL utilisees
const GL_VIEWPORT:            u32 = 0x0BA2;
const GL_PROJECTION:          u32 = 0x1701;
const GL_MODELVIEW:           u32 = 0x1700;
const GL_BLEND:               u32 = 0x0BE2;
const GL_SRC_ALPHA:           u32 = 0x0302;
const GL_ONE_MINUS_SRC_ALPHA: u32 = 0x0303;
const GL_DEPTH_TEST:          u32 = 0x0B71;
const GL_TEXTURE_2D:          u32 = 0x0DE1;
const GL_LIGHTING:            u32 = 0x0B50;
const GL_LINE_LOOP:           u32 = 0x0002;
const GL_ALL_ATTRIB_BITS:     u32 = 0xFFFFFFFF;

pub fn draw_overlay() {
    let Some((cam, entities)) = entity_scan::collect() else { return };
    if entities.is_empty() { return; }

    // Dimensions du viewport GL actuel
    let mut vp = [0i32; 4];
    unsafe { glGetIntegerv(GL_VIEWPORT, vp.as_mut_ptr()); }
    let w = vp[2] as f32;
    let h = vp[3] as f32;
    if w <= 0.0 || h <= 0.0 { return; }

    // Projection perspective + view depuis la camera
    let proj = perspective(cam.fov.to_radians(), w / h, 0.05, 512.0);
    let view = view_matrix(cam);

    unsafe {
        glPushAttrib(GL_ALL_ATTRIB_BITS);
        glMatrixMode(GL_PROJECTION); glPushMatrix(); glLoadIdentity();
        glOrtho(0.0, w as f64, h as f64, 0.0, -1.0, 1.0);
        glMatrixMode(GL_MODELVIEW); glPushMatrix(); glLoadIdentity();

        glDisable(GL_DEPTH_TEST);
        glDisable(GL_TEXTURE_2D);
        glDisable(GL_LIGHTING);
        glEnable(GL_BLEND);
        glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
        glLineWidth(1.5);

        for e in &entities {
            if dist_sq(&cam, e) > state_mod::MAX_DIST * state_mod::MAX_DIST { continue; }
            let (color_r, color_g, color_b) = color_for(e.kind);
            let Some(rect) = project_aabb(e, &proj, &view, w, h) else { continue };
            let (x1, y1, x2, y2) = rect;
            glColor4f(color_r, color_g, color_b, 1.0);
            glBegin(GL_LINE_LOOP);
            glVertex2f(x1, y1);
            glVertex2f(x2, y1);
            glVertex2f(x2, y2);
            glVertex2f(x1, y2);
            glEnd();
        }

        glMatrixMode(GL_PROJECTION); glPopMatrix();
        glMatrixMode(GL_MODELVIEW); glPopMatrix();
        glPopAttrib();
    }
}

fn dist_sq(c: &Camera, e: &EntityPos) -> f32 {
    let dx = e.x - c.x; let dy = e.y - c.y; let dz = e.z - c.z;
    dx*dx + dy*dy + dz*dz
}

fn color_for(k: EntityKind) -> (f32, f32, f32) {
    match k {
        EntityKind::Player   => (1.0, 0.18, 0.44),
        EntityKind::Monster  => (1.0, 0.30, 0.18),
        EntityKind::Animal   => (0.30, 1.0, 0.41),
        EntityKind::Item     => (0.30, 0.83, 1.0),
        EntityKind::Other    => (1.0, 0.85, 0.30),
    }
}

/// Projette la boite 3D en screen-space et retourne (x1, y1, x2, y2).
fn project_aabb(e: &EntityPos, proj: &[f32; 16], view: &[f32; 16],
                w: f32, h: f32) -> Option<(f32, f32, f32, f32)> {
    let half = e.width * 0.5;
    let corners = [
        [e.x - half, e.y,            e.z - half],
        [e.x + half, e.y,            e.z - half],
        [e.x - half, e.y,            e.z + half],
        [e.x + half, e.y,            e.z + half],
        [e.x - half, e.y + e.height, e.z - half],
        [e.x + half, e.y + e.height, e.z - half],
        [e.x - half, e.y + e.height, e.z + half],
        [e.x + half, e.y + e.height, e.z + half],
    ];
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut in_front = 0;
    for c3 in &corners {
        let v = mat4_mul_vec4(view, [c3[0], c3[1], c3[2], 1.0]);
        let clip = mat4_mul_vec4(proj, v);
        if clip[3] <= 0.001 { continue; }
        in_front += 1;
        let ndc_x = clip[0] / clip[3];
        let ndc_y = clip[1] / clip[3];
        let sx = (ndc_x * 0.5 + 0.5) * w;
        let sy = (1.0 - (ndc_y * 0.5 + 0.5)) * h;
        if sx < min_x { min_x = sx; }
        if sy < min_y { min_y = sy; }
        if sx > max_x { max_x = sx; }
        if sy > max_y { max_y = sy; }
    }
    if in_front == 0 { return None; }
    if (max_x - min_x) < 1.0 || (max_y - min_y) < 1.0 { return None; }
    Some((
        min_x.clamp(0.0, w),
        min_y.clamp(0.0, h),
        max_x.clamp(0.0, w),
        max_y.clamp(0.0, h),
    ))
}

fn perspective(fov_y: f32, aspect: f32, near: f32, far: f32) -> [f32; 16] {
    let f = 1.0 / (fov_y * 0.5).tan();
    let mut m = [0.0; 16];
    m[0]  =  f / aspect;
    m[5]  =  f;
    m[10] =  (far + near) / (near - far);
    m[11] = -1.0;
    m[14] =  (2.0 * far * near) / (near - far);
    m
}

fn view_matrix(cam: Camera) -> [f32; 16] {
    let yaw   = cam.yaw.to_radians();
    let pitch = cam.pitch.to_radians();
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();

    // Ry(yaw)
    let mut r = [0.0f32; 16];
    r[0]  =  cy;    r[2]  =  -sy;
    r[5]  =  1.0;
    r[8]  =  sy;    r[10] =  cy;
    r[15] = 1.0;
    // Rx(pitch)
    let mut px = [0.0f32; 16];
    px[0]  = 1.0;
    px[5]  =  cp;  px[6]  =  sp;
    px[9]  = -sp;  px[10] =  cp;
    px[15] = 1.0;
    // T(-cam)
    let mut t = identity();
    t[12] = -cam.x; t[13] = -cam.y; t[14] = -cam.z;

    let rt = mat4_mul(&r, &t);
    mat4_mul(&px, &rt)
}

fn identity() -> [f32; 16] {
    let mut m = [0.0; 16];
    m[0] = 1.0; m[5] = 1.0; m[10] = 1.0; m[15] = 1.0;
    m
}

fn mat4_mul(a: &[f32; 16], b: &[f32; 16]) -> [f32; 16] {
    let mut o = [0.0; 16];
    for i in 0..4 { for j in 0..4 {
        let mut s = 0.0;
        for k in 0..4 { s += a[i + k * 4] * b[k + j * 4]; }
        o[i + j * 4] = s;
    }}
    o
}

fn mat4_mul_vec4(m: &[f32; 16], v: [f32; 4]) -> [f32; 4] {
    [
        m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12]*v[3],
        m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13]*v[3],
        m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]*v[3],
        m[3]*v[0]+m[7]*v[1]+m[11]*v[2]+m[15]*v[3],
    ]
}
