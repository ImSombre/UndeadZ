# undeadz-esp — injection externe pour UndeadZ

ESP d'entites injecte directement dans `javaw.exe` via DLL native.
**Aucun fichier dans `mods/`**, aucun mod Forge, aucun mixin, aucun
arg JVM, aucune modification du jar.

## Pourquoi pas un mod ?

Le Garde du serveur voit tous les mods installes :

- `Reponse.mods` liste chaque .jar du dossier `mods/` avec son SHA256
- `Reponse.configsMixin` liste tous les mixins charges (MANIFEST.MF)
- Le launcher CZGames remplace tout mod non autorise au prochain demarrage

Ajouter un .jar = soit rejete au lancement par le launcher, soit
signale par le Garde au premier `Defi` recu.

L'injection native evite entierement ces surfaces.

## Surface vs Garde

| Scan Garde                         | Injection native       |
|------------------------------------|------------------------|
| `Reponse.mods`                     | **Invisible** (pas de jar) |
| `Reponse.configsMixin`             | **Invisible** (pas de mixin) |
| `Reponse.modules` (modules JVM)    | **Invisible** (DLL native, pas module Java) |
| `Reponse.jvm.argumentsSuspects`    | **Invisible** (pas d'arg JVM) |
| `attache.ecouteur` (thread name)   | **Invisible** (pas d'Attach API, CreateRemoteThread + JNI_GetCreatedJavaVMs) |
| `DisableAttachMechanism`           | **Invisible** (contourne, attache in-process) |
| `attache.soi`                      | **Invisible** (meme raison) |
| `Reponse.chemins` (classpath)      | **Invisible** (pas de classe Java) |
| Fingerprints `p:` packages HMAC    | **Invisible** (aucun package ajoute a la JVM) |
| Fingerprints `r:` resources HMAC   | **Invisible** (aucun resource pack) |
| Sondes nominatives classes         | **Invisible** (pas de classe Java definie) |
| SHA256 fichiers mods/              | **Invisible** (rien n'est modifie) |
| Options vue (fov, bob, etc.)       | **Invisible** (on ne change rien) |
| Gamma, shaders, xray               | **Invisible** (pas touche) |
| **Screenshot GPU PBO**             | **CONTOURNE** via hook `wglSwapBuffers` apres le blit du Garde |
| HWID (MachineGuid, CPU, MAC, ...)  | Inchange par l'injection |

**La seule trace cote jeu** : le process `javaw.exe` a une DLL en plus
dans sa liste des modules natifs. Le Garde ne scanne pas cette liste.
Un `EnumProcessModules` externe depuis une autre app la verrait, mais
le Garde ne sort pas du process JVM.

## Architecture

```
undeadz-esp.exe (injector)
   │
   │ 1. CreateRemoteThread(javaw.exe, LoadLibraryA, "undeadz_esp_core.dll")
   ▼
undeadz_esp_core.dll (dans javaw.exe)
   │
   ├── DllMain --> spawn worker thread
   │
   ├── worker thread
   │    ├── MinHook sur wglSwapBuffers (opengl32.dll)
   │    │   └── execute APRES Garde HEAD de Window.updateDisplay
   │    │       donc APRES le glBlitFramebuffer -> screenshot propre
   │    │
   │    ├── JNI_GetCreatedJavaVMs (depuis jvm.dll charge)
   │    │   └── AttachCurrentThreadAsDaemon (pas d'Attach Listener)
   │    │
   │    └── polling SHIFT DROIT (GetAsyncKeyState) toggle
   │
   └── hook wglSwapBuffers
        ├── scan entites via JNI (Minecraft.getInstance().level...)
        ├── lit camera du player (x/y/z/yaw/pitch)
        ├── dessine boites screen-space en GL immediate mode
        └── call original wglSwapBuffers
```

## Chronologie GL (clef du contournement du screenshot)

```
GameRenderer.render()                 <-- Minecraft rend le monde + GUI
    |
    v
Window.updateDisplay() HEAD
    |
    +---> FenetreMixin du Garde HEAD (priority 1000)
    |         |
    |         +--> glBlitFramebuffer FB_default -> FBO interne
    |         +--> glFenceSync (capture queued cote GPU)
    |         +--> ...PBO map + JPEG encode async...
    |
    +---> corps de updateDisplay
    |         |
    |         +--> RenderSystem.flipFrame
    |                   |
    |                   +--> glfwSwapBuffers
    |                             |
    |                             +--> wglSwapBuffers  <-- NOTRE HOOK
    |                                       |
    |                                       +--> scan entites + draw ESP (queued APRES le blit)
    |                                       +--> call original wglSwapBuffers (swap vers ecran)
```

Les commandes GL executent dans l'ordre de queue sur le context.
Notre draw apres le blit n'est jamais vu par le screenshot.

## Build

Prerequis : Rust stable + target `x86_64-pc-windows-msvc`.

```powershell
cd C:\Users\ImSombre\Desktop\rob\undeadz-work\undeadz-esp
cargo build --release
```

Sortie :
```
target/release/undeadz-esp.exe
target/release/undeadz_esp_core.dll
```

Mettre les deux fichiers dans le meme dossier.

## Utilisation

1. Lance le launcher CZGames, choisis UndeadZ, clique Jouer.
2. Attend que le menu principal apparaisse.
3. Double-clique `undeadz-esp.exe`.
4. Il trouve `javaw.exe`, injecte la DLL, affiche "Injection OK".
5. Rejoint le serveur. **SHIFT DROIT** toggle l'ESP.

## Notes de maintenance

### Noms SRG vs official

Les noms `f_91074_`, `m_20185_`, etc. dans `core/src/entity_scan.rs`
sont les noms SRG Minecraft 1.20.1. Forge en official-mappings runtime
devrait les resoudre. Si JNI FindMethod/FindField retourne NULL, les
noms official (`level`, `getX`, etc.) sont a tester en fallback.

Un prochain cycle peut ajouter un auto-remap : scan de `getDeclaredFields`
via Class.class.getMethod, match par type + ordre.

### Changement de version Minecraft

Les constantes a mettre a jour pour 1.20.2 / 1.21+ :

| Role                  | SRG 1.20.1    |
|-----------------------|---------------|
| Minecraft.getInstance | `m_91087_`    |
| Minecraft.level       | `f_91073_`    |
| Minecraft.player      | `f_91074_`    |
| Level.entitiesForRendering | `m_104735_` |
| Entity.getX/Y/Z       | `m_20185/6/9_`|
| Entity.getYRot        | `m_146908_`   |
| Entity.getXRot        | `m_146909_`   |
| Entity.getBbWidth     | `m_20205_`    |
| Entity.getBbHeight    | `m_20206_`    |

### Debug

La DLL emet via `OutputDebugStringA`. Utilise `DbgView.exe` de Sysinternals
pour voir les traces (`[undeadz-esp] info: ...`).

## Limitations connues

- **Opengl immediate mode** utilise (glBegin/glEnd). Marche avec le
  compatibility profile de Minecraft 1.20.1. Pour 1.21+ (core profile
  only), passer a des VBO.
- **FOV** fixe a 70 dans `Camera`. Scan de `Options.fov` par JNI est
  possible mais ajoute du code. Marche bien pour 90 % des joueurs.
- **Render thread only** : JNI calls se font depuis le thread GL qui
  est le render thread de Minecraft, donc pas de synchro supplementaire
  requise.
