//! World -> screen-space projection pour les paquets ESP envoyes a l'overlay Tauri.
//!
//! Le format du paquet : x1,y1,x2,y2 sont en PIXELS PHYSIQUES (DPI non applique
//! cote overlay — il multiplie par devicePixelRatio lui-meme). Donc on envoie
//! ce que glGetIntegerv(GL_VIEWPORT) donne, qui est deja en pixels physiques.

use crate::entity_scan::{Camera, EntityPos};

pub struct Projected {
    pub x1: f32, pub y1: f32,
    pub x2: f32, pub y2: f32,
    pub tcx: f32, pub tcy: f32,
    pub dist: f32,
    pub on_screen: bool,
}

pub fn project(cam: &Camera, e: &EntityPos, viewport_w: f32, viewport_h: f32) -> Projected {
    let proj = perspective(cam.fov.to_radians(), viewport_w / viewport_h, 0.05, 512.0);
    let view = view_matrix(cam);

    let half = e.width * 0.5;
    let base_y = e.y as f32;
    let top_y = base_y + e.height;
    let corners: [[f32; 3]; 8] = [
        [e.x as f32 - half, base_y, e.z as f32 - half],
        [e.x as f32 + half, base_y, e.z as f32 - half],
        [e.x as f32 - half, base_y, e.z as f32 + half],
        [e.x as f32 + half, base_y, e.z as f32 + half],
        [e.x as f32 - half, top_y,  e.z as f32 - half],
        [e.x as f32 + half, top_y,  e.z as f32 - half],
        [e.x as f32 - half, top_y,  e.z as f32 + half],
        [e.x as f32 + half, top_y,  e.z as f32 + half],
    ];

    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut any_front = false;

    for c in &corners {
        let v = mat4_mul_vec4(&view, [c[0], c[1], c[2], 1.0]);
        let clip = mat4_mul_vec4(&proj, v);
        if clip[3] <= 0.001 { continue; }
        any_front = true;
        let ndc_x = clip[0] / clip[3];
        let ndc_y = clip[1] / clip[3];
        let sx = (ndc_x * 0.5 + 0.5) * viewport_w;
        let sy = (1.0 - (ndc_y * 0.5 + 0.5)) * viewport_h;
        if sx < min_x { min_x = sx; }
        if sy < min_y { min_y = sy; }
        if sx > max_x { max_x = sx; }
        if sy > max_y { max_y = sy; }
    }

    // centre pour tracer : milieu de la hauteur du bb
    let mid_x = e.x as f32;
    let mid_y = base_y + e.height * 0.5;
    let mid_z = e.z as f32;
    let v = mat4_mul_vec4(&view, [mid_x, mid_y, mid_z, 1.0]);
    let clip = mat4_mul_vec4(&proj, v);
    let (tcx, tcy) = if clip[3] > 0.001 {
        let nx = clip[0] / clip[3];
        let ny = clip[1] / clip[3];
        ((nx * 0.5 + 0.5) * viewport_w, (1.0 - (ny * 0.5 + 0.5)) * viewport_h)
    } else { (viewport_w * 0.5, viewport_h * 0.5) };

    let dx = e.x as f32 - cam.x;
    let dy = (base_y + e.height * 0.5) - cam.y;
    let dz = e.z as f32 - cam.z;
    let dist = (dx*dx + dy*dy + dz*dz).sqrt();

    Projected {
        x1: min_x, y1: min_y, x2: max_x, y2: max_y,
        tcx, tcy, dist, on_screen: any_front,
    }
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

fn view_matrix(cam: &Camera) -> [f32; 16] {
    let yaw   = cam.yaw.to_radians();
    let pitch = cam.pitch.to_radians();
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();

    let mut r = [0.0f32; 16];
    r[0] = cy;  r[2]  = -sy;
    r[5] = 1.0;
    r[8] = sy;  r[10] = cy;
    r[15] = 1.0;

    let mut px = [0.0f32; 16];
    px[0]  = 1.0;
    px[5]  = cp;  px[6]  = sp;
    px[9]  = -sp; px[10] = cp;
    px[15] = 1.0;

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
