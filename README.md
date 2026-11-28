<div align="center">

# GearMusic

**Modern desktop music streaming player with syllable-synced lyrics and reactive dynamic visuals.**

[![Release workflow](https://img.shields.io/github/actions/workflow/status/INuxuI/GearMusic/release.yml?branch=main&style=flat-square&label=build&labelColor=0d0d10&logo=githubactions&logoColor=white)](https://github.com/INuxuI/GearMusic/actions/workflows/release.yml) [![Release](https://img.shields.io/github/v/release/INuxuI/GearMusic?style=flat-square&label=release&labelColor=0d0d10&color=7a4dff)](https://github.com/INuxuI/GearMusic/releases/latest) [![Downloads](https://img.shields.io/github/downloads/INuxuI/GearMusic/total?style=flat-square&label=downloads&labelColor=0d0d10&color=4d71ff)](https://github.com/INuxuI/GearMusic/releases) [![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-2ec4b6?style=flat-square&labelColor=0d0d10)](https://github.com/INuxuI/GearMusic/releases/latest) [![Discussions](https://img.shields.io/github/discussions/INuxuI/GearMusic?style=flat-square&label=discussions&labelColor=0d0d10&color=3ddc97)](https://github.com/INuxuI/GearMusic/discussions) [![Discord](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fdiscord.com%2Fapi%2Fv10%2Finvites%2Fliner%3Fwith_counts%3Dtrue&query=%24.approximate_member_count&suffix=%20members&label=discord&style=flat-square&labelColor=0d0d10&color=5865f2&logo=discord&logoColor=white)](https://discord.gg/liner) [![License](https://img.shields.io/badge/license-source--available-534dff?style=flat-square&labelColor=0d0d10)](./LICENSE)

[Preview](#preview) • [Architecture](#architecture) • [Getting Started](#getting-started) • [Building](#building) • [Docs](#docs) • [Contributing](#contributing) • [License](#license)

<br/>

<img src="./.github/assets/album.png" alt="GearMusic Album Page" width="100%" />

</div>

---

## Preview

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="./.github/assets/library.png" alt="GearMusic Library" />
        <br/>
        <sub><b>Library</b></sub>
      </td>
      <td align="center" width="50%">
        <img src="./.github/assets/lyrics.png" alt="GearMusic Fullscreen Lyrics" />
        <br/>
        <sub><b>Fullscreen lyrics</b></sub>
      </td>
    </tr>
  </table>
</div>

---

> [!NOTE]
> GearMusic connects to the official GearMusic API backend for music catalog, streaming playback, and synchronized lyrics.

---

## Architecture

The renderer follows [Feature-Sliced Design](https://feature-sliced.design): imports only point down the layers (`app` → `widgets` → `features` → `entities` → `shared`).

```
GearMusic/
├── electron/
│   ├── main.ts              # Main process: windows, IPC, updates, deep links
│   ├── preload.ts           # Context bridge between the renderer and the main process
│   ├── local-tracks/        # Imported audio files and their local file protocol
│   ├── youtube/             # Helpers for the YouTube playback fallback
│   ├── overlay.ts           # Floating overlay player window
│   ├── discord.ts           # Discord Rich Presence
│   ├── crypto.ts            # In-memory WebAssembly request signer
│   └── signer.ts            # Embedded WebAssembly binary
├── native/                  # Windows snap preview add-on
├── src/
│   ├── app/                 # App shell, routes, providers, global styles
│   ├── widgets/             # Screen blocks: sidebar, header, player bar, fullscreen player, modals
│   ├── features/            # player, lyrics, library, search, collection, settings, overlay, …
│   ├── entities/            # track, playlist, artist, user
│   ├── shared/              # API client, storage, UI kit, contracts, utilities
│   ├── languages/           # Translations for 11 languages
│   └── main.tsx             # Vite entry point
├── docs/                    # Design, storage, privacy, translations, FAQ
├── package.json
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- **Node.js** `v22+` and **pnpm** `v12+`
- Windows 10/11, macOS or Linux

---

### Setup

```bash
git clone https://github.com/INuxuI/GearMusic.git
cd GearMusic
pnpm install
```

---

### Running in Development

```bash
# Electron app with Vite hot reload
pnpm dev
```

---

## Testing

```bash
# Tests only
pnpm test

# Everything CI runs on a pull request: lint, format check, types, build, tests
pnpm check
```

---

## Building

```bash
# Linux (AppImage & .deb)
pnpm electron:build:linux

# Windows (.exe installer)
pnpm electron:build:win

# macOS (.dmg & .zip, for both Intel and Apple Silicon)
pnpm electron:build:mac
```

The macOS build produces `x64` (Intel) and `arm64` (Apple Silicon) packages. To build only one, add `--arm64` or `--x64`. Packages are placed in the `release/` directory.

---

## Docs

- [Design guidelines](./docs/DESIGN.md): tokens, glass surfaces, motion and building blocks
- [Storage](./docs/STORAGE.md): where data lives on your device and what "Clear cache" removes
- [Privacy](./docs/PRIVACY.md): everything the app sends off your device
- [Translations](./docs/I18N.md): adding strings, plurals and languages
- [Releasing](./docs/RELEASING.md): GitHub Releases, CI workflow and rollback
- [FAQ](./docs/FAQ.md): answers to the most common problems

---

## Contributing

Bug fixes, small features, translations and docs fixes are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you open a pull request, and report bugs with the [issue forms](https://github.com/INuxuI/GearMusic/issues/new/choose). Questions and ideas go to [Discussions](https://github.com/INuxuI/GearMusic/discussions), security issues to [SECURITY.md](./SECURITY.md). The [license](./LICENSE) limits what a fork is allowed to do.

---

## Special Thanks

- [`@braccato/core`](https://github.com/better-lyrics/braccato) & `@braccato/parsers` — Synced lyrics components and format parsers.
- [Kawarp](https://github.com/better-lyrics/kawarp) — WebGL background shader the fullscreen background is based on.
- [Solar Icons](https://solar-icons.com) & [MingCute Icons](https://www.mingcute.com) — Icon collections.

---

## License

GearMusic is distributed under the **Liner Source-Available & Non-Commercial Contribution License** (the license keeps its original name).

- **Allowed**: Personal non-commercial usage, local builds, and upstream contributions.
- **Prohibited**: Commercial distribution, public competing forks, extracting core algorithms for third-party products, or running any build (a private one included) against servers other than the official GearMusic services.

See [LICENSE](./LICENSE) for details.
