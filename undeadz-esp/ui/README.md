# undeadz-esp UI (Electron)

Panneau de controle externe pour la DLL `undeadz-esp-core`. Dialogue avec
le core via WebSocket sur `localhost:17077`.

## Prerequis

- Node.js 18+
- La DLL + l'injecteur buildes : `cargo build --release` depuis `../`
  (produit `undeadz-esp.exe` + `undeadz_esp_core.dll` dans `../target/release/`)

## Lancer en dev

```
cd ui
npm install
npm start
```

Dans la fenetre :
1. Lance UndeadZ (via le launcher CZGames)
2. Attend le menu principal du jeu
3. Clique **Lancer l'injection**
4. Le statut passe de "deconnecte" a "connecte" (~1-2 s)
5. Toggle / regle ce que tu veux : les changements vont direct dans
   la DLL via WebSocket, pas de redemarrage

## Features

| Feature       | Statut            | Note                                      |
|---------------|-------------------|-------------------------------------------|
| ESP boxes     | implemente        | rectangle autour de chaque entite         |
| Tracers       | implemente        | ligne du centre vers chaque entite        |
| Aimbot        | implemente        | smooth + FOV reglables                    |
| KillAura      | implemente        | cooldown reglable, portee reglable        |
| Silent Aim    | non-implemente    | requiert hook packet Connection.send      |
| Reach         | non-implemente    | server-side check : besoin de patch serveur ou rien |
| NoFall        | non-implemente    | packet onGround spoof                     |
| FastPlace     | non-implemente    | requiert modif du delay client            |

## Build portable (binaire unique)

```
npm run build
```

Produit `dist/UndeadZ ESP X.X.X.exe` qui embarque :
- l'UI Electron
- `undeadz-esp.exe` (injecteur)
- `undeadz_esp_core.dll`

Un seul executable a distribuer.
