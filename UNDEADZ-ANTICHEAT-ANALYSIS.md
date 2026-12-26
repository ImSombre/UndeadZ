# UndeadZ Garde — Analyse technique de l'anticheat

> **Version analysée** : `undeadzgarde-1.2.0.jar`
> **Plateforme** : Forge 1.20.1 (47.3.22)
> **Launcher** : CZGames (CDN `cdn.cobblestar.fr`)
> **Date d'analyse** : 2026-12-26
> **Méthode** : Décompilation CFR 0.152

---

## Table des matières

1. [Vue d'ensemble](#vue-densemble)
2. [Architecture réseau](#architecture-réseau)
3. [Protocole de communication](#protocole-de-communication)
4. [Système challenge-response](#système-challenge-response)
5. [Capture d'écran](#capture-décran)
6. [Collecte de données client](#collecte-de-données-client)
7. [Obfuscation des strings](#obfuscation-des-strings)
8. [Mixin hooks](#mixin-hooks)
9. [Classes obfusquées — cartographie](#classes-obfusquées--cartographie)
10. [Synthèse des détections](#synthèse-des-détections)

---

## Vue d'ensemble

UndeadZ Garde est un mod anticheat côté client + serveur pour Minecraft Forge 1.20.1. Il utilise un système de **challenge-response** : le serveur envoie des défis, le client collecte des informations sur son environnement et les renvoie.

### Points clés

- Canal Forge custom : `undeadzgarde:main`
- Communication bidirectionnelle via packets Forge (pas de socket externe)
- Capture d'écran GPU en temps réel
- Inventaire complet du client (mods, JVM, modules, fichiers)
- Obfuscation lourde des strings via XOR cipher
- Mixin hook sur le rendu pour capturer chaque frame
- Mode "banc" (test) activable via system property

### Structure du JAR

```
fr/undeadz/garde/
├── UndeadZGarde.java          — Point d'entrée (@Mod)
├── api/
│   ├── Protocole.java         — Constantes du protocole
│   ├── Reseau.java            — Couche réseau (envoi/réception)
│   ├── Codec.java             — Sérialisation des messages
│   ├── Defi.java              — Challenge serveur → client
│   ├── Reponse.java           — Réponse client → serveur
│   ├── DemandeCapture.java    — Demande de screenshot
│   ├── ImageCapture.java      — Image JPEG envoyée au serveur
│   ├── FinCapture.java        — Fin de capture
│   ├── Battement.java         — Heartbeat
│   ├── ReglagesClient.java    — Configuration envoyée au client
│   ├── RecepteurClient.java   — Interface de réception client
│   ├── GardeApi.java          — API publique
│   ├── ServeurGarde.java      — Interface serveur
│   ├── Recolleur.java         — Réassembleur de fragments
│   ├── Fragment.java          — Fragment de message
│   ├── MessageC2S.java        — Interface messages client→serveur
│   ├── MessageS2C.java        — Interface messages serveur→client
│   └── ErreurProtocole.java   — Erreurs de protocole
├── mixin/
│   └── FenetreMixin.java      — Hook sur Window.updateDisplay()
└── a/                          — Classes obfusquées
    ├── qg.java                — Contrôleur client principal
    ├── ts.java                — Déchiffrement des strings
    ├── ll.java                — Constructeur de réponse (280 KB)
    ├── wp.java                — Capture d'écran GPU (OpenGL PBO)
    ├── mi.java                — Gestionnaire de captures
    ├── bz.java                — File d'envoi réseau
    ├── sq.java                — Encodeur JPEG + pool mémoire
    ├── ca.java                — Heartbeat client
    ├── nn.java                — Scanner de classes/modules
    ├── fk.java                — Scanner de fichiers
    ├── md.java                — Détection d'environnement
    ├── ar.java                — Logger/état global
    ├── ni.java                — Logger nommé
    └── aa.java                — Utilitaires
```

---

## Architecture réseau

### Canal Forge

```java
// Protocole.java
public static final ResourceLocation CANAL = new ResourceLocation("undeadzgarde", "main");
```

Enregistré via `NetworkRegistry.newEventChannel()` dans `Reseau.initialiser()`.

Le canal accepte les clients qui ne l'ont pas (`acceptMissingOr("1")`) sauf si la system property `undeadz.garde.presence` vaut `"obligatoire"` (valeur par défaut).

### Rate limiting

Le serveur applique un **token bucket** par joueur :
- **Capacité** : 200 jetons
- **Recharge** : 100 jetons/seconde
- **Coût** : 1 jeton par paquet
- **Effet** : > 100 paquets/seconde → paquets jetés + anomalie signalée

```java
// Reseau.EtatJoueur
synchronized boolean jeton(long l) {
    this.jetons = Math.min(200.0, this.jetons + (double)((l - this.dernier) * 100L) / 1000.0);
    this.dernier = l;
    if (this.jetons < 1.0) return false;
    this.jetons -= 1.0;
    return true;
}
```

### Fragmentation

Les messages > 30 000 octets sont découpés en fragments :
- **Taille fragment** : 30 000 octets max
- **Fragments max** : 140 par message
- **Taille max message** : 4 194 304 octets (4 Mo)
- Chaque fragment porte un `fluxId`, `type`, `index`, `total` et `données`
- Le `Recolleur` côté serveur réassemble et détecte les anomalies (timeout, doublons, flux manquants)

### Vérification d'origine

```java
// Reseau.poserClient()
static synchronized void poserClient(RecepteurClient recepteurClient, Class<?> clazz) {
    if (recepteurClient == null || client != null || !Reseau.memeJar(clazz)) {
        remplacementsRefuses.incrementAndGet();
        return;
    }
    client = recepteurClient;
}
```

`memeJar()` vérifie que la classe appelante :
1. Est dans le même module Java que `Reseau`
2. Provient du même JAR (comparaison des `CodeSource.getLocation()`)

---

## Protocole de communication

### Messages serveur → client (S2C)

| Type | Classe | Rôle |
|------|--------|------|
| Réglages | `ReglagesClient` | Configuration initiale (capture, heartbeat) |
| Défi | `Defi` | Challenge cryptographique + scan demandé |
| Demande de capture | `DemandeCapture` | Demande de screenshot(s) |

### Messages client → serveur (C2S)

| Type | Classe | Rôle |
|------|--------|------|
| Réponse | `Reponse` | Inventaire complet du client |
| Battement | `Battement` | Heartbeat périodique (FPS, mémoire) |
| Image | `ImageCapture` | Chunk JPEG d'une capture |
| Fin capture | `FinCapture` | Signal de fin de capture |
| Fragment | `Fragment` | Fragment d'un message trop gros |

### Constantes du protocole (`Protocole.java`)

```
Seuil de fragmentation :  30 000 octets
Taille fragment :         30 000 octets
Capture FPS :             1 – 15
Capture résolution :      160×160 – 1280×720
Capture qualité JPEG :    30 – 95
Heartbeat :               10 – 120 secondes
Max mods reportés :       1 024
Max fichiers :            1 024
Max modules :             1 024
Taille HWID :             32 octets
Taille nonce :            32 octets
```

---

## Système challenge-response

### Flux

```
Serveur                          Client
   │                                │
   │──── ReglagesClient ──────────→│  Config initiale
   │                                │  (active capture, heartbeat, etc.)
   │                                │
   │──── Defi ────────────────────→│  Challenge avec nonce
   │                                │  + plages de fichiers à hasher
   │                                │  + sondes de classes
   │                                │  + ressources à vérifier
   │                                │
   │←─── Reponse ─────────────────│  Inventaire complet
   │                                │
   │──── DemandeCapture ──────────→│  Demande screenshot
   │                                │
   │←─── ImageCapture (×N) ───────│  Chunks JPEG
   │←─── FinCapture ──────────────│  Fin
   │                                │
   │←─── Battement (périodique) ──│  Heartbeat
```

### Défi (`Defi.java`)

```java
public record Defi(
    String session,              // ID de session
    byte[] nonce,                // 32 octets, challenge crypto
    long heureServeur,           // Timestamp serveur
    List<Plage> plages,          // Plages de fichiers à hasher
    List<String> sondes,         // Classes à détecter
    List<String> ressources,     // Ressources à vérifier
    boolean complet,             // Scan complet ou partiel
    List<String> classes         // Classes spécifiques à inspecter
) implements MessageS2C {}

public record Plage(
    String fichier,              // Chemin du fichier
    long debut,                  // Offset de début
    long longueur                // Nombre d'octets à hasher
) {}
```

Le serveur peut :
- Demander le hash de n'importe quelle plage d'octets de n'importe quel fichier
- Spécifier des noms de classes à chercher dans la JVM ("sondes")
- Demander la vérification de ressources spécifiques
- Demander un scan "complet" vs partiel
- Cibler des classes spécifiques pour inspection détaillée

### Réponse (`Reponse.java`)

```java
public record Reponse(
    String session,
    byte[] nonce,
    // Intégrité fichiers
    List<byte[]> empreintes,         // Hash des plages demandées
    List<String> chemins,            // Chemins des fichiers
    List<Fichier> fichiers,          // Fichiers avec SHA256
    // Mods
    List<Mod> mods,                  // id, version, fichier, taille, sha256
    List<String> configsMixin,       // Configs Mixin chargées
    // Détection de cheats
    List<Boolean> sondesTrouvees,    // Résultat des sondes
    List<Boolean> ressourcesTrouvees,// Résultat des ressources
    // JVM
    Jvm jvm,                         // version, vendor, args suspects
    List<Module> modules,            // Modules Java chargés
    // Rendu
    List<Pack> packs,                // Resource packs
    String shader,                   // Shader actif
    String shaderSha256,             // Hash du shader
    double gamma,                    // Valeur gamma (fullbright)
    List<String> transparences,      // Blocs transparents (x-ray)
    List<String> modelesVides,       // Modèles vides (x-ray)
    // Identification
    byte[] hwid,                     // 32 octets
    byte[] jeton,                    // 16 octets
    String os,                       // Système d'exploitation
    int[] ecran,                     // Résolution écran
    // Réseau
    List<byte[]> paquets,            // Fingerprints packets
    // Indices
    List<String> indices             // Hints supplémentaires
) implements MessageC2S {}
```

---

## Capture d'écran

### Mécanisme (`wp.java`)

La capture utilise **OpenGL PBO (Pixel Buffer Object)** avec triple buffering pour capturer le framebuffer GPU de manière asynchrone.

#### Pipeline

```
Frame rendue
    ↓
glBlitFramebuffer (downscale vers FBO temporaire)
    ↓
glReadPixels → PBO (transfert asynchrone GPU→CPU)
    ↓
glFenceSync (attente non-bloquante)
    ↓
glMapBufferRange (lecture CPU quand prêt)
    ↓
Flip vertical (memCopy ligne par ligne)
    ↓
Encodage JPEG (sq.java)
    ↓
Envoi fragmenté au serveur (bz.java)
```

#### Caractéristiques

- **3 PBOs** en rotation pour ne jamais bloquer le rendu
- **Downscale hardware** via `glBlitFramebuffer` avec `GL_LINEAR`
- **Fence sync** : attend max 2 secondes, puis timeout
- **Flip vertical** : OpenGL a l'origine en bas-gauche, corrigé ligne par ligne via `MemoryUtil.memCopy`
- Vérifie que la fenêtre n'est pas iconifiée (`GLFW.glfwGetWindowAttrib(GLFW_ICONIFIED)`)
- Peut capturer depuis le **default framebuffer** (FBO 0) quand `glBlitFramebuffer` n'est pas utilisable
- Détecte la présence de multisampling (`GL_SAMPLES`)

#### Modes de capture

**Capture continue** (buffer circulaire) :
- Activée par `ReglagesClient.capture().active()`
- FPS contrôlé par le serveur (1-15)
- Résolution contrôlée (jusqu'à 1280×720)
- Qualité JPEG contrôlée (30-95)
- Skip si FPS du jeu < 15 (ou < 30 → cap à 3 fps)
- Buffer circulaire de 12 Mo max (`mi.java`)
- Conserve les frames pour les demandes rétroactives

**Screenshot unique** (`DemandeCapture.ecranUnique()`) :
- Résolution fixe 1280×720, qualité 85
- Réponse immédiate
- Un seul en cours à la fois

**Capture rétroactive** (`DemandeCapture` non-unique) :
- Le serveur demande des images `avantMs` millisecondes dans le passé
- Puise dans le buffer circulaire
- Peut demander jusqu'à 30s dans le passé, 15s dans le futur
- Max 3 demandes simultanées
- Timeout après 1.5s sans nouvelles frames

### Gestionnaire de captures (`mi.java`)

```
Buffer circulaire (ArrayDeque<wp>)
    - Max 12 Mo (0xC00000)
    - Conserve les frames pendant tamponS secondes
    
Captures actives (List<ll>)
    - Max 3 simultanées
    - Chaque capture a un ID, deadline, compteur d'images
    - Timeout à 1500ms après la deadline
    - Les nouvelles frames du buffer sont matchées aux captures actives
```

---

## Collecte de données client

### Mods (`Reponse.mods`)

Pour chaque mod Forge chargé :
- `id` : identifiant du mod
- `version` : version du mod
- `file` : nom du fichier JAR
- `size` : taille en octets
- `sha256` : hash SHA-256 du JAR

### Configurations Mixin (`Reponse.configsMixin`)

Liste de toutes les configurations Mixin enregistrées. Permet de détecter des mixins non autorisés.

### Modules JVM (`Reponse.modules`)

Pour chaque module chargé dans la JVM :
- `layer` : couche du module (boot, app, etc.)
- `name` : nom du module
- `file` : fichier source du module

Ceci détecte les **Java agents** injectés via JVMTI ou `-javaagent`.

### Arguments JVM (`Reponse.jvm`)

- Version JVM
- Vendor JVM
- Arguments "suspects" (filtrage des args considérés comme dangereux)

### Sondes de classes (`Defi.sondes` → `Reponse.sondesTrouvees`)

Le serveur envoie une liste de noms de classes à chercher. Le client rapporte `true`/`false` pour chaque. Utilisé pour détecter des classes de cheats connus.

### Empreintes de fichiers (`Defi.plages` → `Reponse.empreintes`)

Le serveur spécifie des plages d'octets dans des fichiers. Le client calcule un hash de chaque plage et le renvoie. Permet de détecter des fichiers modifiés ou des fichiers suspects.

### Rendu

| Champ | Détection |
|-------|-----------|
| `gamma` | Fullbright (gamma > seuil normal) |
| `shader` + `shaderSha256` | Shaders modifiés / ESP shaders |
| `transparences` | X-ray (blocs rendus transparents) |
| `modelesVides` | X-ray (modèles de blocs supprimés) |
| `packs` | Resource packs suspects |

### HWID

Empreinte matérielle de 32 octets. Calculée côté client (algorithme dans les classes obfusquées).

---

## Obfuscation des strings

### Algorithme (`ts.java`)

Toutes les strings sensibles sont chiffrées en arrays de caractères Unicode et déchiffrées à l'exécution.

```java
public static String eO(String string, int n, int n2) {
    // string = données chiffrées, n = index, n2 = clé
    String[] cache = eO.get(string);       // Cache thread-safe
    if (cache == null) { ... }             // Init si absent
    if (cache[n] == null) {
        cache[n] = wU(string, n, n2);      // Déchiffre
    }
    return cache[n];
}
```

#### Déchiffrement

1. Le premier caractère de `string` = nombre total de strings encodées
2. À partir de l'index 2, chaque string est précédée de sa longueur (1 char)
3. Navigation jusqu'à l'index `n` demandé
4. **Seed** : `clé XOR (index × -1640531527) XOR 0x7F4A7C15`
5. **PRNG Xorshift** pour chaque caractère :
   ```
   seed ^= seed << 13
   seed ^= seed >>> 17
   seed ^= seed << 5
   ```
6. Chaque caractère = `charAt(pos) XOR seed`

```java
static int eO(int n, int n2) {
    int n3 = n ^ n2 * -1640531527 ^ 0x7F4A7C15;
    return n3 == 0 ? 625341585 : n3;
}
```

Le `-1640531527` est `0x9E3779B9` (inverse), la constante phi de Knuth (hash mixing).

---

## Mixin hooks

### `FenetreMixin.java`

```java
@Mixin(value = {Window.class})
public abstract class FenetreMixin {
    @Unique
    private boolean undeadzgarde$coupe;    // Circuit breaker

    @Inject(method = {"updateDisplay"}, at = @At("HEAD"))
    private void undeadzgarde$updateDisplay(CallbackInfo ci) {
        if (!this.undeadzgarde$coupe) {
            try {
                qg.wU();    // Timestamp + capture frame
            } catch (Throwable t) {
                this.undeadzgarde$coupe = true;    // Arrêt définitif
            }
        }
    }
}
```

- Hook sur `Window.updateDisplay()` (appelé à chaque frame)
- `qg.wU()` enregistre le timestamp et déclenche la capture PBO
- **Circuit breaker** : une seule exception suffit à désactiver le hook définitivement
- Méthode alternative : `m_85435_` (nom SRG/MCP)

---

## Classes obfusquées — cartographie

| Classe | Rôle identifié | Indices |
|--------|---------------|---------|
| `qg` | **Contrôleur client** | Implémente `RecepteurClient`, gère les events Forge (tick, render, logout), dispatche défis et captures |
| `ts` | **Déchiffrement strings** | XOR cipher + cache ConcurrentHashMap |
| `ll` | **Constructeur de réponse** | 280 KB — collecte mods, modules, fichiers, JVM, rendu, etc. |
| `wp` | **Capture GPU** | OpenGL PBO triple buffer, glBlitFramebuffer, glFenceSync |
| `mi` | **Gestionnaire captures** | Buffer circulaire, demandes actives, matching frames/captures |
| `bz` | **File d'envoi réseau** | Envoi des réponses, images, heartbeats au serveur |
| `sq` | **Encodeur JPEG** | Encode les pixels RGBA en JPEG, pool de ByteBuffers natifs |
| `ca` | **Heartbeat** | Envoie FPS et mémoire au serveur périodiquement |
| `nn` | **Scanner classes/modules** | Enumère les modules JVM, vérifie les sondes |
| `fk` | **Scanner fichiers** | Hash des plages de fichiers demandées par le serveur |
| `md` | **Détection environnement** | Infos OS, écran, etc. |
| `ar` | **Logger/état global** | Stocke ReglagesClient, log les événements avec timing |
| `ni` | **Logger nommé** | Génère des noms de threads, log formaté |
| `aa` | **Utilitaires** | Fonctions helper diverses |

---

## Synthèse des détections

### Tableau récapitulatif

| # | Détection | Méthode | Données collectées |
|---|-----------|---------|-------------------|
| 1 | **Mods non autorisés** | Inventaire complet | id, version, fichier, taille, SHA256 |
| 2 | **Mixins suspects** | Liste des configs | Noms de toutes les configs Mixin |
| 3 | **Java agents / JVMTI** | Scan modules JVM | layer, nom, fichier de chaque module |
| 4 | **Arguments JVM suspects** | Inspection JVM | `-javaagent`, `-XX:`, etc. |
| 5 | **Classes de cheats** | Sondes dynamiques | Le serveur choisit les classes à chercher |
| 6 | **Fichiers modifiés** | Hash de plages | Le serveur choisit fichier + offset + longueur |
| 7 | **Fullbright** | Valeur gamma | `double gamma` |
| 8 | **X-ray** | Blocs/modèles | Blocs transparents + modèles vides |
| 9 | **Shader cheats** | Shader actif | Nom + SHA256 du shader |
| 10 | **Resource packs** | Inventaire packs | id, titre, source |
| 11 | **Screen capture** | GPU PBO capture | JPEG du framebuffer, jusqu'à 15 fps |
| 12 | **HWID** | Empreinte matérielle | 32 octets |
| 13 | **Anomalies réseau** | Rate limit + fragments | Flood, fragments invalides |
| 14 | **Comportement** | Heartbeat | FPS, mémoire, timing |

### Sophistication par rapport aux anticheats classiques

| Feature | Classique (EAC/BE) | UndeadZ Garde |
|---------|-------------------|---------------|
| Kernel driver | ✅ | ❌ |
| Ring-0 hooks | ✅ | ❌ |
| Memory scanning | ✅ | ❌ |
| Screen capture | Via hook Windows | Via OpenGL PBO |
| File integrity | Hash complet | Hash de plages dynamiques |
| Module detection | Via PEB walking | Via Java module system |
| String obfuscation | Rarement | ✅ XOR stream cipher |
| Challenge-response | Rarement | ✅ Nonce + timing |
| Rétroactive capture | ❌ | ✅ Buffer 30s |

---

## Notes techniques

### Mode banc (test)

Activable via system property :
```java
Protocole.banc() // vérifie la system property
```

En mode banc :
- Le client accepte les packets même en mode singleplayer
- Certaines vérifications FPS sont bypassées
- Utile pour le debug côté développeurs

### Points d'entrée

```java
// UndeadZGarde.java (classe principale)
@Mod("undeadzgarde")
public class UndeadZGarde {
    // Côté client : qg.eO() initialise tout
    // Côté serveur : Reseau.initialiser() + ServeurGarde
}

// qg.eO() enregistre les listeners Forge :
// - ClientTickEvent → vérifications périodiques
// - RenderTickEvent → capture d'écran
// - LoggingOut → cleanup
```

### Résilience

Chaque composant a un **circuit breaker** :
- `qg.eO` (flag volatile) : désactive le tick handler
- `qg.wU` (flag volatile) : désactive le render handler
- `qg.SF` (flag volatile) : désactive la capture
- `FenetreMixin.undeadzgarde$coupe` : désactive le mixin hook

Une exception non gérée désactive le composant concerné **définitivement** (jusqu'au redémarrage).

### Thread pool

```java
// qg.eO() - thread pool pour les tâches lourdes
new ThreadPoolExecutor(
    1, 1,                           // 1 thread
    60L, TimeUnit.SECONDS,          // timeout 60s
    new ArrayBlockingQueue<>(2),    // queue de 2
    thread -> {
        thread.setDaemon(true);
        thread.setPriority(3);      // priorité basse
    },
    new DiscardOldestPolicy()       // jette la plus vieille tâche
);
```

---

*Document généré par analyse statique. Aucune exécution du code anticheat n'a été effectuée.*
