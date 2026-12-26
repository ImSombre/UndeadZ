//! Etat partage des features. Tout en atomics pour acces concurrent
//! entre le thread input (polling clavier) et le thread render (hook GL).

use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};

pub struct Config {
    pub esp:          AtomicBool,
    pub tracers:      AtomicBool,
    pub aimbot:       AtomicBool,
    pub silent_aim:   AtomicBool,
    pub killaura:     AtomicBool,
    pub reach:        AtomicBool,
    pub nofall:       AtomicBool,
    pub fastplace:    AtomicBool,
    pub menu_open:    AtomicBool,

    /// Portee en 1/10 blocs : 30 = 3.0 blocs (vanilla), 60 = 6.0 blocs (max cheat).
    pub attack_range_x10: AtomicI32,
    /// FOV aimbot en degres (0-180).
    pub aim_fov_deg:  AtomicI32,
    /// Fluidite aimbot : 100 = snap, 10 = tres lent.
    pub aim_smooth:   AtomicI32,
    /// Portee ESP/tracers en blocs.
    pub esp_range:    AtomicI32,
    /// Cooldown killaura en ticks.
    pub aura_ticks:   AtomicI32,
    /// Menu : index de la ligne selectionnee.
    pub menu_index:   AtomicI32,
}

impl Config {
    pub const fn new() -> Self {
        Self {
            esp:              AtomicBool::new(false),
            tracers:          AtomicBool::new(false),
            aimbot:           AtomicBool::new(false),
            silent_aim:       AtomicBool::new(false),
            killaura:         AtomicBool::new(false),
            reach:            AtomicBool::new(false),
            nofall:           AtomicBool::new(false),
            fastplace:        AtomicBool::new(false),
            menu_open:        AtomicBool::new(false),
            attack_range_x10: AtomicI32::new(30),
            aim_fov_deg:      AtomicI32::new(45),
            aim_smooth:       AtomicI32::new(60),
            esp_range:        AtomicI32::new(128),
            aura_ticks:       AtomicI32::new(10),
            menu_index:       AtomicI32::new(0),
        }
    }

    pub fn toggle_bool(&self, which: Which) {
        self.ptr_of(which).fetch_xor(true, Ordering::SeqCst);
    }

    pub fn get(&self, which: Which) -> bool {
        self.ptr_of(which).load(Ordering::Relaxed)
    }

    fn ptr_of(&self, which: Which) -> &AtomicBool {
        match which {
            Which::Esp       => &self.esp,
            Which::Tracers   => &self.tracers,
            Which::Aimbot    => &self.aimbot,
            Which::SilentAim => &self.silent_aim,
            Which::Killaura  => &self.killaura,
            Which::Reach     => &self.reach,
            Which::NoFall    => &self.nofall,
            Which::FastPlace => &self.fastplace,
            Which::MenuOpen  => &self.menu_open,
        }
    }
}

pub static CONFIG: Config = Config::new();

#[derive(Clone, Copy)]
pub enum Which {
    Esp, Tracers, Aimbot, SilentAim, Killaura, Reach, NoFall, FastPlace, MenuOpen,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Status { Ready, Stub }

pub const MENU_ITEMS: &[(Which, &str, Status)] = &[
    (Which::Esp,       "ESP boxes",        Status::Ready),
    (Which::Tracers,   "Tracers",          Status::Ready),
    (Which::Aimbot,    "Aimbot",           Status::Ready),
    (Which::Killaura,  "KillAura",         Status::Ready),
    (Which::SilentAim, "Silent Aim",       Status::Stub),
    (Which::Reach,     "Reach extension",  Status::Stub),
    (Which::NoFall,    "NoFall",           Status::Stub),
    (Which::FastPlace, "FastPlace",        Status::Stub),
];
