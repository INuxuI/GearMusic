# GearMusic — port Tauri (Windows)

Port de l'application Electron GearMusic vers Rust + Tauri, en gardant l'interface,
les fonctions, les réglages et les données existantes. Le projet Electron d'origine
est conservé séparément et n'est pas modifié.

## Lancer l'application

Prérequis : Node.js, pnpm, Rust (toolchain MSVC), WebView2.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd tauri dev
```

Build de production et installateur NSIS :

```powershell
pnpm.cmd tauri build
```

Sortie :

- binaire portable : `src-tauri\target\release\GearMusic.exe`
- installateur : `src-tauri\target\release\bundle\nsis\GearMusic_0.1.5_x64-setup.exe`

L'installateur est en mode « utilisateur courant » et enregistre le protocole
`gearmusic://`. Il s'installe par défaut dans `%LOCALAPPDATA%\GearMusic` (la
version Electron est dans `%LOCALAPPDATA%\Programs\GearMusic`), crée le raccourci
du menu Démarrer et n'écrase pas les fichiers de l'application Electron.

## Architecture

- Le renderer React existant est réutilisé tel quel.
- `src/desktop/tauriBridge.ts` expose `window.gearmusicElectron`, la même surface que
  le preload Electron (118 propriétés, aucune manquante).
- `src/desktop/tauriIpc.ts` parle au backend. Le webview tourne avec
  `--disable-web-security` (nécessaire pour les mêmes accès réseau que Electron) ;
  Chromium n'envoie alors plus l'en-tête `Origin` exigé par l'IPC Tauri. Le bridge
  récupère donc la clé d'invocation au démarrage et utilise `window.ipc.postMessage`.
- Backend Rust (`src-tauri/src/`) :
  - `lib.rs` : bootstrap, commandes, fenêtre principale ;
  - `auth_session.rs` / `youtube.rs` : sessions GearMusic et YouTube, refresh, signature ;
  - `apple_music.rs` : fenêtre Apple Music et cookie `media-user-token` ;
  - `overlay.rs` : fenêtre overlay dédiée (`overlay.html`), raccourcis globaux, taille/position/thème, lock clic-traversant ;
  - `tray.rs` : icône de notification, fermeture vers la zone de notification, menu natif, réglage `closeToTray` ;
  - `saved_tracks.rs` / `local_tracks.rs` : bibliothèques persistées ;
  - `migration.rs` : import du dump IndexedDB Electron ;
  - `safe_storage.rs` : compatibilité `safeStorage` Electron (`v10`, DPAPI, AES-GCM) ;
  - `netdiag.rs` : DNS/TCP/TLS/traceroute natifs ;
  - `deeplink.rs` : liens `gearmusic://` ;
  - `discord.rs`, `spotify.rs`, `updater.rs`, `storage.rs`, `protocol.rs`.

## Zone de notification (system tray)

L'application crée toujours l'icône `gearmusic-tray`. Le réglage « Fermer vers la
zone de notification » (onglet Apparence) est actif par défaut ; il est persisté
dans `%APPDATA%\GearMusic\tray-settings.json`.

- Fermer la fenêtre (bouton, `Alt+F4`) la masque : le processus, la lecture audio,
  l'overlay et les raccourcis globaux continuent de fonctionner.
- Clic gauche sur l'icône : réaffiche et focalise la fenêtre.
- Clic droit : menu natif réduit à « Ouvrir GearMusic » et « Quitter GearMusic ».
  Les libellés suivent la langue de l'interface dans les 11 locales.
- Relancer l'exécutable pendant que la fenêtre est cachée la restaure (instance
  unique).
- Désactiver le réglage fait qu'une fermeture quitte réellement l'application.
- Sous Windows 11, une nouvelle icône apparaît d'abord dans le tiroir « icônes
  masquées » ; elle peut être épinglée dans la zone de notification comme
  n'importe quelle autre icône.

Le masquage et la restauration passent par le HWND racine (`ShowWindow`) et non
par `Window::hide()/show()` : Tao réécrit les styles de la fenêtre, ce qui coupe
le canal IPC de WebView2 (la fenêtre redevient visible mais toutes les commandes
restent bloquées). La fermeture demandée depuis l'interface est en plus différée
de 120 ms hors du handler IPC : masquer la fenêtre pendant qu'un message
WebView2 est en cours de traitement coupe aussi ce canal. À la restauration,
`SetForegroundWindow` est forcé via `AttachThreadInput` et `SW_SHOW` (ou
`SW_RESTORE` si la fenêtre est minimisée) conserve l'état maximisé.

## Renommage de la marque

Toutes les références visibles et les identifiants applicatifs ont été renommés
en GearMusic : `window.gearmusicElectron`, base IndexedDB `gearmusic_db_v1`,
clés `localStorage` `gearmusic_*`, événements `gearmusic://*`, protocole média
`gearmusic-local`, crate `gearmusic`, identifiant Tauri
`com.hkamori.gearmusic`, exécutable `GearMusic.exe` et protocole `gearmusic://`.

Les données existantes sont reprises : les anciennes clés `localStorage` sont
remappées à l'import et le dump IndexedDB est réimporté dans la nouvelle base.
Seuls restent inchangés les contrats techniques invisibles avec le service
(domaines, en-têtes de signature, user-agent, symboles WASM) et les noms
historiques de dossiers ou de clés lus uniquement par le code de migration.

## Données reprises

Le dossier de données est `%APPDATA%\GearMusic`, le même que celui d'Electron :
`library.json` (morceaux aimés), `overlay-settings.json`, `auth/`, `local-tracks/`.

- **localStorage** : exporté depuis Electron vers
  `%APPDATA%\GearMusic\migration\localstorage.json`, importé au premier démarrage
  (195 clés : profil « Koni », token Supabase, playlists, file d'attente,
  réglages). Marqueur : `gearmusic_tauri_migrated_v1`.
- **IndexedDB** (`gearmusic_db_v1` v4) : exporté vers `migration/idb` puis importé par
  le renderer via le protocole `gm-migration` (179 métadonnées, 137 paroles,
  168 blobs audio, ~490 Mo). Marqueurs : `gearmusic_tauri_idb_meta_v1`,
  `gearmusic_tauri_idb_audio_v1`, reprise via `gearmusic_tauri_idb_audio_index_v1`. Le
  dump est supprimé après import. Au démarrage suivant, les 5 entrées audio
  incomplètes du dump sont retirées, comme côté Electron : la base garde 163
  blobs et la page « Cached songs » affiche 163 morceaux, soit 455,7 Mo.
- **Sessions** : `auth/session.json` et `auth/youtube-session.json` sont lus et
  écrits au même format qu'Electron. Le token Apple Music est conservé dans son
  profil WebView2 dédié (`apple-music-profile`).
- **Ouverture au démarrage** : l'entrée de registre Electron
  (`electron.app.GearMusic`) est réutilisée. Au premier lancement de
  l'application **installée**, elle est pointée vers le nouvel exécutable
  `GearMusic.exe` ; un binaire de test lancé depuis `target\` ne modifie jamais
  cette entrée.
- **Cache d'écran** `gearmusic_screen_cache_v1` : volontairement non migré (cache
  transitoire recalculé au démarrage).

## Optimisations

- Migration court-circuitée dès que les marqueurs sont posés, dumps supprimés
  après import.
- Profil release Rust optimisé ; pages secondaires, modale de réglages et lecteur
  plein écran chargés à la demande.
- Locales non anglaises, worker YouTube et grosses dépendances (`mqtt`,
  `youtubei.js`) dans des chunks séparés ou importés dynamiquement.
- Icônes limitées aux drapeaux réellement utilisés, imports ciblés et barrels
  nettoyés.
- Flags de background throttling retirés : WebView2 continue l'audio et l'overlay
  quand la fenêtre est cachée.

## Différences avec la version Electron

1. **Bundle OTA** : le système de mise à jour du renderer sans réinstallation
   n'est pas porté. Une mise à jour Tauri remplace l'application complète. L'écran
   « À propos » affiche donc `Client 0.1.5 (native)` au lieu d'un bundle OTA.
2. **Touch Bar** : fonction macOS uniquement ; les méthodes du bridge existent
   mais ne font rien sur Windows.
3. **Événements `onWindowRestored`, `onWindowMinimized`,
   `onOverlaySettingsChanged`** : non émis. Aucun composant de l'interface ne les
   utilise ; l'état de fenêtre passe par `gearmusic://window-state`.
4. **Caches HTTP et couvertures** : le cache WebView2 n'est pas importé depuis
   Electron ; les images sont retéléchargées à la demande.
5. **Mises à jour** : le vérificateur Rust interroge les releases GitHub
   `INuxuI/GearMusic` mais n'accepte que les installateurs Tauri
   (`*_x64-setup.exe`). Les releases sont publiées par le workflow
   `.github/workflows/release.yml` sur un tag `v*` (voir `docs/RELEASING.md`).
6. **Sécurité réseau** : `--disable-web-security` est conservé pour reproduire le
   comportement CORS d'Electron. L'IPC utilise `postMessage` avec la clé
   d'invocation Runtime au lieu du protocole custom (qui exige `Origin`).
7. **Durée des WebM locaux** : `lofty` ne lit pas toujours les propriétés du
   segment ; un petit parseur EBML lit `TimecodeScale`/`Duration`, pour la même
   durée que `music-metadata` côté Electron.
8. **Apple Music** : le flux de connexion (fenêtre dédiée, user-agent Safari,
   cookie) est implémenté mais n'a pas pu être validé avec un vrai compte / 2FA.
9. **Liens profonds** : seul `gearmusic://` est enregistré. L'ancien schéma
   historique n'est plus accepté ; les liens de partage qui pointent encore vers
   lui ne peuvent plus ouvrir l'application.
10. **Nom du binaire** : Tauri produit `GearMusic.exe`, comme Electron.
11. **Installation côte à côte** : l'installateur Tauri utilise
    `%LOCALAPPDATA%\GearMusic`, alors qu'Electron reste dans
    `%LOCALAPPDATA%\Programs\GearMusic`. Les deux installations peuvent
    coexister, mais les raccourcis et les protocoles pointent vers la dernière
    installation effectuée.
12. **Position/taille de fenêtre** : elle est persistée par
    `tauri-plugin-window-state` (format Tauri), et non en relisant le fichier
    `window-state.json` d'Electron. La géométrie exacte n'a pas été comparée
    avec Electron.
13. **Données partagées** : les deux versions utilisent le même dossier
    `%APPDATA%\GearMusic`. Il faut fermer l'une avant de lancer l'autre pour
    éviter deux writers sur les mêmes fichiers.
14. **Boutons Discord RPC** : « GearMusic on GitHub » et « Download GearMusic »
    pointent vers `github.com/INuxuI/GearMusic` au lieu des anciennes pages
    `link.tryliner.fun` / `tryliner.fun`, qui renvoyaient vers l'ancien site.

## Fond transparent de l'overlay

Le fond blanc intermittent venait de la surface du contrôleur WebView2, qui
revient à son blanc opaque par défaut après certaines recompositions. Ni `html`,
ni `body`, ni `#root`, ni la fenêtre hôte n'étaient en cause : la page restait
transparente et le blanc n'apparaissait que dans le gutter transparent de 4 px
autour de la carte (racine `p-1`).

Deux mécanismes sont combinés :

1. `Webview::set_background_color(alpha 0)` sur la webview seule, sans repeindre
   le softbuffer de la fenêtre hôte.
2. Un « nudge » natif : deux `SetWindowPos` consécutifs (largeur +1 px puis
   retour immédiat à la largeur d'origine, sans sleep). WebView2 traite alors
   deux vrais redimensionnements (219 puis 218), re-composite le canal alpha et
   supprime la frame blanche résiduelle. Le changement n'est visible qu'une
   frame et la taille sauvegardée n'est pas modifiée. Les événements
   `Resized`/`Moved` déclenchés par le nudge sont ignorés pendant 750 ms
   (`nudge_guard_active`), pour ne pas persister la largeur temporaire. La
   taille transitoire exacte (`+1 px`) reste ignorée pendant 5 s
   (`transient_width`/`transient_height`), car WebView2 peut émettre son
   `WM_SIZE` après la fenêtre de 750 ms.

Le reset est appliqué :

- à l'affichage : reset + nudge alors que la fenêtre est encore cachée, puis
  seconde passe reset + nudge à 250 ms ;
- au redimensionnement et au déplacement natifs : reset immédiat puis au plus
  toutes les 150 ms pendant le drag, et reset + nudge final après le dernier
  événement ;
- à la fin du chargement de la page (`PageLoadEvent::Finished`) ;
- au changement de thème ou de facteur d'échelle ;
- au verrouillage et au déverrouillage : reset immédiat, puis reset + nudge
  différé de 150 ms si l'overlay est visible.

Le nudge ne doit pas être exécuté dans le même message que le changement de
style `WS_EX_LAYERED` : un nudge immédiat après le passage en layered laissait
un gutter **noir** jusqu'au redimensionnement suivant. La passe est donc
planifiée après la transition (`schedule_overlay_recomposite(window, 150)`).

Si l'appel de fond échoue, une seule nouvelle tentative est faite après 250 ms.

Preuves : le fond a été forcé en blanc via l'API WebView2 (hook de diagnostic
temporaire) pour reproduire exactement le défaut, puis remis en transparent.
La transparence a été vérifiée après hide/show (à 120 ms et 1 s), resize
279×56, 520×220 et 360×360, resize depuis un état blanc forcé en 360×360 vers
279×56, rechargement de la page, et verrouillage/déverrouillage. Le hook de
diagnostic a été retiré du build de production.

Validation sur le binaire 0.1.4 installé (aucun hook de diagnostic) :
captures réelles de l'overlay en 279×56, 520×220 et 360×360 avec
`border-white=0` sur toute la bordure (2 616, 5 856 et 5 696 pixels contrôlés),
coins arrondis laissant voir le bureau ; hide/show contrôlé à 120 ms et 1 s ;
resize 520×220 puis 279×56 depuis l'état verrouillé, et retour 360×360 après
déverrouillage, toujours sans pixel blanc ; `Alt+O` réel (keybd_event) ouvre et
ferme l'overlay deux fois, `Alt+K` réel verrouille puis déverrouille
(`getOverlayLocked` = true/false) ; après un cycle tray complet, la position
`top-center` reste à `780,20` en 360×360.

Le nudge a ensuite été mesuré : une sonde CDP confirme deux resize WebView2
(largeurs `[219, 218]`) pour un nudge, et un test Win32 pur montre qu'ajouter ou
retirer `WS_EX_LAYERED` avec `SWP_FRAMECHANGED` ne déplace pas la fenêtre. Sur
le binaire installé, la réduction ouvre l'overlay en `851,20` (218×56) avec
`border-white=0` sur 2 128 pixels ; `Alt+O` et `Alt+K` restent à
`border-white=0`. Avec le nudge immédiat, le déverrouillage laissait un gutter
noir (`0,0,0`) qu'un nudge manuel 500 ms plus tard corrigeait ; un nudge rapide
à 120 ms restaurait la transparence. D'où le nudge différé de 150 ms retenu
dans le build final.

`WS_EX_NOREDIRECTIONBITMAP` n'est pas actif dans ce build. Le builder Tauri
expose bien `.no_redirection_bitmap(true)`, mais `tauri-runtime-wry` 2.12.5
réécrit ensuite la valeur avec `WindowConfig::no_redirection_bitmap`, qui vaut
`false` pour une fenêtre créée à l'exécution : l'exstyle observé reste
`0x8000198`, sans `0x200000`. L'appel a donc été retiré du code pour ne pas
laisser croire à une protection inexistante ; le reset + nudge reste le
correctif actif. Le jour où Tauri laissera passer le flag, il pourra être
réactivé.

Validation finale du build 0.1.4 installé (aucun hook de diagnostic) :

- Comparaison « avec / sans » fenêtre sur la même zone : les 2 656 pixels du
  gutter sont **identiques au pixel près** à ce qui est derrière l'overlay
  (`gutter-diff-count=0`, `max-delta=0`) ; la transparence est donc réelle, pas
  un aplat blanc.
- Fond vert lime contrôlé placé sous l'overlay : `gutter=2656 white=0
  green=2656` après élévation en topmost, déplacement natif de 30 px, retour,
  verrouillage/déverrouillage `Alt+K`, fermeture/réouverture `Alt+O`, et aux
  délais 60/210/510/1 110 ms. Aucun pixel blanc ni noir.
- Premier affichage après démarrage à froid : app relancée, formulaire vert
  déjà topmost, réduction de la fenêtre principale ; l'overlay apparaît en
  `818,20` (284×56) avec `gutter=2656 white=0 green=2656` dès la première
  capture et à 100/300/700/1 500 ms.
- La largeur reste `284,0` et la position `top-center` après tous ces cycles ;
  le `+1 px` du nudge n'est jamais persisté.

Le « blanc » encore visible dans certaines captures correspondait au fond
d'écran (clair à cet endroit) vu à travers le gutter de 4 px, pas à une surface
WebView2 opaque : la comparaison avec / sans fenêtre le prouvait. Ce liseré
restait néanmoins visible sur tout fond clair. La marge `p-1` a donc été
supprimée : la carte remplit désormais toute la fenêtre, et `frameW`/`frameH`
utilisent la taille du viewport sans retrait de 8 px. Le fond n'est plus visible
qu'à l'extérieur de la fenêtre et dans les découpes des quatre coins arrondis.

Vérifications après suppression du gutter :

- fond blanc : le premier pixel de la carte est à `x=0` (bord
  `rgb(198,159,149)`), le bord droit à `rgb(202,161,152)` et le bord haut à
  `rgb(182,126,113)` ; les ~206 pixels blancs comptés sont les découpes des
  quatre coins, pas un liseré autour de la carte ;
- fond noir, overlay 210×56 : première apparition à 15 ms, 155 frames capturées,
  `whiteFrames=0`, `maxRingWhite=0` ;
- redimensionnement toujours fonctionnel après le changement : 279×56 → 357×94,
  taille persistée dans les réglages ;
- les 474 pixels blancs de `overlay-live.png` étaient le bouton lecture central,
  pas le pourtour de la carte.

## Redimensionnement depuis le coin visible

Le bord natif de redimensionnement de `tauri-runtime-wry` ne couvre que
`SM_CXFRAME`/`SM_CYFRAME` = 4 px. Le coin arrondi visible (rayon 12 px en mode
barre) commence à environ 7,5 px du bord de la fenêtre : le saisir tombait donc
dans la zone client et déclenchait le déplacement de la fenêtre au lieu du
redimensionnement.

Une poignée invisible de 14×14 px est posée au coin bas-droit de la fenêtre
(`data-overlay-resize-handle="se"`, `cursor: nwse-resize`,
`-webkit-app-region: no-drag`). Elle couvre le coin arrondi à toutes les
tailles : le point diagonal du rayon reste toujours dans les 14 px, que la
carte soit en barre (rayon 12) ou étendue (rayon 14–20). Elle appelle
`overlay_start_resize`, qui lance la boucle native
`ResizeDirection::SouthEast`. Elle est transparente, ne recouvre aucun contrôle
(à 56 px de haut, le bouton suivant s'arrête à `y=41` et la poignée commence à
`y=42`) et ne change ni le rendu ni la transparence.

Validation : test Vitest `starts a native resize from the visible bottom-right
corner` (4/4 sur `OverlayPlayer.test.tsx`), puis test manuel sur le binaire
0.1.4 installé en saisissant le coin visible à quelques pixels du bord. Le
redimensionnement démarre bien depuis le coin, la largeur est persistée dans
`overlay-settings.json` (largeurs observées pendant les essais : 259 → 315 →
200, sans `+1 px`), et l'utilisateur a confirmé que le comportement est correct.
Le build 0.1.4 du 05/12 00:56 contient le correctif.

## Vérifications effectuées

- Démarrage, profil « Koni », playlists, historique, file d'attente.
- Lecture audio, barre de lecture, fond flouté, métadonnées.
- Page « Cached songs » : 163 morceaux, 455,7 Mo, pochettes.
- « Liked Songs » : 4 morceaux migrés et lisibles.
- Overlay : fenêtre dédiée (`overlay.html`), ouverture/fermeture par bouton et
  `Alt+O`, thème, titre/artiste. Le raccourci global ne construit plus la WebView
  sur le thread de la boucle d'événements (source du gel) : `toggleOverlay` est
  délégué au runtime async, comme la commande IPC. La fenêtre est créée sans
  décoration et le plugin `window-state` n'applique plus d'état initial à
  l'overlay, ce qui évite une barre de titre périmée. Tao laisse néanmoins
  `WS_CAPTION` dans le style de base : les boutons système sont retirés
  explicitement après création (`WS_CAPTION`, `WS_SYSMENU`, minimise/maximise),
  `WS_THICKFRAME` restant pour le redimensionnement natif. La carte se recompose
  selon la taille : barre compacte (320×56), carte large avec pochette à gauche
  (520×220) ou carte verticale centrée (360×360), avec pochette adaptative
  (24–300 px), ligne de progression fine, redimensionnement par les bords
  natifs de la fenêtre et poignée invisible au coin bas-droit pour saisir le
  coin arrondi visible. Le masquage passe par le HWND
  top-level Win32 : après `showInactive`, le `hide()` Tauri seul pouvait laisser la
  fenêtre visible. `WS_EX_NOACTIVATE` est permanent : cliquer l'overlay ne le
  passe plus au premier plan. Le lock ajoute `WS_EX_LAYERED | WS_EX_TRANSPARENT`
  avec alpha 255 sur le HWND racine (sans alpha explicite, la fenêtre devenait
  invisible) ; les styles sont réappliqués après restauration de la fenêtre
  principale. Clic traversant, déverrouillage/relock et lecture depuis l'overlay
  vérifiés. L'ombre externe de la carte a été retirée : elle était rognée par la
  fenêtre transparente et dessinait un rectangle gris autour de l'overlay.
- Barre des tâches : en plus de `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`, l'onglet
  de l'overlay est supprimé de la liste du shell (`ITaskbarList::DeleteTab`).
  Vérifié au survol réel de l'icône : l'aperçu ne montre plus qu'une seule
  vignette « GearMusic » (fenêtre principale), même avec l'overlay ouvert et
  visible ; la vignette « GearMusic Overlay » a disparu. Un clic réel sur play
  dans l'overlay laisse Brave au premier plan (`GetForegroundWindow` inchangé)
  et la lecture bascule bien. Le glisser et le redimensionnement natif par les
  bords fonctionnent toujours avec `WS_EX_NOACTIVATE` permanent.
- Barre compacte : la largeur 320×56 est restaurée par défaut ; le calcul de la
  zone des contrôles réserve maintenant les deux espacements (pochette→texte et
  texte→contrôles). À 255×56, le bouton suivant reste entièrement dans la carte,
  et le texte garde une largeur minimale lisible. La carte du thème glass est
  assombrie (`brightness(0.9)` + base sombre) et le titre reçoit une ombre
  portée : le texte blanc reste lisible sur un fond clair.
- Raccourci et cadre de l'overlay sur le binaire 0.1.4 installé : `Alt+O` ouvre et
  ferme l'overlay à répétition sans gel (`Responding=True`, CDP disponible),
  fenêtre `caption=False` sans boutons système, aucun grip diagonal, et
  `WM_NCHITTEST` renvoie `HTLEFT/HTRIGHT/HTTOP/HTBOTTOM/HTBOTTOMRIGHT`, donc le
  redimensionnement par les bords reste actif ; le coin arrondi visible est
  saisissable via la poignée renderer (test réel 259×56 → 315×56, validé par
  l'utilisateur). `Alt+K` verrouille/déverrouille sans masquer l'overlay, et le
  verrouillage conserve `WS_EX_NOACTIVATE`.
- Arrondis : mini-player principal 26 px, carte de l'overlay 12 px en mode barre
  et 14–20 px en mode étendu, contrôles avec transitions courtes (200 ms).
- Tray : fermeture → fenêtre masquée (`IsWindowVisible=false`) avec processus
  vivant et lecture audio qui continue (+4,01 s sur 4 s) ; restauration par clic
  gauche, par le menu et par relance de l'exécutable ; menu masquer/afficher,
  overlay et quitter ; libellés français après changement de langue ; réglage
  `closeToTray` persisté, et fermeture qui quitte l'application quand il est
  désactivé.
- Cycle tray après correction : fermeture depuis l'interface, IPC testé pendant
  le masquage, restauration par clic tray, `GetForegroundWindow` sur GearMusic,
  puis glisser de la fenêtre, réduire/restaurer et `Alt+F4` → tray. L'IPC répond
  à chaque étape ; l'état maximisé est conservé au retour et l'overlay auto-ouvert
  se referme, tandis qu'un overlay ouvert manuellement reste affiché.
- Overlay lock : l'overlay reste visible après verrouillage, `WindowFromPoint`
  atteint bien la fenêtre située dessous (Discord dans le test), et `Alt+K`
  verrouille/déverrouille sans fermer l'overlay. `Alt+O` ouvre/ferme l'overlay.
- Glisser-déposer natif : entrée, dépôt, import, doublon, lecture locale.
- Sessions : YouTube connecté ; session principale absente côté Electron (normal).
- Migration rejouée depuis l'origine release `http://tauri.localhost` : 179
  métadonnées, 137 paroles, 168 blobs audio importés, puis 5 entrées audio
  incomplètes retirées au redémarrage ; la page « Cached songs » affichait 163
  morceaux et 455,7 Mo ; dumps supprimés automatiquement après import. Le cache
  évolue ensuite normalement avec les morceaux écoutés (201 morceaux, 158 paroles,
  187 blobs après les tests de lecture). Après les tests 0.1.4 : 204 morceaux,
  161 paroles, 189 blobs audio (531,9 Mo) et 223 clés `localStorage`.
- Installateur NSIS : installation silencieuse, raccourci « GearMusic », protocole
  `gearmusic://`, lancement, lien profond à froid et à chaud, puis désinstallation
  propre. Le dossier d'installation final est `%LOCALAPPDATA%\GearMusic`.
- Installateur 0.1.4 : installation silencieuse (`exit=0`), registre
  `DisplayVersion 0.1.4`, binaire installé en 0.1.4 (`getAppVersion`), raccourci
  menu Démarrer et protocole vérifiés. Sur le binaire installé : fermeture →
  fenêtre masquée, processus vivant, IPC toujours réactif et overlay auto-ouvert ;
  restauration par relance de l'exécutable (un seul processus) → fenêtre au
  premier plan et overlay auto fermé. Le cycle `closeToTray=false` → arrêt complet
  et réglage persisté avait été validé sur le build précédent.
- Boutons de fenêtre : réduire, agrandir, restaurer et fermer testés sur le
  binaire installé. L'état est vérifié par `IsIconic`/`IsZoomed` côté Win32 ;
  après restauration, l'IPC du renderer répond toujours.
- Liens `gearmusic://` : test à chaud (navigation de l'instance existante, un seul
  processus) et à froid (démarrage direct sur la playlist partagée).
- Fenêtre worker YouTube : elle était créée visible par WebView2 malgré
  `visible(false)` ; elle est maintenant masquée explicitement. Le mint de
  PoToken fonctionne toujours, sans fenêtre « GearMusic YouTube » à l'écran.
- `tsc --noEmit`, lint et suite Vitest : 167 fichiers, 1041 tests passés,
  1 ignoré.
- `cargo test` : 6 passés, 1 ignoré.
- Tray (validation finale du build 0.1.4 installé) : fermeture de la fenêtre
  principale → `IsWindowVisible=false`, processus unique toujours vivant et
  réactif, overlay toujours affiché (il avait été ouvert pour le test ; il est
  refermé ensuite pour l'état final tray-only) ; la lecture continue en tray
  (`currentTime` 73,1 s → 106,7 s pendant le masquage) ; restauration par
  relance de l'exécutable (un seul processus) → fenêtre principale de nouveau
  visible. Après le cycle, lecture toujours active (blob audio, `paused=false`,
  `readyState=4`).
- État final laissé sur la machine : binaire installé 0.1.4 lancé sans aucun
  argument de diagnostic, processus unique en tray (icône de notification
  visible), fenêtre principale masquée, overlay fermé, et aucun port de
  débogage ouvert (`127.0.0.1:9222` injoignable). Le fichier
  `DevToolsActivePort` laissé par les sessions CDP a été supprimé.
- Build release 0.1.4 du 05/12 00:56 (correctif de resize au coin) :
  `GearMusic.exe` (19 960 320 octets, 19,04 Mio) et installateur
  `GearMusic_0.1.4_x64-setup.exe` (6 954 617 octets, 6,63 Mio), construits avec
  `pnpm.cmd tauri build` ; installation silencieuse par-dessus l'existant
  (`install-exit=0`) et données conservées. Le binaire installé est identique
  au binaire cible à 3 octets près (marqueur de type de bundle NSIS aux offsets
  16 395 280–82), donc bien issu de ce build ; `FileVersion` et
  `ProductVersion` restent `0.1.4`.

## Remise à zéro de la migration

Supprimer les clés localStorage `gearmusic_tauri_migrated_v1`,
`gearmusic_tauri_idb_meta_v1`, `gearmusic_tauri_idb_audio_v1` et
`gearmusic_tauri_idb_audio_index_v1`, puis replacer les dumps dans
`%APPDATA%\GearMusic\migration\`. Le profil WebView2 se trouve dans
`%LOCALAPPDATA%\com.hkamori.gearmusic\EBWebView` ; le supprimer repart d'une base
IndexedDB et d'un localStorage vides.

Une copie de sécurité des dumps d'origine est conservée dans
`A:\gm-migration-backup` (471 Mo) jusqu'à la validation. Elle peut être
supprimée une fois l'application validée ; l'export peut sinon être refait
depuis le profil Electron.

## Non publié

Aucun `git push`, release GitHub ou upload n'a été effectué. Tout reste local.

## Démarrage à froid : pas de flash blanc, pas de doublon

Le flash blanc d'environ une seconde au premier affichage venait de l'ordre
d'affichage : `show_overlay` rendait la fenêtre native visible avant que
WebView2 ait peint sa première frame. La surface du contrôleur restait blanche
tant que le renderer n'avait pas monté l'overlay.

Correctif :

- la fenêtre overlay est créée avec `.visible(false)` ;
- elle n'est révélée qu'après l'événement `overlay_ready` émis par le renderer,
  quand sa première frame est prête ;
- `overlay_ready` est lui-même émis après **deux `requestAnimationFrame`** :
  la révélation native ne peut plus devancer la première frame transparente
  composée par WebView2 ;
- l'état du player est mémorisé même s'il arrive **avant**
  `overlay_set_authenticated` ; le warm retrouve donc la piste restaurée au lieu
  de créer un overlay vide ;
- une réduction survenue avant l'authentification ou avant le chargement de la
  piste est mémorisée (`pending_auto_show`) et rejouée au premier état contenant
  une piste ; un show réussi ou une restauration de la fenêtre efface la
  demande, et le `false` initial envoyé par le renderer avant la restauration de
  session ne l'efface pas (seule une vraie déconnexion le fait) ;
- un warm caché est créé environ 600 ms après l'authentification, puis révélé
  seulement à la demande ;
- deux garde-fous couvrent les cas où `overlay_ready` n'arrive pas : révélation
  à la fin du chargement de la page (1,5 s) et au plus tard 2,5 s après la
  demande d'affichage ;
- une fenêtre warm restée cachée est détruite après 30 s pour ne pas garder un
  WebView2 inutile.

Les preuves ci-dessous datent du build 00:40:45 et portent sur la révélation
après `overlay_ready`, les fallbacks et la destruction idle. Les deux garanties
ajoutées ensuite (double `requestAnimationFrame` et `pending_auto_show`) sont
couvertes par les preuves du build 02:16, section « Build 0.1.4 du 06/12 02:16 ».

Le doublon de fenêtres venait de deux timers de warm qui constataient tous les
deux l'absence de fenêtre avant que Tauri n'enregistre la première. La création
est maintenant sérialisée par un `AtomicBool` (`creating`) et un garde RAII ;
une demande d'affichage qui arrive pendant la création est rejouée par un poll
de 50 ms (50 tentatives) au lieu de créer une seconde fenêtre.

Preuves sur le binaire 0.1.4 installé (06/12 00:40:45) :

- création froide : fenêtre créée cachée à 988 ms, première frame visible à
  1 130 ms, `white=0` sur 40 captures ;
- trois courses froides avec 16 à 17 `Alt+O` pendant la création :
  `maxTotal=1` à chaque run, `RESULT failures=0` ;
- cinq relances avec état principal conservé : `maxTotal=1` partout,
  `RESULT failures=0` ;
- scénario utilisateur complet (overlay ouvert, fermeture, relance, réduction) :
  overlay caché au démarrage, première frame à 4 ms, `white=0` sur 27 captures,
  fermeture à la restauration ;
- minimisation programmatique (`WM_SYSCOMMAND`/`SC_MINIMIZE`, le chemin du
  bouton de l'app) : overlay visible en 23 ms, fermé à la restauration.

Note : sur cette machine de test, une application tierce (`Serein`) a parfois
réduit la fenêtre principale environ 3 s après le lancement. Ce n'est pas un
timer de GearMusic : le même binaire reste visible quand il n'est pas perturbé,
et la minimisation programmatique est traitée correctement. Le handler
`Resized` s'appuie sur le cache Tao ; le thread de surveillance utilise déjà
`IsIconic` (Win32) pour le retour de la webview.

Le build 0.1.4 du 06/12 00:40:45 remplace celui du 05/12 00:56 :
`GearMusic.exe` 19 991 040 octets, `GearMusic_0.1.4_x64-setup.exe`
6 957 621 octets, installation silencieuse (`install-exit=0`), binaire installé
identique en taille.

État final laissé sur la machine : binaire 0.1.4 installé, processus unique,
fenêtre principale masquée, overlay fermé, largeur overlay 210×56, thème
`neon`, aucun port de débogage ouvert.

## Fermeture en tray : l'overlay ne s'ouvre plus

`tray::hide_main` appelait `overlay::on_main_minimized`, donc fermer la fenêtre
principale en tray déclenchait l'auto-show de l'overlay comme une réduction.
C'était une différence avec Electron. Le chemin tray masque maintenant la
fenêtre sans notifier l'overlay ; l'auto-show reste réservé à une vraie
réduction (`autoShowOnMinimize`).

Validation sur le binaire 0.1.4 installé :

- `WM_CLOSE` sur la fenêtre principale → processus unique toujours vivant,
  fenêtre principale `IsWindowVisible=false`, overlay fermé/détruit, icône de
  notification toujours présente ;
- relance de l'exécutable → un seul processus, fenêtre principale de nouveau
  visible, overlay fermé ;
- réduction réelle → overlay visible en 28 ms ; restauration → overlay fermé ;
- raccourcis en tray : `Alt+O` réel (`keybd_event`) sur le processus tray-only →
  overlay visible, puis masqué, puis de nouveau visible, la fenêtre principale
  restant masquée (`IsWindowVisible=false`) à chaque étape ; après fermeture, la
  fenêtre warm est détruite après 31 s (absente de l'énumération) et le processus
  reste vivant. Les trois raccourcis sont bien enregistrés au niveau système :
  une tentative concurrente de `RegisterHotKey` échoue avec l'erreur `1409`
  (déjà enregistré) pour `Alt+O`, `Alt+K` et `Alt+Shift+L`.

Note : fermer la fenêtre overlay par un `WM_CLOSE` brut ne passe pas par
`close_overlay` et laisse le drapeau interne `visible=true` ; le raccourci
suivant consomme alors une pression pour resynchroniser l'état. Utiliser
`Alt+O`, le bouton de fermeture ou le menu tray pour fermer l'overlay.

## Réglages : pas de BOM

`Set-Content -Encoding UTF8` ajoute un BOM en tête du fichier. `serde_json`
refuse alors `overlay-settings.json`, l'application retombe sur la largeur par
défaut 320×56 et réécrit 320 au lieu de la taille choisie. Les réglages doivent
être réécrits sans BOM, par exemple avec
`[System.IO.File]::WriteAllText($path, $json, [System.Text.UTF8Encoding]::new($false))`.

Après la remise en état, `overlay-settings.json` (293 octets) et
`.window-state.json` (653 octets) sont sans BOM, avec l'overlay en 210×56 et
`visible: false` pour la fenêtre principale comme pour l'overlay.

## Build final 0.1.4 du 06/12 01:08

Le correctif no-gutter a été rebuildé après celui de 00:40:45 :
`GearMusic.exe` 19 991 040 octets (01:08:41) et
`GearMusic_0.1.4_x64-setup.exe` 6 959 334 octets, 6,64 Mio (01:08:41),
installation silencieuse (`install-exit=0`) et binaire installé de même taille
(19 991 040 octets). La version reste `0.1.4`.

État vérifié après le dernier cycle : processus 8336 vivant, fenêtre principale
masquée (`IsWindowVisible=false`), overlay fermé puis détruit après 31 s,
réglages overlay 210×56 sans BOM, icône tray présente, port `127.0.0.1:9222`
fermé. `Alt+O` a été revalidé en tray-only : ouverture, masquage puis nouvelle
ouverture, sans jamais afficher la fenêtre principale. Styles de l'overlay
contrôlés sur ce build : `exstyle=0x8000198`, `WS_EX_TOOLWINDOW` et
`WS_EX_NOACTIVATE` présents, `WS_EX_APPWINDOW` absent. Aucun `git push`,
release, upload ni benchmark effectué.

## Build 0.1.4 du 06/12 02:16 : premier affichage sans fond blanc

Le screenshot signalé le 06/12 à 01:02:35 montre encore la barre de titre
« GearMusic Overlay » et une marge blanche autour de la carte. Il est antérieur
au build de 01:08:41, qui a supprimé la caption et le gutter (`p-1`). Sur ce
build 01:08, le watcher mesure la caption retirée à 2 202 ms et le premier show
à 4 898 ms, avec une frame déjà propre (`show2-00-4ms.png`).

Deux courses restaient néanmoins ouvertes ; elles sont fermées dans le build
02:16 :

- `overlay_ready` était émis depuis un `setTimeout(0)` au montage, donc parfois
  avant le premier paint composé par WebView2 ; il part maintenant après deux
  `requestAnimationFrame` ;
- une réduction survenue avant la fin de l'authentification était perdue. Elle
  est mémorisée (`pending_auto_show`) et rejouée au premier état contenant une
  piste, ou par le warm ; un show réussi ou une restauration efface la demande.

Preuves sur le binaire installé le 06/12 à 02:16:44 (20 008 448 octets,
installateur 6 968 761 octets) :

- réduction à 151 ms, avant l'authentification (auth à +135 ms) :
  `minimize pending set auth=false` → `state ... pending=true` →
  `state replaying pending auto-show` ; fenêtre créée cachée à 542 ms, visible
  à 870 ms, carte complète à 948 ms. Les frames de 870 et 901 ms ne montrent
  que le bureau : aucune frame blanche ;
- réduction après warm : `white=0` et `near-white=0` sur la bordure aux marks
  0, 100, 300, 700 et 1 200 ms ; carte pleine à 700 ms ;
- `Alt+O` en tray-only sur un overlay détruit : fenêtre visible à 141 ms ; la
  frame de 109 ms est vide, celle de 142 ms montre déjà la carte. Les 475
  pixels blancs de la zone sont le bouton lecture et le texte, pas un fond ;
- resize par le coin visible : 261×56 → 341×96 → 261×56, réglages persistés à
  chaque étape (`position=top-center`, `theme=neon`) ;
- fermeture de l'overlay : détruit après ~31 s, processus toujours vivant ;
- état final : tray-only, fenêtre principale masquée, overlay détruit,
  `overlay-settings.json` en 261×56 sans BOM, port `127.0.0.1:9222` fermé,
  aucun log de diagnostic écrit par le lancement final (variable
  `GEARMUSIC_OVERLAY_DEBUG` absente), processus unique 13024.

Rebuild du 06/12 à 02:25 (même source, `BUILD_EXIT=0`) : `GearMusic.exe`
20 008 448 octets et `GearMusic_0.1.4_x64-setup.exe` 6 961 999 octets. Le
binaire installé et validé reste celui de 02:16.

## Build 0.1.4 du 06/12 13:43 : fond blanc éliminé

Le fond blanc réapparaissait au déplacement ou au redimensionnement de
l'overlay après fermeture puis réouverture de GearMusic. Le build de 13:43
ajoute `no_redirection_bitmap(true)` à la création de la fenêtre overlay, soit
`WS_EX_NOREDIRECTIONBITMAP` (`0x00200000`), et désactive l'occlusion native de
WebView2 (`CalculateNativeWinOcclusion` et
`--disable-backgrounding-occluded-windows`, communs aux deux webviews). Le
recomposite existant (`reset_overlay_background`, `reveal_overlay`,
`nudge_overlay_window`) reste appliqué après show, déplacement, changement
d'échelle ou de thème.

Binaire installé :

- `GearMusic.exe` : 20 008 448 octets, `FileVersion 0.1.4`, daté 13:43:18,
  SHA256 `C72D9E452947A68E47D822142DDD7A089E3B6A74691F2C2289AB63B11EF5A69C` ;
- `GearMusic_0.1.4_x64-setup.exe` : 6 964 092 octets, SHA256
  `04F76CC0705083EC7BF6B78C3F4FCEE4E56BC84097B8A917F7FA8B4BF1C1F44E` ;
- build terminé à 13:43:28, `BUILD_EXIT=0`, installation silencieuse.

Contrôles sur le binaire installé : `CalculateNativeWinOcclusion` et
`disable-backgrounding-occluded-windows` présents ; exstyle overlay
`0x8200198` (NDR + `WS_EX_NOACTIVATE` + `0x198`) et `0x82801B8` verrouillé ;
coins arrondis toujours transparents, aucune fenêtre noire ou opaque.

Scénarios validés à 96 DPI, captures `CopyFromScreen` (le comptage `ringWhite`
porte sur les 10 px de bord, seuil d'alerte à 35 % de pixels blancs) :

| Scénario | Résultat |
|---|---|
| Drag de la carte 744×366 après restart | `ringWhite=0`, aucune frame blanche |
| Resize par le coin jusqu'à 800×420 | `ringWhite=0` |
| Hide/`Alt+O` puis resize | `ringWhite=0` |
| Restart complet, `Alt+O`, resize | `ringWhite=0` |
| Lock/unlock (`Alt+K`) | `ringWhite=0` |
| Surveillance passive 75 s | 0 frame blanche |
| Overlay fermé, `WM_CLOSE` principale (tray), attente 38 s, restauration, `Alt+O`, resize 366×56 → 490×123 puis drag | overlay détruit pendant l'attente, réapparu en 109 ms, ratio blanc max 10 %, `ringWhite` max 380, aucune frame ≥ 35 % |

Les pixels blancs bruts incluent la pochette blanche d'Indila : le verdict
porte sur `ringWhite` et le ratio, pas sur le compteur `white` seul.

État final : tray-only, fenêtre principale masquée, overlay fermé,
`overlay-settings.json` en 366×56 sans BOM. Aucun `git push`, release, upload
ni benchmark effectué.

## Build 0.1.4 du 06/12 14:35 : pochette SoundCloud et position de l'overlay

Deux correctifs embarqués dans le même binaire 0.1.4, sans changement de
version.

### Pochette SoundCloud absente (carré gris)

Cause : `SOUNDCLOUD_SIZES` contenait la variante `-t100x100`. SoundCloud
répond **404** sur cette variante (vérifié sur l'artwork
`artworks-tMGyFBrL8pMQDAyd-hJ6hTw` : `-t80x80` répond en 0 ms, `-t100x100`
échoue en 155 ms). Le bucket 96 px (barre de 56 px à DPR 1, ou 41–48 px à
DPR 2) arrondissait justement à 100, ce qui cassait la pochette du morceau
Tom D. (« parler d'amour c guez »). Les deux retries rejouaient la même URL
404, puis `AppImage` retirait le placeholder : le conteneur restait en carré
gris arrondi.

Correctifs :

- `coverSize.ts` : `SOUNDCLOUD_SIZES = [20, 60, 80, 120, 200, 300, 500]`,
  plus aucune cible 100 ; une source qui pointe déjà sur `-t100x100` est
  normalisée en `-t120x120` (ou `-t80x80` si la cible est plus petite) ;
- `CoverImage.tsx` : après épuisement des retries, dernier essai sur l'URL
  d'origine **non redimensionnée** (`useOriginalSize`), ajouté à la `key`
  d'`AppImage` pour forcer le rechargement ; un fallback proxy identique à la
  source ne bloque plus la machine à états.

Preuve : `coverSize.test.ts` 13/13, dont trois nouveaux cas `t100x100` en
échec avant le correctif (RED confirmé) puis verts ; suite
`src/features/covers` + `src/features/overlay` 40/40 ; pochette du morceau
Tom D. affichée dans l'overlay installé (capture
`overlay-014-final.png`), y compris après restart complet.

### Position réelle de l'overlay

Cause : `OverlaySettings` ne mémorisait que l'ancre textuelle
(`top-left`/`top-center`/`top-right`). `reveal_overlay` et `show_overlay`
recalculaient toujours l'ancre ; un déplacement manuel n'était jamais
enregistré. Désactiver/réactiver ou relancer l'application ramenait donc
l'overlay à la pose par défaut.

Correctifs dans `overlay.rs` :

- champs optionnels `x`/`y` (pixels logiques) dans `OverlaySettings`,
  validés au chargement (`is_finite`, paire complète) ; le patch renderer ne
  les contient pas, donc un resize ou un sync de réglages ne les écrase pas ;
- `overlay_bounds(app, width, height, position, x, y)` réutilise le point
  sauvegardé s'il reste visible sur un moniteur connecté (au moins 24 px
  visibles), sinon recalcule l'ancre ; utilisé par la création, `reveal`,
  `show`, `apply_settings` et le resize ;
- `Moved` enregistre la position logique réelle quand la fenêtre est visible ;
  les déplacements programmatiques sont ignorés pendant 600 ms
  (`POSITION_APPLY_UNTIL`), et les déplacements d'une fenêtre masquée aussi ;
- écriture débouncée (350 ms, compteur `generation`/`pending`) pour ne pas
  marteler le disque pendant un drag ;
- changer explicitement d'ancre efface `x`/`y` (l'ancre redevient maîtresse).

Preuves sur le binaire installé (96 DPI, 1920×1080) :

| Test | Résultat |
|---|---|
| Restart complet avec `x=835, y=17` sauvegardé | overlay recréé à `835,17`, pas à l'ancre `830,20` ni à l'ancien window-state `554,209` |
| Déplacement à `400,300` | `overlay-settings.json` écrit `x=400.0, y=300.0` en 1,6 s |
| Hide/`Alt+O`, déplacement de la fenêtre **masquée** à `700,500`, show | position revenue à `400,300` ; le déplacement masqué n'a pas été enregistré |
| Retour à `835,17` | settings `x=835.0, y=17.0`, overlay affiché à `835,17` |

Build : `GearMusic.exe` 20 027 904 octets, `FileVersion 0.1.4`, SHA256
`618712146F33DA909DA6448693631A2DE3452F41963E8C44523A857540D7317C` ;
setup 6 967 366 octets, SHA256
`C328BD9EC6AAC1BA2492E048765FA173D175DCCAFE8434AC413FE0524F0B16D9` ;
binaire installé (patché NSIS) SHA256
`4AACA0EBB4BB62E38AD17D289DBB4629BAE75F4B9F21426F75A3648B7A3BDDC7`.
`cargo check`, `tsc -b`, `oxlint` et `prettier --check` propres. Aucun
`git push`, release, upload ni benchmark effectué.

## Build 0.1.4 du 06/12 15:56 : menu tray réduit à deux entrées

Le menu de l'icône de notification ne garde que « Ouvrir GearMusic » et
« Quitter GearMusic ». « Réduire dans la zone de notification » et « Afficher ou
masquer l'overlay » sont supprimés : la fenêtre principale se masque déjà par sa
croix (`closeToTray`), et l'overlay reste accessible par `Alt+O` et le bouton de
l'interface.

Modifications :

- `tray.rs` : `TrayLabels` et `TrayMenu` ne portent plus `hide`/`overlay` ; le
  menu est construit avec `tray_show`, un séparateur et `tray_quit` ; les
  branches `tray_hide`/`tray_overlay` du gestionnaire d'événements disparaissent ;
- `useTrayLabels.ts` et le type `updateTrayLabels` d'`electron/preload.ts`
  poussent seulement `show`, `quit` et `tooltip`.

Build : `GearMusic.exe` 19 995 648 octets, `FileVersion 0.1.4`, SHA256
`EA99F840AE3D824B1F57804CD6B05B7B7D90260139DACC50A378F69781191D61` ; setup
6 962 782 octets, SHA256
`3553F70FE45E8EF3DB41407817BA47F63DF70349125120DE18EF45ACA63CDC0D` ; binaire
installé (patché NSIS) SHA256
`734E9A996701A89FBAA6073C2C16D6F43BE2F872DF675D6CC8436EC5BF6DCEB0`.
`cargo check`, `tsc -b`, `oxlint` et `prettier --check` propres. Le binaire
installé contient `tray_show`/`tray_quit` et plus aucune occurrence de
`tray_hide`/`tray_overlay` ; la fenêtre `tray_icon_app` est créée au lancement.
Vérification du menu sur le binaire installé (uID=2) : avec le tiroir de la zone
de notification fermé, `Shell_NotifyIconGetRect` renvoie `S_FALSE` (`0x1`) et le
rectangle du chevron ; tiroir ouvert, il renvoie `S_OK` (`0x0`) et le rectangle
réel de l'icône (1717,1000 40×40). Envoyer `WM_USER_TRAYICON` (6002) avec
`WM_RBUTTONUP` ouvre bien la fenêtre de menu `#32768` (178×57) avec ses deux
entrées, et Échap la referme. Le comportement tray-icon est donc correct : la
sonde précédente, faite tiroir fermé, produisait un faux positif. Aucun
`git push`, release, upload ni benchmark effectué.

## Build 0.1.4 du 06/12 16:46 : tri inversé

Le bouton de tri garde les mêmes entrées, mais sélectionner deux fois la même
option directionnelle inverse la liste. « Par titre » commence toujours par
A→Z, « Par durée » par le plus court, « Par date d'ajout » par le plus récent,
« Par popularité » par le plus écouté ; le second clic affiche l'autre extrémité
et le libellé passe en `... (Z–A)`, « du plus long », etc. `default`, `youtube`
et `manual` ne sont pas directionnels et conservent leur ordre.

Points clés :

- `TrackSort.tsx` : `reversed` dans `TrackSortState`, `sortTracks(tracks, option,
  reversed)` avec tri stable sur l'index d'origine ; `added` laisse les titres
  sans date à la fin dans les deux sens ; `setOption` bascule seulement si
  l'option est déjà active et directionnelle ; réinitialisation au changement de
  playlist.
- `TrackSortMenu` : icône `LuArrowDownNarrowWide` quand la liste est inversée,
  libellés `track_sort.*_desc` (anglais et français ; les autres langues
  retombent sur l'anglais).
- Les cinq pages qui remontent en haut de liste (`PlaylistPage`, artiste,
  collection, historique, recherche) dépendent aussi de `sort.reversed`.

Tests : 10/10 sur `TrackSort.test.ts` (7) et `TrackSort.hook.test.tsx` (3), puis
suite complète 168 fichiers / 1 052 tests réussis (1 ignoré). `tsc -b`, `oxlint`
et `prettier --check` ciblés propres.

Build : `GearMusic.exe` 19 995 648 octets, `FileVersion 0.1.4`, SHA256
`8422E3F262D9D2492753647ECFD531AA91612AF793ADFD7E754EA739E357C61C` ; setup
6 963 856 octets, SHA256
`58E10DDCA7726D05B2607568D2AE2BA86CE38B590037711992F985C019FC7A5E` ; binaire
installé (patché NSIS) SHA256
`D50BCADBB54B8B2F95107867F03DEC6CE13D4D5D2FE4490A7E7111FE3D6ACE3C`, daté
16:45:56. Vérifié dans l'application installée sur « Liked Music » : premier
clic sur « By title (A–Z) » trie la liste, second clic l'inverse et le menu
affiche « By title (Z–A) ». Aucun `git push`, release, upload ni benchmark
effectué.

## Build 0.1.4 du 06/12 17:32 : mode Manual réparé

« Manual (drag to reorder) » ne proposait plus la poignée de glissement sur une
playlist normale : la condition d'affichage exigeait encore que la liste ne soit
pas triée (`!isSorted`), or Manual est lui-même une option de tri. La poignée
était donc masquée et le réordonnancement impossible, alors que le libellé du
menu promet le contraire.

Points clés :

- `src/features/library/lib/reorderPolicy.ts` : nouvelle fonction
  `canReorderRow`. Default et Manual conservent l'ordre stocké et autorisent le
  glissement ; les tris calculés (`title`, `duration`, `popularity`, `youtube`),
  la recherche active et les lignes sans identifiant restent bloqués. Likes
  Music n'autorise que Manual (sans exiger de `playlistItemId`, absent du
  miroir local).
- `resolveBeforeItemId` : l'ancre de dépôt saute les pistes locales préfixées
  qui n'ont pas d'identifiant serveur, au lieu d'envoyer le titre à la fin.
- `PlaylistPage.tsx` : `canReorderRow` remplace l'ancien `isSorted` pour la
  poignée et pour `onGrabStart` ; le commit utilise `resolveBeforeItemId`.
- `TrackSort.tsx` : les options sont dédupliquées en gardant l'ordre canonique
  du menu (Default → YouTube → Manual → …). Liked Music passait `youtube` et
  `manual` en extras alors qu'ils sont déjà dans la liste de base, ce qui les
  affichait deux fois.

Tests : 20/20 ciblés (`reorderPolicy.test.ts` 9, `TrackSort.test.ts` 7,
`TrackSort.hook.test.tsx` 4), suite complète 169 fichiers / 1 062 tests réussis
(1 ignoré), `tsc -b` exit 0, `oxlint` et `prettier --check` ciblés propres.

Build : `GearMusic.exe` 19 995 648 octets, SHA256
`28257B291064D2EABDEFD85217DA3E56201E240F3EBE0B9B877A2A335A8BC192` ; setup
6 963 371 octets, SHA256
`87B17CF674A56D486FB5883F4B5937227758699A469D804C9E1B45AA35EB648B` ; binaire
installé (patché NSIS) SHA256
`7E73EC0C4BEACB4CAEF9D5F4C319D282BDC0DFC704E2EF8573791E1BDEE803C2`, daté
17:32:00, `FileVersion 0.1.4`. Installation silencieuse exit 0.

La validation interactive du glisser (poignée visible, dépôt, persistance après
rechargement) reste à faire sur ce binaire : la session de test était occupée
par un jeu au premier plan. Aucun `git push`, release, upload ni benchmark
effectué.

## Build 0.1.4 du 06/12 17:46 : menu de tri simplifié

Le menu ne propose plus « By popularity » et l'ordre YouTube n'apparaît plus
comme une entrée séparée : « Default » garde l'ordre de la source (YouTube pour
une playlist du compte), exactement comme demandé. L'entrée `youtube` reste dans
le type pour les pages qui savent réellement récupérer cet ordre (Likes Music
`/library/playlist?id=likes`) ; elle n'est ajoutée que si l'appelant la passe en
extra, sans doublon.

- `TrackSort.tsx` : `popularity` retiré du type, de `TRACK_SORT_OPTIONS`, de
  `sortTracks` et des libellés ; `sortOptionsFor(tracks, extras)` masque
  `youtube` par défaut et `added` quand aucune piste n'a de date.
- `useTrackSort(tracks, key, extras)` déduplique les extras en conservant
  l'ordre canonique Default → YouTube → Manual → By date added → By title →
  By duration.
- `reorderPolicy.ts` : plus aucune référence à `popularity`.

Vérifications sur le binaire installé :

- playlist YouTube « GROSSE ENCULADE DES OREILLES » : menu
  **Default / Manual (drag to reorder) / By title (A–Z) / By duration**, sans
  « YouTube order » ni « By popularity » ; « By date added » absent car la
  playlist n'expose pas de dates ;
- « Liked Music » (`/collection?type=playlist&id=LM`) : même menu à quatre
  entrées, toujours sans date d'ajout dans les données actuelles ;
- tri inversé : « By title » passe de `(A–Z)` à `(Z–A)` et l'ordre réel des
  lignes change (`7 sur 7…` en premier en ascendant, `Где ты теперь…` en
  premier en descendant) ; un troisième clic revient à `(A–Z)` ;
- drag Manual sur une playlist locale native : poignée de 14 px présente,
  glissement de la première ligne sous la seconde, ordre du DOM et du store
  (`localPlaylistsStore`) mis à jour, puis conservé après rechargement complet
  de la page.

Les pages `/collection` (playlists YouTube, albums) n'ont pas de glisser :
c'était déjà le cas dans Electron (`CollectionPage` n'utilise pas
`useListReorder`), ce n'est pas une régression de portage. L'option Manual y
reste donc sans effet, comme avant.

## Validation tray et deep links sur le build 17:46

- deep link à chaud : `gearmusic://track?id=fCadGsFrj58` sur l'instance lancée
  → navigation `/player` et lecture de `fCadGsFrj58` ;
- deep link à froid : `GearMusic.exe "gearmusic://track?id=JL7e68kmEvE"` →
  navigation `/player` et lecture de `JL7e68kmEvE`, via `startup_target()` ;
- croix de la fenêtre (`WM_CLOSE`) : fenêtre principale masquée, overlay fermé,
  processus toujours vivant, lecture audio qui continue (position 0 → 30 s) ;
- menu tray réel (flyout de la zone de notification → clic droit sur l'icône →
  « Show GearMusic ») : fenêtre réaffichée, lecture toujours en cours
  (position 185 s) ;
- « Quit GearMusic » depuis ce même menu : processus terminé, aucune fenêtre
  résiduelle.

Build : `GearMusic.exe` 19 995 648 octets, `FileVersion 0.1.4`, daté 17:46:20,
SHA256 `059BC3F9D724ABCC19D3FF5F955FA43A55373111C0B594F91311A5E03C6392AA` ;
setup 6 963 609 octets, SHA256
`7000ECD257F40E4B7336F3FC77757F14037C030E04DA5277C3C6DA1CD3FA3F49` ; binaire
installé (patché NSIS) SHA256
`277A1D12AC44C06435F6573497F40982F43C9630ED11F18ECB806E2D0C23B38F`, daté
17:46:12. Aucun `git push`, release, upload ni benchmark effectué.

## Build 0.1.4 du 06/12 19:07 : glisser dans Liked Music

Liked Music (`/collection?type=playlist&id=LM`) n'avait aucun réordonnancement :
`CollectionPage` n'utilisait pas `useListReorder`, alors que le menu de tri
proposait déjà « Manual (drag to reorder) ». L'ancienne page
`/library/playlist?id=likes` savait glisser, mais elle n'est plus liée dans l'UI.

- `CollectionPage.tsx` : pour LM uniquement, `useListReorder` (pointer events,
  seuil 6 px, `itemHeight` 64, `edgeThreshold` 80), placeholder et carte
  flottante, lignes `data-reorder-item`, poignée via `showReorderHandle` /
  `onGrabStart` de `SongCardWithMenu`. Le drop fait un `splice`, écrit
  `useLikedOrderStore.setCustomOrder` et affiche « Changes saved ».
- `likedOrderStore.ts` : `orderLikedTracksCustom(tracks, customOrder?)` accepte
  l'ordre courant pour un rendu immédiat après le drop.
- L'ordre personnalisé ne s'applique qu'en tri **Manual**. Les likes locaux
  restent épinglés au-dessus de la liste et ne participent pas au glisser (ils
  n'ont pas de `playlistItemId`).
- Les autres pages `/collection` (playlists YouTube, albums) restent sans
  glisser, comme dans Electron.

Validation sur le binaire installé :

- LM en tri Manual : 100 lignes avec poignée, glisser d'une ligne de trois
  crans, ordre du DOM mis à jour, `customOrder` écrit dans
  `gearmusic_liked_order_v1` et conservé après rechargement complet ;
- test utilisateur : le glisser fonctionne ;
- l'ordre d'origine a été restauré après les tests (`customOrder` vidé), la
  liste est revenue à l'ordre source.

Tests : 169 fichiers / 1 065 réussis (1 ignoré), exit 0.

Build : `GearMusic.exe` 19 995 648 octets, `FileVersion 0.1.4`, daté 19:07,
SHA256 `A6626156C65A8E537875C8D127BE1133FC4751851B08B62F9262B2E1EC1F2ECC` ;
setup `GearMusic_0.1.4_x64-setup.exe` 6 959 829 octets, SHA256
`98F76FCA76FFE50D3AC9FF98EAD37EAA1C59C9575D3561DD59A04B0D476DFE1A`.
Installation silencieuse exit 0. Aucun `git push`, release, upload ni benchmark
effectué.

## Release 0.1.5 du 06/12 : publication par GitHub Actions

La version 0.1.5 est alignée dans `package.json`, `src-tauri/tauri.conf.json`,
`src-tauri/Cargo.toml` et `src-tauri/Cargo.lock`. Le tag annoté `v0.1.5` a été
poussé sur `main`.

Le workflow `.github/workflows/release.yml` a publié la release :

- crate `signer/` restauré depuis le secret `SIGNER_ARCHIVE_B64` (le crate reste
  ignoré par Git) ;
- `pnpm install --frozen-lockfile`, puis `pnpm tauri build` ;
- contrôle du nom et de la `FileVersion` de l'installateur, écriture de
  `SHA256SUMS.txt` ;
- release stable `GearMusic v0.1.5` avec `make_latest`, installateur et sommes
  vérifiés via l'API.

Run Actions `47687976288` : succès en 8 min 53 s.

- `GearMusic_0.1.5_x64-setup.exe` : 6 979 137 octets, SHA256
  `2805938F161CE3044B78A2FF08E6AADC31F7F3D8534031ECB116722685C5D623`
  (digest de l'API GitHub identique à `SHA256SUMS.txt`).
- `SHA256SUMS.txt` : 97 octets.
- `/releases/latest` renvoie `v0.1.5`.

Build local de contrôle : `GearMusic.exe` 19 995 648 octets,
`FileVersion`/`ProductVersion` 0.1.5 ; setup 6 964 882 octets, SHA256
`7563915A5861F113CF2B4E64AF37C0E1927E5248A96FB81DC093FB739A6F347A`.
Tests : 169 fichiers / 1 065 réussis (1 ignoré), exit 0. Aucun benchmark
effectué.

Les clients Electron 0.1.4 ne se mettent pas à jour seuls : la release ne
contient ni `latest.yml` ni blockmap. Il faut installer la version Tauri une
première fois à la main, ensuite le vérificateur Rust prend le relais.
