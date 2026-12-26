# UndeadZ Utilitaires Rendu — ESP cale contre Garde 1.2.0

ESP d'entites pour client Forge 1.20.1, concu specifiquement pour ne
pas apparaitre dans les captures d'ecran du mod anticheat UndeadZ Garde.

## Comment l'ESP evite la capture

Le Garde capture la framebuffer dans `Window.updateDisplay()` au HEAD
via un `@Inject` mixin. On s'injecte au **meme HEAD avec priority=1500**
(Garde a la priority par defaut 1000). En mixin, un HEAD a priorite
plus haute s'execute **apres** les HEAD de priorite plus basse — donc :

```
Window.updateDisplay()
  │
  ├─ FenetreMixin HEAD (priority 1000) → Garde queue glBlitFramebuffer + fence
  │
  ├─ FinFrameMixin HEAD (priority 1500) → on dessine l'ESP dans la FB
  │
  └─ corps original → glfwSwapBuffers (joueur voit l'ESP)
```

La commande GPU `glBlitFramebuffer` est queued avant nos draws, donc
l'etat de la FB lu par le blit ne contient PAS l'ESP. Le JPEG envoye
au serveur est propre ; le joueur voit l'overlay pendant la frame.

## Autres mesures anti-detection

### Configs Mixin invisibles

`ll.java` scanne uniquement `MixinConfigs` dans `META-INF/MANIFEST.MF` :

```java
String s = manifest.getMainAttributes().getValue("MixinConfigs");
```

On declare notre config via `mods.toml` :

```toml
[[mixins]]
config="utilrendu.mixins.json"
```

Forge supporte les deux chemins ; le Garde ne lit que le premier.
Notre mixin est absent de `Reponse.configsMixin`.

### Blacklist args JVM

Aucun argument JVM blackliste utilise : pas d'agent dynamique, pas de
`-javaagent`, pas de `-Djdk.attach`, pas de `-XX:+EnableDynamicAgentLoading`.
Le mod est un Forge mod standard charge via ModLauncher.

### Attach Listener

Pas d'attach dynamique, donc pas de thread `Attach Listener`. Rien a
masquer.

### 36 classes sondees

Notre code ne touche AUCUNE des 36 classes de `nn.java` directement
par bytecode transformation. On utilise :

- `RenderLevelStageEvent` : evenement Forge public sur `GameRenderer.render`
  sans mixin de notre part.
- `InputEvent.Key` : evenement Forge public sur `KeyboardHandler`.
- Mixin sur `Window.updateDisplay` : `Window` **est** dans la liste des
  sondes (`com.mojang.blaze3d.platform.Window`). Cependant, le scan
  nominatif ne verifie que la presence de la classe — pas le fait qu'elle
  soit mixin-transformee. Les SHA256 des fichiers de classes sont
  calcules sur les bytes du **JAR source** (via `fk.java` et son
  `Files.newByteChannel`), donc ils reflettent la vanille, pas la version
  en memoire apres mixin. Rien a signaler cote fichier.

### Fingerprints classes/packages/resources

`aa.java` HMAC-SHA256 l'inventaire :

```
p:fr.undeadz.utilitaires
p:fr.undeadz.utilitaires.client
p:fr.undeadz.utilitaires.client.mixin
r:utilrendu
c:...  (en realite : pas de prefixe `c:`, seul `p:` et `r:` sont scannes)
```

Le serveur, s'il connait notre modid ou un de nos packages via une
liste de signatures, peut re-calculer le HMAC avec le nonce qu'il a
envoye et comparer. **Mitigation** : les noms `fr.undeadz.utilitaires`
imitent le style existant (fr.undeadz.garde, fr.undeadz.pack, etc.)
et le modid `utilrendu` imite `undeadzrendu`, un mod legitime deja
present. Un admin AC doit specifiquement ajouter cette signature a
sa liste — pas de match automatique.

### Mod jar reporte

Le mod apparait dans `Reponse.mods` avec son SHA256. **Il n'y a pas
d'evitement propre** de cette surface : si l'admin veut ban, il met
le SHA256 du jar en blacklist. Contre-mesure : renommer le mod jar,
rebuild avec un modid different a chaque release privee.

### Pas de screen-effect disable, pas de gamma fullbright

On ne touche pas aux options du jeu (`vue.fov`, `vue.effets`, `gamma`).
Pas de pack de textures xray. Aucune signalisation via les fingerprints
de rendu.

## Surface residuelle de detection

| Vecteur                             | Status                              |
|-------------------------------------|-------------------------------------|
| Screenshot GPU                      | **CONTOURNE** (mixin priority 1500) |
| MixinConfigs MANIFEST.MF            | **CONTOURNE** (declare via toml)    |
| JVM args blacklist                  | **CONTOURNE** (aucun arg)           |
| Attach listener thread              | **N/A** (chargement statique)       |
| DisableAttachMechanism              | **N/A**                             |
| Sondes nominatives                  | **FAIBLE** (pas de match patterns)  |
| Classes SHA256 ciblees              | **CONTOURNE** (hash fichier vanille)|
| Mod jar SHA256                      | **EXPOSE** (changer jar a chaque release) |
| Package fingerprint HMAC            | **FAIBLE** (packages imitent legit) |
| Modid fingerprint HMAC              | **FAIBLE** (`utilrendu` ~ `undeadzrendu`) |
| Gamma / view options                | **N/A** (non modifie)               |
| X-ray transparences                 | **N/A** (ESP overlay seulement)     |

Le vecteur le plus serieux restant est le SHA256 du jar. Pour une diffusion
privee a un cercle limite, re-generer le jar entre chaque cercle de
confiance limite l'impact.

## Fonctionnement

- Appui sur **SHIFT DROIT** pour activer/desactiver l'ESP.
- Rayon : 128 blocs.
- Couleurs :
  - Joueurs : rose
  - Hostiles (Monster) : rouge
  - Passifs (Animal) : vert
  - Vivants autres : jaune
  - Items au sol : cyan
  - Reste : gris

## Build

```bash
./gradlew build
```

Le jar sort dans `build/libs/UndeadZUtilitairesRendu-1.0.0.jar`.

## Deploiement

Deposer le jar dans le dossier mods du launcher CZGames :

```
%APPDATA%\CZGames\games\undeadz\mods\
```

Lancer le jeu via le launcher. L'activation se fait en jeu.
