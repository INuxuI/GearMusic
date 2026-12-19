# Publier une mise à jour de GearMusic

Ce document décrit la publication Windows de GearMusic, désormais construite
avec **Tauri 2** (le renderer React est embarqué dans l'exécutable).

## Vue d'ensemble

1. La version est écrite dans trois fichiers qui doivent rester identiques :
   - `package.json` (`version`)
   - `src-tauri/tauri.conf.json` (`version`)
   - `src-tauri/Cargo.toml` (`[package] version`)
2. Un tag `v<version>` déclenche GitHub Actions.
3. Le workflow installe Node, pnpm, Rust, compile `pnpm tauri build` et publie
   une release stable avec :
   - `GearMusic_<version>_x64-setup.exe`
   - `SHA256SUMS.txt`
4. L'app installée interroge `https://api.github.com/repos/INuxuI/GearMusic/releases/latest`,
   compare le tag à sa version, télécharge l'installateur Tauri et le lance en
   silencieux (`/S /R`) : il remplace les fichiers puis relance GearMusic. Si le
   dossier d'installation n'est pas inscriptible par l'utilisateur (par exemple
   `Program Files`), le lanceur demande l'élévation administrateur avant
   d'appliquer la mise à jour.
5. Le vérificateur Rust **n'accepte que** les fichiers dont le nom contient
   `_x64-setup`, `_arm64-setup` ou `_x86-setup`. Un installateur Electron
   (`GearMusic-Setup-*.exe`) est ignoré volontairement.

> Depuis la migration Tauri, la release ne contient plus `latest.yml` ni de
> blockmap. Les clients **Electron 0.1.4 et antérieurs ne se mettent donc pas à
> jour automatiquement** : il faut installer la version Tauri une première fois
> à la main. Ensuite, le vérificateur intégré prend le relais.

## Prérequis

- Dépôt public `https://github.com/INuxuI/GearMusic`.
- GitHub Actions activé.
- Aucun token GitHub dans le code ou dans l'app.
- Secret Actions `SIGNER_ARCHIVE_B64` : le crate `signer/` (signature HMAC)
  compressé en zip puis encodé en base64. Le crate reste ignoré par Git ; le
  workflow le recrée avant de compiler. Sans ce secret, le job échoue avant
  Rust avec un message explicite.
- En local : Node 22, pnpm 12.18.0 et la toolchain Rust stable, avec le dossier
  `signer/` présent à côté de `src-tauri/`.

### Secret du signer

Le crate `signer/` n'est pas dans le dépôt. Pour le créer ou le mettre à jour :

```powershell
Compress-Archive -Path signer\Cargo.toml, signer\src -DestinationPath "$env:TEMP\signer.zip" -Force
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:TEMP\signer.zip"))
gh secret set SIGNER_ARCHIVE_B64 --repo INuxuI/GearMusic --body $b64
```

GitHub chiffre le secret et ne l'expose qu'au runner. Le workflow vérifie que
l'archive contient bien `name = "gearmusic-signer"` avant de compiler.

## Règles de version

- Le tag doit correspondre exactement à la version : version `0.1.6` → tag
  `v0.1.6`.
- Le workflow échoue si `package.json`, `tauri.conf.json` et `Cargo.toml`
  divergent du tag.
- L'app refuse les downgrades : une version plus ancienne n'est jamais
  proposée.
- `Cargo.lock` doit être commité après le changement de version pour que la CI
  compile exactement les mêmes dépendances.

## Publier une release

```powershell
# 1. Modifier la version dans les trois fichiers, puis :
pnpm test
pnpm build

# 2. Commit de release
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore: release 0.1.6"

# 3. Tag annoté et push
git tag -a v0.1.6 -m "GearMusic 0.1.6"
git push origin main --follow-tags
```

Le tag déclenche le workflow. La release est d'abord créée en **brouillon**,
ses assets sont vérifiés, puis elle est publiée en stable (ni prerelease). Si
une étape échoue, le brouillon reste invisible pour les utilisateurs et pour
`/releases/latest`.

### Ce que fait le workflow

1. Vérifie que le tag et les trois versions concordent.
2. Recrée le crate `signer/` depuis le secret `SIGNER_ARCHIVE_B64`.
3. Installe les dépendances avec `pnpm install --frozen-lockfile`.
4. Lance `pnpm lint`, `pnpm exec tsc -b`, `pnpm test` et
   `cargo test --manifest-path src-tauri/Cargo.toml --locked`.
5. Compile le renderer puis l'application Rust (`pnpm tauri build`).
6. Vérifie qu'un seul installateur NSIS existe et que sa `FileVersion`
   correspond au tag.
7. Écrit `SHA256SUMS.txt`.
8. Supprime une éventuelle release existante portant déjà ce tag (relance d'un
   run), crée un brouillon avec les notes de version (commits depuis le tag
   précédent), puis envoie l'installateur et les sommes avec
   `gh release upload --clobber`.
9. Vérifie via l'API que les deux assets sont présents, que leurs tailles et le
   digest SHA-256 de l'installateur correspondent aux fichiers locaux.
10. Publie la release (`PATCH draft=false, make_latest=true`) seulement après
    ces vérifications.
11. Toutes les actions GitHub sont épinglées par SHA de commit.

## Vérifier le parcours de mise à jour

1. Lancer la version installée précédente (ex. 0.1.4).
2. Attendre le contrôle automatique au démarrage, ou ouvrir
   **Réglages → À propos → Vérifier les mises à jour**.
3. La modale affiche la nouvelle version et les notes.
4. Cliquer **Mettre à jour**, puis **Redémarrer et installer**.
5. L'app se ferme, l'installateur NSIS s'exécute en silencieux, puis l'app
   redémarre.
6. Vérifier la version dans **Réglages → À propos** (`Client <version> (native)`).

Le vérificateur est désactivé dans les builds de développement, sauf si la
variable `GEARMUSIC_UPDATER_FORCE` est définie.

## Publication locale de secours

À utiliser si GitHub Actions est indisponible. Le token reste dans le shell,
jamais dans le dépôt.

```powershell
$env:GH_TOKEN = "github_pat_..."   # fine-grained, Contents: write
pnpm install --frozen-lockfile
pnpm tauri build
$setup = Get-ChildItem "src-tauri/target/release/bundle/nsis" -Filter "GearMusic_*_x64-setup.exe" | Select-Object -First 1
$hash = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $($setup.Name)" | Out-File "src-tauri/target/release/bundle/nsis/SHA256SUMS.txt" -Encoding ascii
gh release create v0.1.5 $setup.FullName "src-tauri/target/release/bundle/nsis/SHA256SUMS.txt" --title "GearMusic v0.1.5" --notes "..." --draft
gh release view v0.1.5 --json assets   # vérifier les deux assets avant publication
gh release edit v0.1.5 --draft=false --latest
Remove-Item Env:GH_TOKEN
```

Ne publie jamais un installateur sans `SHA256SUMS.txt` : le vérificateur
utilise le digest SHA-256 fourni par l'API GitHub, ou à défaut ce fichier.

## Rollback

- **Solution recommandée** : publier une version supérieure avec le correctif.
  `/releases/latest` pointera vers elle.
- **Arrêter les propositions** : passer la mauvaise release en prerelease ou en
  brouillon. `/releases/latest` ignore ces releases. Les clients qui ont déjà
  téléchargé la mauvaise version peuvent encore l'installer.
- **Ne pas supprimer l'installateur de la dernière release** sans publier de
  remplacement : les clients en erreur ne pourraient plus se mettre à jour.

## Signature Windows

Le build est actuellement non signé. Au premier lancement, SmartScreen peut
afficher « Windows a protégé votre PC ». L'utilisateur clique sur
« Informations complémentaires » puis « Exécuter quand même ».

La signature de code n'est pas configurée dans le workflow Tauri. Si un
certificat est ajouté plus tard, signer l'exécutable et l'installateur avant
l'upload, puis vérifier la signature dans les propriétés du fichier.

## Installation et données

- L'installateur NSIS est **per-user** (pas d'UAC) et installe dans
  `%LOCALAPPDATA%\GearMusic`.
- Les données restent dans `%APPDATA%\GearMusic` (profil, playlists, cache,
  réglages), comme la version Electron.
- L'application Electron peut rester installée à côté ; les raccourcis et le
  protocole `gearmusic://` pointent vers la dernière installation.
- Désinstaller l'ancienne version Electron évite d'avoir deux entrées dans le
  menu Démarrer.

## Dépannage

| Symptôme                             | Cause probable                                                   | Action                                                        |
| ------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------- |
| « No published versions on GitHub »  | Aucune release stable, ou uniquement brouillon/prerelease        | Publier une release stable                                    |
| « Cannot find latest.yml »           | Client Electron 0.1.4 : la release Tauri n'a pas de `latest.yml` | Installer `GearMusic_*_x64-setup.exe` une fois à la main      |
| La mise à jour n'est pas proposée    | Version installée plus récente, ou release sans installateur     | Vérifier le tag et la présence de `GearMusic_*_x64-setup.exe` |
| « Tag does not match … »             | Tag et versions divergents                                       | Aligner les trois fichiers puis recréer le tag                |
| Le build CI échoue sur Rust          | Toolchain ou cache corrompu                                      | Relancer le job ; `Swatinem/rust-cache` se reconstruit        |
| Erreur réseau au démarrage           | Hors ligne ou proxy                                              | L'app log l'erreur sans crash ; réessayer plus tard           |
| L'installateur ne remplace pas l'app | Installation per-machine ou dossier verrouillé                   | Fermer l'app, vérifier `%LOCALAPPDATA%\GearMusic`             |

## Sécurité

- Ne jamais committer de token, clé ou certificat.
- `.env`, `signer/` et les builds sont ignorés par Git.
- Le dépôt est public : tout le code est visible, mais aucun secret ne doit y
  figurer.
- Si le dépôt devient privé, utiliser un dépôt public dédié aux releases ou un
  proxy qui garde le token côté serveur. Ne jamais embarquer de token dans
  l'app.
- Le vérificateur de mise à jour exige une URL d'asset
  `https://github.com/INuxuI/GearMusic/releases/download/<tag>/<fichier>`,
  limite les redirections à GitHub/GitHubusercontent en HTTPS, vérifie la taille
  et le SHA-256 du téléchargement, puis recalcule le SHA-256 du fichier juste
  avant de lancer l'installateur.

### Limites connues de la signature des requêtes

- Le crate `signer/` contient la clé HMAC utilisée pour signer les requêtes de
  l'API et les URL de couverture. Même compilée dans un binaire natif, cette clé
  reste extractible par un utilisateur déterminé : elle n'est **pas** un secret
  serveur et ne doit pas être la seule protection des routes sensibles.
- Changer la clé exige une mise à jour coordonnée du serveur et une nouvelle
  version de l'application, car les anciennes versions cessent d'être acceptées.
- Les commandes Tauri `signer_sign_request` et `signer_sign_cover_url` signent
  uniquement le format canonique prévu (`METHOD\nPATH\nTIMESTAMP\nNONCE\nBODY_SHA256`
  et le payload de couverture). Aucune commande ne signe de bytes arbitraires.
- Sur le web mobile, le signer WASM public reste nécessaire faute de backend
  natif ; il expose la même clé et les mêmes limites.
- Les installateurs ne sont pas signés Authenticode : tant qu'aucun certificat
  n'est configuré, SmartScreen peut afficher un avertissement. La mise à jour
  automatique ne vérifie que l'intégrité (SHA-256), pas l'identité de l'éditeur.
