# undeadz-esp v5 — app Tauri (port de ApocalypseCraft ESP)

Logiciel externe style ancien. Deux fenetres :
- **main** : panneau de configuration (toggles, sliders, couleurs, touches,
  profils) — HTML/CSS herite du front ApocalypseCraft ESP, wholesale
- **overlay** : HUD transparent always-on-top, titre "Desktop Window Manager",
  rendu canvas (boxes, tracers, squelette, nametags, HP, armure, killfeed,
  sound radar, alerte derriere-toi, aimbot FOV)

## Architecture

```
┌──────────────────────┐        ┌───────────────────────────┐
│ app Tauri (main+     │ ←UDP── │ undeadz_esp_core.dll      │
│ overlay)             │ 47512  │ dans javaw.exe            │
│                      │ ──UDP→ │ hooke wglSwapBuffers      │
│                      │ 47513  │ projete + envoie entites  │
└──────────────────────┘        └───────────────────────────┘
```

**Differences cles vs ApocalypseCraft :**
- Java Attach API → **CreateRemoteThread + LoadLibraryA** (Garde detecte Attach Listener)
- `ff-payload.jar` agent Java → **undeadz_esp_core.dll** Rust (JNI depuis la DLL)
- Reste identique : UDP 47512/47513, meme format packets, meme overlay canvas

## Prerequis

- Rust stable
- Tauri CLI : `cargo install tauri-cli --version "^2.0.0"`

## Build & run en dev

```powershell
# 1. Build la DLL + injecteur (depuis la racine undeadz-esp/)
cargo build --release

# 2. Lance l'app Tauri (depuis app/src-tauri/)
cd app\src-tauri
cargo tauri dev
```

Dans la fenetre :
1. Lance UndeadZ via le launcher CZGames
2. Attend le menu principal
3. Dans l'app, clique **Inject** (le renderer trouve javaw.exe automatiquement)
4. L'overlay (fenetre invisible) commence a afficher les positions

## Build packaged

```powershell
cd app\src-tauri
cargo tauri build
```

Produit `target\release\bundle\nsis\UndeadZ ESP_X.X.X_x64-setup.exe`.

## Commandes Tauri exposees

Toutes sont appelables depuis le renderer via `window.api.*`
(voir `src/api-shim.js` pour le pont Tauri ↔ Electron API).

Commandes implementees :
- `inject` : injecte la DLL dans javaw.exe
- `find_mc` : cherche le process javaw.exe
- `send_config` : pousse la config courante vers la DLL (UDP 47513)
- `save_config` / `load_config` : persistence dans %APPDATA%\UndeadZESP\config.json

Commandes stub (toujours OK, non-wired a un vrai backend) :
- `check_license` / `activate_license` : retournent toujours valid (pas de licensing)
- `apply_update` / `toggle_anti_capture` / `set_random_title` : no-op
- `save_profile` / `load_profiles` / `delete_profile` : en memoire seulement

## Features cote DLL

| Feature       | Statut           |
|---------------|------------------|
| ESP boxes     | implemente       |
| Tracers       | implemente       |
| Aimbot        | implemente       |
| KillAura      | implemente       |
| Silent Aim    | non-implemente   |
| Reach         | non-implemente   |
| NoFall        | non-implemente   |
| FastPlace     | non-implemente   |

Les paquets UDP portent les entites en screen-space projection.
Nametags, HP, armure, weapon sont actuellement vides : il faut etendre
`core/src/entity_scan.rs` pour les lire via JNI (Player.getHealth,
Player.getMaxHealth, Player.getArmorValue, Player.getName, etc.).

## Fichiers principaux

```
app/
├── src/                        front HTML/CSS/JS herite
│   ├── index.html              panneau config
│   ├── overlay.html            HUD transparent
│   ├── overlay.js              render canvas (UDP → draw)
│   ├── overlay-shim.js         pont Tauri event → overlay.js
│   ├── renderer.js             panneau config logique
│   ├── api-shim.js             pont window.api.* → tauri invoke
│   └── styles.css              theme sombre
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json         2 fenetres : main + overlay
    └── src/
        ├── main.rs
        ├── lib.rs              UDP recv + Tauri commandes + stubs
        └── injector.rs         CreateRemoteThread + LoadLibraryA
```
