<div align="center">

# GearMusic

**Modern desktop music streaming player with syllable-synced lyrics and reactive dynamic visuals.**

[![Release](https://img.shields.io/github/v/release/INuxuI/GearMusic?style=flat-square&label=release&labelColor=0d0d10&color=7a4dff)](https://github.com/INuxuI/GearMusic/releases/latest) [![Downloads](https://img.shields.io/github/downloads/INuxuI/GearMusic/total?style=flat-square&label=downloads&labelColor=0d0d10&color=4d71ff)](https://github.com/INuxuI/GearMusic/releases) [![Platforms](https://img.shields.io/badge/platforms-Windows-2ec4b6?style=flat-square&labelColor=0d0d10)](https://github.com/INuxuI/GearMusic/releases/latest) [![Discord](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fdiscord.com%2Fapi%2Fv10%2Finvites%2Fgearud%3Fwith_counts%3Dtrue&query=%24.approximate_member_count&suffix=%20members&label=discord&style=flat-square&labelColor=0d0d10&color=5865f2&logo=discord&logoColor=white)](https://discord.gg/gearud) [![License](https://img.shields.io/badge/license-source--available-534dff?style=flat-square&labelColor=0d0d10)](./LICENSE)

[Features](#features) • [Download](#download) • [Community](#community) • [Help](#help) • [License](./LICENSE)

</div>

---

## Features

- **Syllable-synced lyrics** — follow every line and every word in time, in the player and in fullscreen.
- **Reactive visuals** — the fullscreen player reacts to the music and the album art.
- **YouTube Music playback** — search, play and explore the catalog from one desktop app.
- **Playlist imports** — bring your playlists over from Spotify, Apple Music, Deezer, SoundCloud and YouTube.
- **Your library** — import local files, create playlists, like tracks and keep your collection in one place.
- **Listen together** — share a listening session with friends.
- **Desktop integration** — floating overlay, Discord Rich Presence, media keys and touch bar controls.
- **Make it yours** — themes, playback options, shortcuts and 11 languages.
- **Always up to date** — automatic updates delivered through GitHub Releases.

---

## Download

Get the latest Windows installer from [GitHub Releases](https://github.com/INuxuI/GearMusic/releases/latest). The packaged desktop build is Windows-only for now.

> [!NOTE]
> Builds are currently unsigned. Windows SmartScreen may show a warning; only run installers downloaded from this repository.

---

## Community

- [Discord](https://discord.gg/gearud) — chat, support and release announcements.
- [GitHub Discussions](https://github.com/INuxuI/GearMusic/discussions) — questions, ideas and feature requests.
- [GitHub Issues](https://github.com/INuxuI/GearMusic/issues) — bug reports and reproducible problems.

---

## Help

- [FAQ](./docs/FAQ.md) — common questions and fixes.
- [Privacy](./docs/PRIVACY.md) — what the app sends off your device.
- [Storage](./docs/STORAGE.md) — where your data lives and what clearing the cache removes.

## Building from source

Requirements: Node 22, pnpm 12.18.0 and a stable Rust toolchain on Windows.

The `signer/` crate (request signing) is intentionally not published in this
repository. A public checkout therefore cannot build `src-tauri/` until that
crate is present next to `src-tauri/`; CI injects it from the
`SIGNER_ARCHIVE_B64` repository secret. See [RELEASING.md](./docs/RELEASING.md)
for the archive format and the known limits of the embedded signing key.

---
