# UndeadZ Garde — Analyse approfondie (v1.2.0)

> **Version** : `undeadzgarde-1.2.0.jar`
> **Méthode** : décompilation CFR 0.152 + déchiffrement complet des strings obfusquées (script Python répliquant `ts.eO`/`ts.wU`)
> **Statut** : complément de `UNDEADZ-ANTICHEAT-ANALYSIS.md` — corrige plusieurs erreurs du premier passage et expose les vecteurs et surfaces non documentés.

Toutes les strings obfusquées ont été déchiffrées en reproduisant le PRNG Xorshift (`seed = key ^ (idx * -1640531527) ^ 0x7F4A7C15`) : 368 chaînes récupérées sur l'ensemble des 14 classes obfusquées + 7 classes api.

---

## 1. Corrections au document initial

Le premier document comporte quatre erreurs significatives.

### 1.1 — Le champ `nonce` n'est PAS renvoyé dans `Reponse`

Le premier doc affichait :
```java
public record Reponse(String session, byte[] nonce, …)
```

La signature réelle (`fr/undeadz/garde/api/Reponse.class`) :
```java
public record Reponse(
    long session,               // long, pas String
    List<byte[]> empreintes,
    List<Mod> mods,
    List<String> configsMixin,
    List<Integer> sondesTrouvees,       // bitpack, pas List<Boolean>
    List<Integer> ressourcesTrouvees,   // bitpack
    Jvm jvm,
    List<Pack> packs,
    String shader,
    double gamma,
    List<String> transparences,
    List<String> modelesVides,
    byte[] hwid,
    byte[] jeton,
    String os,
    Ecran ecran,
    long heureClient,
    List<Fichier> fichiers,
    List<Module> modules,
    List<String> chemins,
    byte[] shaderSha256,
    byte[] paquets,              // bytes, pas List<byte[]>
    List<String> indices
)
```

Le `nonce` du `Defi` **n'est jamais recopié tel quel dans `Reponse`**. Il est utilisé exclusivement comme clé HMAC-SHA256 pour :
- hasher les plages de fichiers (`empreintes`)
- hasher l'inventaire classes+packages+ressources (`paquets`)

Conséquence pratique : la liaison challenge→réponse repose sur un `session long` + les HMAC. Un client qui ne sait pas HMAC avec la clé `nonce` (serveur-généré) ne peut pas forger des `empreintes` ou des `paquets` valides, mais rien n'empêche de renvoyer des tableaux vides (`eO = new byte[0]` dans `ll.java` lorsque le Mac n'est pas initialisable).

### 1.2 — `paquets` n'est PAS une empreinte de trafic réseau

Le premier doc décrit « Fingerprints packets, Anomalies réseau (flood, fragments invalides) ».

Lecture réelle (`aa.java`) :
```java
TreeSet<String> treeSet = new TreeSet<>();
// 1) tous les noms de classes chargées
for (Class<?> c : …) treeSet.add("c:" + c.getName());
// 2) tous les noms de packages
for (Package p : classLoader.getDefinedPackages()) treeSet.add("p:" + p.getName());
// 3) tous les namespaces de ResourceManager
for (String ns : minecraft.m_91098_().m_7187_()) treeSet.add("r:" + ns);

Mac mac = Mac.getInstance("HmacSHA256");
mac.init(new SecretKeySpec(nonce, "HmacSHA256"));  // clé = nonce du Défi
for (String s : treeSet) treeSet2.add(Arrays.copyOf(mac.doFinal(s.getBytes(UTF_8)), 8));
```

C'est un **set de fingerprints 8 octets HMAC-SHA256 de l'inventaire JVM** (classes + packages + resource namespaces), trié, tronqué à 16 384 entrées, soit jusqu'à **128 Ko** par réponse. Le serveur ne peut pas inverser le HMAC mais peut vérifier la présence d'un nom candidat en calculant son propre HMAC avec le même `nonce`. C'est **le vrai mécanisme de détection de classes de cheat**, plus solide que les `sondes` nominatives.

### 1.3 — `ll.java` n'est pas le « builder 280 KB »

Dans l'arborescence réelle :
```
nn.class  21 579 octets  →  nn.java  899 749 octets  (bloat de constantes)
fk.class  11 979 octets  →  fk.java  418 709 octets
ll.class  15 778 octets  →  ll.java  286 487 octets
aa.class  17 186 octets  →  aa.java  272 483 octets
```

Le volume vient de l'obfuscation des strings (une string chiffrée de 2 Ko par call). En nombre de lignes de logique, `nn.java` (scan rendu/classes/mixins) et `fk.java` (HWID complet) sont les plus denses.

### 1.4 — `MAX_PLAGES` et `MAX_LONGUEUR_PLAGE` manquants

Le document initial n'énumère pas ces limites, pourtant critiques :

| Constante                 | Valeur       | Rôle                                                                 |
|---------------------------|--------------|----------------------------------------------------------------------|
| `MAX_PLAGES`              | 24           | Maximum de plages hashables par `Defi`                               |
| `MAX_LONGUEUR_PLAGE`      | 65 536       | 64 Ko max par plage                                                  |
| `MAX_SONDES`              | 128          | Classes à chercher                                                   |
| `MAX_RESSOURCES`          | 64           | Ressources à vérifier                                                |
| `MAX_CLASSES`             | 128          | Classes à inspecter en détail                                        |
| `MAX_PAQUETS`             | 16 384       | Fingerprints classes/packages (×8 = 128 Ko)                          |
| `TAILLE_EMPREINTE_PAQUET` | 8            | 8 octets par fingerprint                                             |
| `MAX_FPS_BATTEMENT`       | 100 000      | Garde-fou valeur FPS dans heartbeat                                  |
| `MAX_MEMOIRE_MO`          | 10 000 000   | Garde-fou mémoire en Mo                                              |
| `MAX_INDICES`             | 64           | Lignes d'indices libres (hints)                                      |
| `MAX_INDICE`              | 128          | Longueur d'un indice tronquée                                        |
| `MAX_FLUX_PAR_JOUEUR`     | 2            | Flux de fragments concurrents par joueur                             |
| `MAX_JPEG`                | 3 145 728    | 3 Mo max par image JPEG                                              |

---

## 2. Génération du HWID — reconstitution complète

Le fichier `fk.java` implémente le HWID. Toutes les strings étant déchiffrées, la chaîne de construction se lit intégralement :

### 2.1 — Composants collectés

Sous Windows, via JNA :
```
Registry  HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Cryptography   MachineGuid
Env       COMPUTERNAME
Env       PROCESSOR_IDENTIFIER
oshi      SystemInfo.getHardware().getComputerSystem().getHardwareUUID()
oshi      HardwareAbstractionLayer → CPU
oshi      interfaces reseau → MAC addresses
java      ManagementFactory.getPlatformMXBean(OperatingSystemMXBean).getTotalMemorySize()
java      ManagementFactory.getPlatformMXBean(OperatingSystemMXBean).getTotalPhysicalMemorySize()
```

Sous Linux :
```
/etc/machine-id
/var/lib/dbus/machine-id
HOSTNAME
```

Chaque champ est préfixé et inséré dans une liste d'indices, puis l'ensemble est HMAC-SHA256 :

| Préfixe   | Composant                             |
|-----------|---------------------------------------|
| `hw.cpu=` | Vendor+model du CPU                   |
| `hw.os=`  | `os.name + " " + os.arch`             |
| `hw.hote=`| HOSTNAME / COMPUTERNAME               |
| `hw.mem=` | Mémoire physique totale               |
| `hw.carte=` | HardwareUUID oshi                   |
| `hw.mac=` | MAC addresses triées                  |
| `hw.guid=`| MachineGuid registre / machine-id     |

### 2.2 — Filtrage des UUID fantoches

Trois UUID connus sont exclus :
```
00020003-0004-0005-0006-000700080009
03000200-0400-0500-0006-000700080009
12345678-1234-5678-90ab-cddeefaabbcc
```

Les MAC `0*|f*` (tout-zéro, tout-FF, adaptateurs virtuels mal programmés) sont filtrées par regex.

### 2.3 — Persistence sur disque

Un `client.dat` + `client.dat.tmp` est écrit dans le dossier de config du launcher. Ce fichier contient le **jeton d'installation** (16 octets) — label interne `UndeadZ Noyau identite`. Le label déchiffré révèle :

- clé HMAC fixe `"UndeadZ Noyau identite"` pour la dérivation stable
- label `"jeton d'installation"` pour la partie aléatoire
- 32 octets HWID matériel dérivé + 16 octets de jeton persistant

**Impact** : supprimer `client.dat` fait apparaître un nouveau jeton (16 octets), mais la partie matérielle (32 octets `hwid`) reste identique tant que la machine n'est pas modifiée. Le ban par `(hwid, jeton)` peut suivre machine ET installation. Un ban par `hwid` seul demande de changer carte réseau / OS / MachineGuid. Les trois UUID exclus montrent que l'équipe anti-cheat connaît déjà les évasions WMI classiques.

---

## 3. Contrôle d'accès client — `Reseau.poserClient`

Un seul `RecepteurClient` peut être posé pour la vie du process :

```java
static synchronized void poserClient(RecepteurClient r, Class<?> clazz) {
    if (r == null || client != null || !memeJar(clazz)) {
        remplacementsRefuses.incrementAndGet();  // compteur publique
        return;
    }
    client = r;
}
```

`memeJar()` compare :
1. `clazz.getModule() == Reseau.class.getModule()` (même module Java)
2. `CodeSource.getLocation()` identique

**Surface d'attaque** :
- Un second mod chargé **avant** `UndeadZGarde` qui pose un `RecepteurClient` factice via `GardeApi.poserClient` **réussit** : `client != null` au moment où la vraie classe tente, ce qui désactive le vrai récepteur. **Ordonnancement des mods** peut suffire — mais il faudrait avoir accès à l'API publique, ce qui exige `memeJar()` identique. Donc : il faudrait patcher le jar Garde pour ajouter sa propre classe dedans. Pas un bypass pratique du côté client.
- Le compteur `remplacementsRefuses` est accessible mais pas exposé au serveur — pas un vecteur de détection côté réseau.

---

## 4. Mode banc — double backdoor dev

Deux system properties sont lues :
```
undeadz.garde.banc                  → Protocole.banc()
undeadz.garde.banc.sansadaptation   → wp.java
undeadz.garde.presence              → "obligatoire" par défaut
```

`banc=true` provoque, dans `Reseau.recuParClient` :
```java
if (connection != null && connection.m_129531_() && !Protocole.banc()) return;
```
Les packets S2C **sur connexion mémoire** (singleplayer) sont normalement filtrés. `banc=true` les accepte — pour les tests internes développeur.

**La valeur `banc` est elle-même reportée dans les `indices`** (`banc=oui` → ligne d'indice). Donc l'activation est détectable côté serveur : vous auriez `banc=oui` ET un jeu en multijoueur = situation rare, instantanément repérable.

Toutefois, la détection côté JVM args n'inclut pas `-Dundeadz.garde.banc` **spécifiquement** — la blacklist contient `-Dundeadz.garde` qui matche **tout** préfixe. Mais : setter la property via `System.setProperty("undeadz.garde.banc", "true")` depuis un coagent **après** le démarrage de la JVM contourne la détection par scan `getInputArguments`. L'activation reste visible par `indices` car `GardeApi.banc()` est appelé juste avant l'envoi de la réponse. Pas de gain net.

---

## 5. JVM args — blacklist exacte

Depuis `ll.java` ligne 57, la liste des préfixes marqués "suspects" :

```java
private static final String[] eO = {
    "-javaagent",
    "-agentlib",
    "-agentpath",
    "-Xbootclasspath",
    "-noverify",
    "-Xverify:none",
    "-XX:+EnableDynamicAgentLoading",
    "-Djdk.attach",
    "-Xdebug",
    "-Xrunjdwp",
    "--patch-module",
    "-Djava.system.class.loader",
    "-XX:+AllowRedefinitionToAddDeleteMethods",
    "-XX:-BytecodeVerification",
    "-XX:+StartAttachListener",
    "-Dundeadz.garde"
};
```

`getInputArguments()` ne voit que les args passés **à la ligne de commande JVM**, pas les `System.setProperty` ultérieurs ni les flags définis dans un `jvm.cfg` lié au launcher Oracle. Par ailleurs :
- `jdwp` est également recherché en substring dans les args (voir aa.java) → même agent compilé avec un nom aléatoire est détecté si `jdwp` apparaît dans la commande.
- `jdk.attach.allowAttachSelf=true` passé en system property est explicitement reporté dans l'index `attache.soi=oui` sans attendre que l'arg CLI y soit.

### Détection d'attach dynamique

`aa.java` lit `HotSpotDiagnosticMXBean.getVMOption("DisableAttachMechanism").getValue()` via réflexion et liste les threads :
```
Boucle sur threadGroup racine → cherche un Thread.name == "Attach Listener"
```
La présence du thread **après** attache dynamique donne `attache.ecouteur=oui`. **Contournement** : renommer le thread via `Thread.currentThread().setName("...")` immédiatement après attache — ce thread tourne pour la durée de l'injection. Le nom `Attach Listener` est posé par la JVM, pas facile à prévenir mais peut être patché via JNI/attach-depuis-l'extérieur.

---

## 6. Shrinking adaptatif de la réponse

Section critique non évoquée dans le doc initial.

`ll.java` ligne 143 :
```java
for (int i = 0; i < 6; ++i) {
    int n = GardeApi.taille(throwable);
    if (n > 0 && n <= 4194240) return throwable;
    // inflation détectée → halving itératif
    if (!arrayList2.contains("reponse.reduite=oui")) 
        arrayList2.add("reponse.reduite=oui");
    list    = halve(list);     // mods
    list4   = halve(list4);    // configsMixin
    list5   = halve(list5);    // fichiers
    list6   = halve(list6);    // modules
    list7   = halve(list7);    // chemins
    byArray2 = Arrays.copyOf(byArray2, byArray2.length / 8 / 2 * 8);  // paquets
    throwable = …reconstruire la réponse…
}
```

Jusqu'à **6 halvings successifs**. Chaque halving `byArray2.length / 8 / 2 * 8` divise par 2 le nombre de fingerprints classe+package+resource.

### Vecteur de bypass

Les fingerprints `paquets` sont HMAC-SHA256 → distribution uniforme → la probabilité qu'un fingerprint donné survive un halving (sous-liste `[0 ; size/2)` d'un TreeSet trié) est **0.5** en moyenne. Après 3 halvings → **12.5 %** de survie par fingerprint ; après 6 → **1.56 %**.

**Comment forcer le shrinking** : inflater la réponse au-delà de 4 Mo. Leviers :
1. Charger jusqu'à 1024 mods factices (id/version/filename/SHA256 → ~200 octets/mod → 200 Ko plafond — insuffisant seul).
2. Déclarer de nombreux `MixinConfigs` dans le MANIFEST.MF — max 1024, suffisant si chaque config est nommée largement.
3. Générer un `jvm.getInputArguments` monstrueux (filtré à 64 args, 512 octets chacun → 32 Ko plafond).
4. Namespace-pollution : charger des resource packs avec beaucoup de namespaces (max 256 packs reportés).

Pour forcer 3 halvings, il faut ~16 Mo bruts. Les plafonds par champ compliquent : le path le plus réaliste est **gonfler `chemins`** (1024 chemins max, pas de limite stricte de taille par chemin autre que 255 chars) → ~250 Ko plafond.

Le vrai poids vient des **packs/mods** : chaque `Pack` triplet et chaque `Mod` quintuplet contribuent. Un repack massif de mods avec SHA256 présents force rapidement l'approche de 4 Mo.

**Mitigation anti-cheat** : après 6 halvings la réponse part quand même (ligne 159 `return throwable` même si toujours > 4 Mo, le `Codec` serveur peut la refuser → anomalie signalée). Donc le shrinking laisse une trace `reponse.reduite=oui` dans les indices — détectable, mais peut être masqué au prix d'un faux `indices` null : non possible côté client sans patch.

---

## 7. Scan rendu — items exacts collectés (`nn.java`)

### 7.1 — Hardcoded sondes de 36 classes Minecraft

```
net.minecraft.client.Minecraft
net.minecraft.client.renderer.GameRenderer
net.minecraft.client.renderer.LevelRenderer
net.minecraft.client.player.LocalPlayer
net.minecraft.client.player.AbstractClientPlayer
net.minecraft.client.multiplayer.ClientPacketListener
net.minecraft.client.multiplayer.MultiPlayerGameMode
net.minecraft.client.multiplayer.ClientLevel
net.minecraft.client.gui.Gui
net.minecraft.client.KeyboardHandler
net.minecraft.client.MouseHandler
net.minecraft.client.Camera
net.minecraft.client.renderer.LightTexture
net.minecraft.client.renderer.FogRenderer
net.minecraft.client.renderer.ItemInHandRenderer
net.minecraft.client.renderer.ScreenEffectRenderer
net.minecraft.client.renderer.entity.EntityRenderer
net.minecraft.client.renderer.entity.LivingEntityRenderer
net.minecraft.client.renderer.entity.player.PlayerRenderer
net.minecraft.client.renderer.block.BlockRenderDispatcher
net.minecraft.client.renderer.block.ModelBlockRenderer
net.minecraft.client.renderer.block.LiquidBlockRenderer
net.minecraft.client.renderer.chunk.ChunkRenderDispatcher
net.minecraft.client.Options
net.minecraft.client.KeyMapping
net.minecraft.network.Connection
net.minecraft.world.entity.Entity
net.minecraft.world.entity.LivingEntity
net.minecraft.world.entity.player.Player
net.minecraft.world.level.block.state.BlockBehaviour$BlockStateBase
net.minecraft.world.level.block.Block
net.minecraft.client.gui.screens.Screen
net.minecraft.client.gui.screens.ChatScreen
com.mojang.blaze3d.platform.Window
com.mojang.blaze3d.pipeline.RenderTarget
com.mojang.blaze3d.systems.RenderSystem
```

Ces 36 classes sont les **targets critiques** du mod. Un mixin qui patch l'une d'elles est susceptible d'affecter des mécaniques de rendu / input observées. Le serveur peut comparer les SHA256 de ces classes (via un `Defi.classes` ciblé avec plages de bytes) pour détecter les patches.

### 7.2 — Options de vue reportées à chaque réponse

Toutes extraites de `Options`:
```
vue.fov=              → fov cru (entier)
vue.effets=           → gui scale / screen effects scale
vue.balancement=      → bobbing on/off
vue.inclinaison=      → view bobbing distortion
vue.interface=        → hide gui
vue.distorsion=       → fov effect scale
```

**Détection ciblée** : chaque option "désactivée de manière suspecte" (bobbing, distortion, effects à zéro, GUI caché mid-combat) donne un signal. Les cheats qui désactivent le screen effect renderer (fire overlay, damage distortion) peuvent être repérés par `vue.effets=0`.

### 7.3 — Shader

```java
if (!ModList.get().isLoaded("oculus")) return "";
Class<?> clazz = Class.forName("net.irisshaders.iris.api.v0.IrisApi");
Object api = clazz.getMethod("getInstance").invoke(null);
// api.isShaderPackInUse() + getCurrentPackName()
```

Lecture via **réflexion Iris API** uniquement. Les shaders Optifine ne sont pas détectés par cette méthode (mais Optifine est incompatible avec Forge 1.20.1 moderne, donc non pertinent). Un shader custom hors-Iris (OpenGL direct) échappe au scan **nom** mais est détecté par SHA256 du dossier `shaderpacks` : `aa.java` → `aa.eO(nn2.eO, arrayList2)` hashe le dossier shader entier avec le SHA256 du pack comme clé.

### 7.4 — X-ray / transparences

Pour chaque Block enregistré, teste si `blockState.getLightBlock(…)` vaut 0 en conditions où un bloc opaque devrait bloquer la lumière. Les modèles vides (model.quads == 0) sont listés. **Limites** 256 chaque. Un cheat qui rend transparent **plus de 256 blocs** dépasse le cap — seuls les 256 premiers (ordre d'énumération) sont reportés.

---

## 8. Mixins — surface d'évasion

Le scan de configs Mixin dans `ll.java` lit **uniquement** l'attribut `MixinConfigs` du `MANIFEST.MF` :
```java
Manifest manifest = iModFileInfo.getFile().getSecureJar().moduleDataProvider().getManifest();
String s = manifest.getMainAttributes().getValue("MixinConfigs");
```

Forge 1.20.1 supporte deux déclarations de configs mixin :
1. `MixinConfigs: cfg1.json,cfg2.json` dans MANIFEST.MF (scanné)
2. Section `[[mixins]] config="…"` dans `mods.toml` (NON scanné)

Un cheat qui déclare ses mixins **uniquement via mods.toml** ne figure pas dans `configsMixin`. Validation à faire en test, mais la lecture statique indique l'absence du chemin mods.toml dans le scan.

**Le fichier mixin lui-même déclare ses targets** : si la config mixin json charge un mixin qui touche une des 36 classes sondées, les SHA256 de ces classes seraient modifiées (observables via `Defi.classes` + plages si le serveur sait quoi hasher). Mais le serveur doit connaître la position byte-exacte dans la classe compilée, ce qui est chronométrique à l'exécution (runtime transformation).

---

## 9. Capture GPU — contraintes exploitables

### 9.1 — Fence timeout 2 secondes

```java
private static final long eO = 2000L;
…
if (l - SF[n] > 2000L) {  // fence attend >2s
    wp.eO[n4] = 0;        // abandon de ce PBO
    ar.eO("lecture abandonnee", 1L);
}
```

Un stall GPU de >2s (frame freeze, pipeline drain, breakpoint depuis un tool externe sur la frame courante) **avorte la capture de ce frame**. Trois PBOs en rotation → si tous les trois sont expirés, aucune capture pendant le stall.

### 9.2 — Iconifié = pas de capture

```java
GLFW.glfwGetWindowAttrib(window, GLFW_ICONIFIED)
```
Fenêtre minimisée → `capture_fenetre` compteur incrémenté, pas d'image envoyée. **Vecteur** : forcer la fenêtre à état iconifié par scripting Windows (`ShowWindow(hwnd, SW_MINIMIZE)`) pendant une action incriminante → capture suspendue. Détection côté serveur : `fenetre_reduite` compteur monte anormalement. 

### 9.3 — Compteurs reporté

Ces compteurs sont reportés dans l'heartbeat :
```
capture_abandonnee
capture_fenetre
capture_n
capture_sautee
capture_suspensions
capture_us_max
capture_us_moy
fenetre_reduite
lecture abandonnee
```

Un bump anormal de `capture_sautee` ou `fenetre_reduite` est un signal de tampering.

### 9.4 — Skip si FPS bas

```
FPS < 15 → pas de capture
FPS < 30 → cap à 3 fps
```

Un cheat qui réduit intentionnellement les FPS (DRM-style bomb `while(true) { }`) peut suspendre la capture. Détection : `compteurs` et `images_encodees` figés en heartbeat.

---

## 10. Codec / Sérialisation — robustesse

Le `Codec` (fr/undeadz/garde/api/Codec.java, 773 lignes) sérialise les records en bytes compact. Des bugs classiques à vérifier (non analysés ici en détail) :
- Taille des Varint
- Bornes sur les listes (dépasser les max envoie `ErreurProtocole`)
- Fragmentation ré-assemble dans `Recolleur`

Les anomalies levées par Codec sont :
- `MAX_FRAGMENTS_FLUX = 140` → un attaquant qui envoie 141 fragments fait échouer le flux sans bloquer d'autres flux (ses deux flux ouverts restent dispo).
- `MAX_OCTETS_RECOLLAGE = 0x4000000` (64 Mo) → budget total de recollage global (tous joueurs).

### Entropie de `fluxId`

```java
fluxSuivant = new AtomicInteger((int)(System.nanoTime() & 0x3FFFL));
```

14 bits d'entropie initiale (`0x3FFFL` = 16 383), puis incrément atomique. Entre deux serveurs qui partagent le même `Recolleur` **ou** entre deux redémarrages rapprochés, **collisions probables**. Impact limité car le `fluxId` est scopé à un `(UUID joueur, flux)`.

---

## 11. Rate limit — rappel + burst

```
Capacité 200 jetons, recharge 100/s, coût 1 jeton/packet
```

Burst initial : **200 packets en 1 ms** → épuisé ; ensuite **100 pps** soutenu. À 30 000 octets par packet-fragment → burst 6 Mo instantané puis 3 Mo/s. Un attaquant qui vise à faire exploser `MAX_OCTETS_RECOLLAGE = 64 Mo` global a besoin de ~21 secondes de flood parfait et saturera son propre `MAX_OCTETS_JOUEUR = 8 Mo` en 2.7 s → le token bucket devient le vrai limiteur, pas les plafonds.

---

## 12. Circuit breakers — dérangement unique = désactivation permanente

```java
// qg.java
private static volatile boolean eO;   // tick handler
private static volatile boolean wU;   // render handler  
private static volatile boolean SF;   // capture
```

Et :
```java
// FenetreMixin
@Unique private boolean undeadzgarde$coupe;

@Inject(method = "updateDisplay", at = @At("HEAD"))
private void undeadzgarde$updateDisplay(CallbackInfo ci) {
    if (!this.undeadzgarde$coupe) {
        try { qg.wU(); }
        catch (Throwable t) { this.undeadzgarde$coupe = true; }
    }
}
```

**Une seule exception** dans `qg.wU()` depuis le mixin → `undeadzgarde$coupe = true` pour la vie du process. La capture d'écran **est définitivement désactivée** par n'importe quelle exception depuis `Window.updateDisplay()` HEAD. Un mod hostile peut : injecter son propre mixin de priorité supérieure qui jette systématiquement, désactivant le mixin Garde. Forge applique les mixins par ordre déclaratif — un cheat chargé avant Garde pourrait wrapper le mixin.

**Détection résiduelle** : `capture_n` figé → `mi.java` sait que la capture est inactive (string `capture inactive`) → signalement via les compteurs d'heartbeat. Mais l'heartbeat reste fonctionnel même si la capture est HS → donc le serveur voit que la capture est morte, pas forcément pourquoi.

---

## 13. Les 24 vecteurs de détection (table complète)

| # | Vecteur                      | Source                     | Clé HMAC    | Force      |
|---|------------------------------|----------------------------|-------------|------------|
| 1 | Hash de plages fichiers      | `ll.java` → mac.doFinal    | nonce       | 24 plages × 64Ko dynamique |
| 2 | HWID matériel                | `fk.java`                  | id stable   | MAC, CPU, mem, GUID, hostname |
| 3 | Jeton d'installation         | `fk.java` → client.dat     | id stable   | 16 octets persistants |
| 4 | Inventaire modules JVM       | `aa.java`                  | —           | couche + nom + fichier |
| 5 | Args JVM suspects            | `ll.java` ligne 57         | —           | 16 préfixes exacts |
| 6 | Attach listener thread       | `aa.java`                  | —           | nom de thread "Attach Listener" |
| 7 | DisableAttachMechanism       | `aa.java` via MXBean       | —           | lecture HotSpot |
| 8 | jdk.attach.allowAttachSelf   | `aa.java` system property  | —           | reporté explicitement |
| 9 | Fingerprints classes/pkgs/res| `aa.java`                  | **nonce**   | HMAC 8B × 16 384 |
|10 | Mods SHA256                  | `ll.java`                  | —           | jusqu'à 1024 mods |
|11 | Configs Mixin                | `ll.java` MANIFEST.MF only | —           | évadable via mods.toml |
|12 | Sondes nominatives           | `nn.java`                  | —           | 128 classes paramétrables |
|13 | Ressources nominatives       | `nn.java`                  | —           | 64 ressources |
|14 | Classes ciblées              | `nn.java`                  | —           | 128 classes inspectées |
|15 | Shader actif (Iris)          | `nn.java` IrisApi reflection | —         | nom + SHA256 pack |
|16 | X-ray transparences          | `nn.java`                  | —           | 256 blocs max |
|17 | X-ray modèles vides          | `nn.java`                  | —           | 256 modèles max |
|18 | Gamma (fullbright)           | `nn.java`                  | —           | double continu |
|19 | Resource packs               | `nn.java`                  | —           | 256 packs |
|20 | Options de vue               | `nn.java`                  | —           | 6 options (fov, bob, distortion…) |
|21 | Capture GPU                  | `wp.java`                  | —           | PBO async JPEG 1-15fps |
|22 | Compteurs heartbeat          | `ar.java` + `ca.java`      | —           | 60+ compteurs internes |
|23 | Mode banc                    | `aa.java` indice `banc=`   | —           | détection auto-signalement |
|24 | Anomalies de protocole       | `Reseau.java` + `Recolleur`| —           | rate, fragments, taille |

---

## 14. Résumé exécutif des découvertes vs premier doc

| Topic                                   | Premier doc              | Réalité                                       |
|-----------------------------------------|--------------------------|-----------------------------------------------|
| `nonce` dans `Reponse`                  | Oui, 32 octets           | **Non**, nonce = clé HMAC seulement           |
| `sondesTrouvees`                        | `List<Boolean>`          | `List<Integer>` bitpack                       |
| `paquets`                               | Fingerprints trafic réseau | **Inventaire classes/packages/resources HMAC** |
| Shrinking de réponse                    | Non mentionné            | **6 halvings itératifs sur 4 Mo**             |
| `jvm.cfg` + 16 flags blacklistés        | 2-3 exemples             | **Liste exhaustive de 16 préfixes**           |
| Mode `undeadz.garde.banc.sansadaptation`| Non mentionné            | **2e backdoor dev**                            |
| 36 classes sondées hardcodées           | Non mentionné            | **Liste exhaustive dans `nn.java`**           |
| Options de vue (fov, bob, …)            | Non mentionné            | **6 options reportées à chaque réponse**       |
| MixinConfigs ne lit que MANIFEST.MF     | Non mentionné            | **Évasion via mods.toml possible**             |
| HWID : filtrage WMI bogus + oshi + MAC  | "32 octets, algo obfusqué"| **Chaîne complète révélée**                   |
| client.dat persistence                  | Non mentionné            | **Jeton 16o réutilisé + HWID 32o dérivé**     |
| Fragment flux ID 14-bit entropy         | Non mentionné            | **Collisions probables au redémarrage**        |
| Fence 2000 ms + iconifié = skip capture | Non mentionné            | **Vecteurs d'évasion de screenshot**           |

---

## 15. Classement des vecteurs par difficulté d'évasion

**Facile (patch jar / mixin externe)**
- Désactiver `FenetreMixin` → capture HS
- Masquer les configs Mixin via mods.toml
- Masquer les classes de cheat avec un ClassLoader isolé (hors `getDefinedPackages` du CL root)

**Moyen (JNI / agent natif)**
- Renommer le thread "Attach Listener"
- Masquer les JVM args via JNI `JNI_GetCreatedJavaVMs` pour altérer la table des arguments
- Patch des HMAC pour renvoyer tableaux vides

**Difficile (modification matériel / VM)**
- HWID (change MachineGuid, MAC, CPU id)
- X-ray si ciblé par SHA256 de classe
- Bypass DisableAttachMechanism (positionné pré-JVM-start)

**Essentiellement impossible sans racine**
- Capture GPU PBO (si fenêtre non iconifiée, FPS normal) — image réelle du jeu
- Session binding HMAC sur fichiers si attaquant ne connaît pas `nonce`

---

*Document généré par décompilation statique et déchiffrement des strings.  
Aucune exécution du mod anticheat ni du jeu.  
Classification : analyse technique défensive.*
