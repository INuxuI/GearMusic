# Storage

Where GearMusic keeps data on the device, what "Clear cache" removes, and where new
data should go.

All paths below are under GearMusic's data folder. On Windows, the only platform
with a packaged desktop build today, that folder is `%APPDATA%\GearMusic` for
both the Tauri app and the previous Electron build.

| OS      | Data folder                                                 |
| ------- | ----------------------------------------------------------- |
| Windows | `%APPDATA%\GearMusic`                                       |
| Linux   | `~/.config/GearMusic` (legacy Electron)                     |
| macOS   | `~/Library/Application Support/GearMusic` (legacy Electron) |

On first launch, the Tauri app reuses the existing `%APPDATA%\GearMusic` profile
left by Electron 0.1.4. That build had already moved the older
`%APPDATA%\@liner\client` and `%APPDATA%\Liner` folders into it. Close the old
app before launching the new one so the files are not locked.

## IndexedDB: `gearmusic_db_v1`

`src/shared/storage/gearmusicDb.ts`, schema version 4. Each store has a small in-memory map
in front of it.

| Store     | Key       | Holds                                                 | Memory cap |
| --------- | --------- | ----------------------------------------------------- | ---------- |
| `audio`   | `trackId` | Downloaded audio blobs with size and last-played time | 3 records  |
| `tracks`  | `id`      | Track metadata saved next to cached audio             | 500        |
| `lyrics`  | `trackId` | Lyrics and the providers that had them                | 100        |
| `artists` | `id`      | Cached artist pages                                   | 100        |

The audio cache is limited to 3 GB by default (`gearmusic_audio_cache_limit_bytes`, minimum
250 MB, changed in Settings → Cache & Storage). Over the limit, the least recently
played tracks are evicted (`src/shared/storage/audioCache.ts`).

## Files managed by the desktop backend

| Path                               | Holds                                                      | Code                            |
| ---------------------------------- | ---------------------------------------------------------- | ------------------------------- |
| `auth/session.json`                | GearMusic session, encrypted like Chromium's `safeStorage` | `src-tauri/src/auth_session.rs` |
| `auth/youtube-session.json`        | YouTube account tokens, encrypted the same way             | `src-tauri/src/auth_session.rs` |
| `auth/apple-music-session.json`    | Apple Music session                                        | `src-tauri/src/apple_music.rs`  |
| `auth/spotify-session.json`        | Spotify session                                            | `src-tauri/src/spotify.rs`      |
| `local-tracks/library.json`        | Index of imported audio files                              | `src-tauri/src/local_tracks.rs` |
| `local-tracks/audio/<hash>.<ext>`  | Copies of imported audio files                             | same                            |
| `local-tracks/covers/<hash>.<ext>` | Artwork taken from their tags                              | same                            |

Imported files are copies, so the originals can be moved or deleted. They are served to
the renderer through the `gearmusic-local://audio/<hash>` and `gearmusic-local://cover/<hash>`
protocol (`src-tauri/src/protocol.rs`), never through IndexedDB.

## localStorage

Settings and small state, as zustand `persist` stores or plain keys.

| Key                                                                                   | Holds                                                                                                    |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `gearmusic_player_session_v2`                                                         | Repeat, shuffle, volume and player settings; the queue and position only when "resume" is the start mode |
| `gearmusic_lyrics_session_v1`                                                         | Lyrics view settings                                                                                     |
| `gearmusic_customization_v1`                                                          | Appearance settings                                                                                      |
| `gearmusic_shortcuts_settings_v1`                                                     | Keyboard shortcuts                                                                                       |
| `gearmusic_overlay_settings_v1`                                                       | Overlay settings                                                                                         |
| `gearmusic_discord_settings_v1`                                                       | Discord Rich Presence settings                                                                           |
| `gearmusic_youtube_preferences`                                                       | YouTube playback and sync settings                                                                       |
| `gearmusic_youtube_page_id`                                                           | The brand channel picked for the YouTube account                                                         |
| `gearmusic_search_history`                                                            | Recent searches                                                                                          |
| `gearmusic_library_view_mode`                                                         | Grid or list in the library                                                                              |
| `gearmusic_locale`, `theme`                                                           | Language and theme                                                                                       |
| `gearmusic_lyrics_*`, `gearmusic:artist:*`, `gearmusic:search:*`, `gearmusic:query:*` | Small caches                                                                                             |

`gearmusic_auth_session` and `gearmusic_youtube_tv_session` are legacy keys. They are moved
into the encrypted files above on first launch and then removed.

## Other Chromium storage

- **CacheStorage** and the service worker folder hold cover images.
- **HTTP cache** (`Cache`, `Code Cache`) is Chromium's own.
- In-memory only: `queryCache` (album and playlist pages, stale after 5 minutes,
  dropped after 30) and the lyrics LRU.

## What "Clear cache" removes

`clearStorageCategories` in `src/shared/utils/cacheManager.ts`, with the native
`clear_cache` command in `src-tauri/src/lib.rs`.

| Category | Removes                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Audio    | `audio` and `tracks` stores, then **every** `*.indexeddb.blob` folder and `blob_storage`; with all categories selected, the whole IndexedDB |
| Covers   | CacheStorage and the service worker folder                                                                                                  |
| Lyrics   | `lyrics` store, `gearmusic_lyrics_*` keys and the lyrics session                                                                            |
| Metadata | `artists` store, `queryCache`, search caches and search history                                                                             |
| Any      | Chromium's HTTP cache                                                                                                                       |

Never removed: the sign-in sessions, `gearmusic_locale`, `theme`, settings stores and
`local-tracks/`.

## Where to put new data

- **Can be downloaded again** (audio, covers, lyrics, catalog pages): IndexedDB or
  CacheStorage, inside a "Clear cache" category, with a size limit.
- **Settings**: a zustand `persist` store with a versioned key (`gearmusic_<name>_v1`).
  Bump the version or add a `migrate` when the shape changes.
- **Secrets** (tokens, sessions): the native backend, encrypted in the Chromium
  `safeStorage` format (`src-tauri/src/safe_storage.rs`). Never in localStorage.
- **Data the user cannot get back** (their own files, anything they created offline):
  files under the data folder, owned by the native backend. Do not store it as IndexedDB blobs:
  clearing the audio cache deletes the blob folders of every IndexedDB database.
- Covers and audio shown to the renderer need a stable URL that survives a restart.
  `blob:` URLs die with the page, so do not persist them.
