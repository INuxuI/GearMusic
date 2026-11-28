# Publier une mise à jour de GearMusic

Ce document décrit le système de mise à jour GitHub Releases de GearMusic.
Objectif : publier une version, la voir arriver dans l'app installée, puis
installer la mise à jour sans intervention manuelle.

## Vue d'ensemble

1. `package.json` contient la version (`version`) et l'adresse du dépôt
   (`build.publish`).
2. Un tag `v<version>` déclenche GitHub Actions.
3. GitHub construit l'installateur Windows et publie une release avec :
   - `GearMusic-Setup-<version>.exe`
   - `latest.yml`
   - `GearMusic-Setup-<version>.exe.blockmap`
4. L'app installée lit `latest.yml`, compare les versions, télécharge et
   lance l'installateur.

`latest.yml` est le fichier le plus important : sans lui, l'app ne voit pas la
mise à jour. Ne publie jamais uniquement le `.exe` à la main.

## Prérequis

- Dépôt public : `https://github.com/INuxuI/GearMusic`
- GitHub Actions activé sur le dépôt.
- Aucun token GitHub dans le code ou dans l'app.
- Node 22 et pnpm 12 en local pour les builds de secours.

## Règles de version

- `package.json` est la seule source de vérité.
- Le tag doit correspondre exactement à la version : version `0.1.2` → tag
  `v0.1.2`.
- Le workflow vérifie cette correspondance et échoue sinon.
- L'app refuse les downgrades (`allowDowngrade = false`). Une version plus
  ancienne ne sera jamais proposée.

## Première installation

La version installée peut être plus récente que la première release publiée
(par exemple une 0.2.12 locale face à une 0.1.0). Dans ce cas, la 0.1.0 ne sera
**pas** proposée automatiquement : il faut l'installer à la main une première
fois.

Depuis la 0.1.2, l'app migre automatiquement son dossier de données de
`%APPDATA%\@liner\client` (ou `%APPDATA%\Liner`) vers
`%APPDATA%\GearMusic`. Ferme l'ancienne app avant de lancer la nouvelle pour
que la migration puisse déplacer les fichiers.

## Publier une release

```powershell
pnpm version patch          # passe à la version suivante, crée le commit et le tag
git push --follow-tags      # pousse le commit et le tag
```

Ou manuellement :

```powershell
# modifier "version" dans package.json
git add package.json
git commit -m "chore: release 0.1.2"
git tag v0.1.2
git push --follow-tags
```

Le tag déclenche le workflow. La release est publiée automatiquement (pas en
brouillon, pas en prerelease).

### Ce que fait le workflow

1. Vérifie que le tag et `package.json` ont la même version.
2. Compile l'addon natif, le renderer et le processus principal.
3. Lance `electron-builder --win --publish never` (installeur, `latest.yml`,
   blockmap) : electron-builder ne touche pas à GitHub.
4. Vérifie les fichiers produits.
5. **Publie la release lui-même** :
   - supprime les releases existantes portant déjà ce tag (relance d'un run) ;
   - crée la release stable avec les notes de version (commits depuis le tag
     précédent) ;
   - envoie l'exe, `latest.yml` et le blockmap avec `gh release upload
--clobber` ;
   - vérifie via l'API que les trois assets sont bien présents.

Publier via `gh` plutôt que via le publisher d'electron-builder évite les
releases en double : electron-builder pouvait créer deux releases pour un même
tag en uploadant l'exe et le blockmap en parallèle.

## Vérifier le parcours de mise à jour

1. Lancer la version installée précédente (ex. 0.1.0).
2. Attendre le contrôle automatique au démarrage (4 s) ou ouvrir
   **Réglages → À propos → Vérifier les mises à jour**.
3. La modale affiche la nouvelle version et les notes de version.
4. Cliquer **Mettre à jour** : la progression s'affiche.
5. Cliquer **Redémarrer et installer** : l'app se ferme, l'installateur
   s'exécute, puis l'app redémarre dans la nouvelle version.
6. Vérifier la version dans **Réglages → À propos**.

## Publication locale de secours

À utiliser si GitHub Actions est indisponible. Le token reste dans ton shell,
jamais dans le dépôt.

```powershell
$env:GH_TOKEN = "github_pat_..."          # fine-grained, Contents: write
$env:LINER_FORCE_LOCAL_RENDERER = "1"
pnpm native:build
pnpm exec tsc -b
pnpm exec vite build
pnpm exec electron-builder --win --publish always
Remove-Item Env:GH_TOKEN
```

`--publish always` publie l'exe, `latest.yml` et le blockmap. Sans
`--publish always`, rien n'est envoyé sur GitHub.

Avant de relancer une publication locale pour un tag déjà publié, supprime la
release existante dans l'onglet **Releases** : electron-builder ne sait pas
mettre à jour une release existante et peut créer un doublon.

## Vérifier `app-update.yml`

Après un build, le fichier généré doit pointer vers le bon dépôt :

```powershell
Get-Content "release\win-unpacked\resources\app-update.yml"
```

Attendu :

```yaml
owner: INuxuI
repo: GearMusic
provider: github
updaterCacheDirName: "@gearmusicclient-updater"
```

`updaterCacheDirName` est calculé à partir du nom du paquet. C'est un
identifiant interne, pas un nom visible. L'ancien dossier
`%LOCALAPPDATA%\@linerclient-updater` n'est plus utilisé et peut être supprimé
pour libérer de l'espace.

Si l'owner ou le repo est faux, l'app cherchera les mises à jour au mauvais
endroit.

## OTA et mises à jour d'app

Les builds GitHub sont compilés avec `LINER_FORCE_LOCAL_RENDERER=1`.
Conséquence : ils chargent toujours l'interface incluse dans l'exe et ignorent
les bundles OTA. L'OTA reste actif pour les autres canaux.

Ne publie pas de bundle OTA destiné aux builds GitHub : il ne sera pas chargé.
Si tu veux réactiver l'OTA sur ces builds plus tard, retire la variable et
utilise `minAppVersion` dans le manifeste du bundle.

## Rollback

- **Solution recommandée** : publier une version supérieure avec le correctif
  (ex. 0.1.3). `latest.yml` pointera vers elle.
- **Arrêter les nouvelles propositions** : passer la mauvaise release en
  prerelease ou en brouillon. GitHub `/releases/latest` ignore ces releases.
  Les clients qui ont déjà téléchargé la mauvaise version peuvent encore
  l'installer ; seule une version supérieure corrige réellement le parc.
- **Ne pas supprimer `latest.yml`** de la dernière release sans publier de
  remplacement : les clients en erreur ne pourront plus se mettre à jour.

## Signature Windows

Le build est actuellement non signé. Au premier lancement, SmartScreen peut
afficher « Windows a protégé votre PC ». L'utilisateur clique sur
« Informations complémentaires » puis « Exécuter quand même ».

Pour signer plus tard, sans changer le code :

1. Ajouter `CSC_LINK` (fichier `.pfx` encodé en base64 ou URL) et
   `CSC_KEY_PASSWORD` dans les secrets GitHub.
2. Relancer le workflow.
3. Vérifier que `app-update.yml` contient le `publisherName` attendu.

Un certificat EV réduit immédiatement les avertissements ; un certificat OV
doit construire sa réputation au fil des téléchargements.

## Installation per-user et per-machine

- Par défaut, l'installateur NSIS est **per-user** (pas d'UAC).
- Une installation **per-machine** demande les droits administrateur et
  installe pour tous les utilisateurs.
- Les mises à jour réutilisent le mode et le dossier d'installation existants.
- Ne pas mélanger per-user et per-machine sur la même machine : désinstaller
  avant de changer de mode.

## Dépannage

| Symptôme                              | Cause probable                                                   | Action                                                           |
| ------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| « No published versions on GitHub »   | Aucune release publiée, ou uniquement des brouillons/prereleases | Publier une release stable (`releaseType: release`)              |
| « Cannot find latest.yml »            | Release sans `latest.yml`                                        | Relancer le workflow ; la finalisation garde la release complète |
| « Tag does not match package.json »   | Tag et version différents                                        | Corriger le tag ou `package.json`                                |
| Erreur réseau au démarrage            | Hors ligne ou proxy                                              | L'app log l'erreur sans crash ; réessayer plus tard              |
| La mise à jour n'est pas proposée     | Version installée plus récente                                   | Comportement normal : downgrade bloqué                           |
| Le build CI échoue sur le addon natif | Outils C++ indisponibles                                         | Vérifier `pnpm native:build` sur `windows-latest`                |

## Sécurité

- Ne jamais committer de token, clé ou certificat.
- `.env`, `signer/` et les builds sont ignorés par Git.
- Le dépôt est public : tout le code est visible, mais aucun secret ne doit
  y figurer.
- Si le dépôt devient privé, utiliser un dépôt public dédié aux releases ou un
  proxy qui garde le token côté serveur. Ne jamais embarquer de token dans
  l'app.
