//! Menu in-game rendu en GL immediate mode.
//! Navigation : fleches HAUT/BAS, ENTER toggle, INSERT ouvre/ferme.

use crate::config::{Status, Which, CONFIG, MENU_ITEMS};
use std::sync::atomic::Ordering;

// Polling clavier avec edge detection, pour navigation menu.
pub struct MenuInput {
    up:  bool,
    down: bool,
    enter: bool,
    insert: bool,
}

impl MenuInput {
    pub const fn new() -> Self {
        Self { up: false, down: false, enter: false, insert: false }
    }

    pub fn poll(&mut self) {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState,
            VK_UP, VK_DOWN, VK_RETURN, VK_INSERT};

        fn down(vk: i32) -> bool {
            unsafe { (GetAsyncKeyState(vk) as u16) & 0x8000 != 0 }
        }

        let up_now = down(VK_UP.0 as i32);
        let down_now = down(VK_DOWN.0 as i32);
        let enter_now = down(VK_RETURN.0 as i32);
        let ins_now = down(VK_INSERT.0 as i32);

        // edge triggered
        if ins_now && !self.insert {
            CONFIG.toggle_bool(Which::MenuOpen);
        }
        self.insert = ins_now;

        if !CONFIG.get(Which::MenuOpen) {
            self.up = up_now; self.down = down_now; self.enter = enter_now;
            return;
        }

        let count = MENU_ITEMS.len() as i32;
        if up_now && !self.up {
            let i = CONFIG.menu_index.load(Ordering::Relaxed);
            CONFIG.menu_index.store((i - 1).rem_euclid(count), Ordering::Relaxed);
        }
        if down_now && !self.down {
            let i = CONFIG.menu_index.load(Ordering::Relaxed);
            CONFIG.menu_index.store((i + 1).rem_euclid(count), Ordering::Relaxed);
        }
        if enter_now && !self.enter {
            let i = CONFIG.menu_index.load(Ordering::Relaxed) as usize;
            if let Some((which, _, _)) = MENU_ITEMS.get(i) {
                CONFIG.toggle_bool(*which);
            }
        }

        self.up = up_now;
        self.down = down_now;
        self.enter = enter_now;
    }
}

// === Dessin du menu via GL immediate mode ===

#[link(name = "opengl32")]
extern "system" {
    fn glEnable(cap: u32);
    fn glDisable(cap: u32);
    fn glBlendFunc(sfactor: u32, dfactor: u32);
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
    fn glGetIntegerv(pname: u32, data: *mut i32);
    fn glLineWidth(w: f32);
}

const GL_VIEWPORT:            u32 = 0x0BA2;
const GL_PROJECTION:          u32 = 0x1701;
const GL_MODELVIEW:           u32 = 0x1700;
const GL_BLEND:               u32 = 0x0BE2;
const GL_SRC_ALPHA:           u32 = 0x0302;
const GL_ONE_MINUS_SRC_ALPHA: u32 = 0x0303;
const GL_DEPTH_TEST:          u32 = 0x0B71;
const GL_TEXTURE_2D:          u32 = 0x0DE1;
const GL_LIGHTING:            u32 = 0x0B50;
const GL_QUADS:               u32 = 0x0007;
const GL_LINE_LOOP:           u32 = 0x0002;
const GL_ALL_ATTRIB_BITS:     u32 = 0xFFFFFFFF;

pub fn draw() {
    if !CONFIG.get(Which::MenuOpen) { return; }

    let mut vp = [0i32; 4];
    unsafe { glGetIntegerv(GL_VIEWPORT, vp.as_mut_ptr()); }
    let w = vp[2] as f32;
    let h = vp[3] as f32;

    let row_h = 22.0;
    let panel_w = 280.0;
    let panel_h = row_h * (MENU_ITEMS.len() as f32 + 1.5);
    let x = 20.0;
    let y = 60.0;

    let sel = CONFIG.menu_index.load(Ordering::Relaxed);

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

        // panneau fond
        glColor4f(0.05, 0.05, 0.08, 0.85);
        fill_rect(x, y, x + panel_w, y + panel_h);
        glColor4f(0.60, 0.20, 0.80, 1.0);
        glLineWidth(1.5);
        outline_rect(x, y, x + panel_w, y + panel_h);

        // titre (ligne colore)
        glColor4f(0.60, 0.20, 0.80, 1.0);
        fill_rect(x, y, x + panel_w, y + row_h);

        // chaque ligne
        for (i, (which, _, status)) in MENU_ITEMS.iter().enumerate() {
            let ry = y + row_h * (1.5 + i as f32);
            // highlight selection
            if i as i32 == sel {
                glColor4f(0.60, 0.20, 0.80, 0.30);
                fill_rect(x + 2.0, ry - row_h * 0.1, x + panel_w - 2.0, ry + row_h * 0.9);
            }
            // indicateur toggle (carre)
            let on = CONFIG.get(*which);
            let (r, g, b) = match (on, status) {
                (true, Status::Ready) => (0.40, 1.00, 0.50),
                (true, Status::Stub)  => (1.00, 0.70, 0.30),
                (false, _)            => (0.30, 0.30, 0.35),
            };
            glColor4f(r, g, b, 1.0);
            fill_rect(x + 10.0, ry + 3.0, x + 22.0, ry + 15.0);
            glColor4f(0.0, 0.0, 0.0, 1.0);
            outline_rect(x + 10.0, ry + 3.0, x + 22.0, ry + 15.0);
        }

        glMatrixMode(GL_PROJECTION); glPopMatrix();
        glMatrixMode(GL_MODELVIEW); glPopMatrix();
        glPopAttrib();
    }
}

unsafe fn fill_rect(x1: f32, y1: f32, x2: f32, y2: f32) {
    glBegin(GL_QUADS);
    glVertex2f(x1, y1);
    glVertex2f(x2, y1);
    glVertex2f(x2, y2);
    glVertex2f(x1, y2);
    glEnd();
}

unsafe fn outline_rect(x1: f32, y1: f32, x2: f32, y2: f32) {
    glBegin(GL_LINE_LOOP);
    glVertex2f(x1, y1);
    glVertex2f(x2, y1);
    glVertex2f(x2, y2);
    glVertex2f(x1, y2);
    glEnd();
}
