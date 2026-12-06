import { tauriCall } from "./tauriIpc";

/**
 * One-time import of the Electron IndexedDB cache.
 *
 * The React app keeps its track/lyrics cache and the offline audio blobs in
 * IndexedDB, which lives inside the browser profile. Electron and WebView2 use
 * separate profiles, so the Tauri build would start with an empty
 * "Cached songs" page. The Electron profile is exported ahead of time into
 * `<userData>/migration/idb`; this module writes it into the webview database
 * and then removes the dump.
 */
const DB_NAME = "gearmusic_db_v1";
const DB_VERSION = 4;
const META_FLAG = "gearmusic_tauri_idb_meta_v1";
const AUDIO_FLAG = "gearmusic_tauri_idb_audio_v1";
const AUDIO_PROGRESS = "gearmusic_tauri_idb_audio_index_v1";
// Tauri maps custom protocols to http://<scheme>.localhost on Windows and
// <scheme>://localhost elsewhere.
const MIGRATION_BASE =
  typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent)
    ? "http://gm-migration.localhost"
    : "gm-migration://localhost";

interface MigrationAudioRow {
  trackId: string;
  mimeType: string;
  byteSize: number;
  savedAt?: number;
  lastPlayedAt?: number;
  file: string;
}

interface MigrationManifest {
  tracks: unknown[];
  lyrics: unknown[];
  artists: unknown[];
  audio: MigrationAudioRow[];
}

function runningInTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

function createSchema(db: IDBDatabase, transaction: IDBTransaction | null) {
  if (!db.objectStoreNames.contains("tracks")) {
    const store = db.createObjectStore("tracks", { keyPath: "id" });
    store.createIndex("savedAt", "savedAt", { unique: false });
  }
  if (!db.objectStoreNames.contains("audio")) {
    const store = db.createObjectStore("audio", { keyPath: "trackId" });
    store.createIndex("savedAt", "savedAt", { unique: false });
    store.createIndex("byteSize", "byteSize", { unique: false });
    store.createIndex("lastPlayedAt", "lastPlayedAt", { unique: false });
  } else {
    const store = transaction?.objectStore("audio");
    if (store && !store.indexNames.contains("lastPlayedAt")) {
      store.createIndex("lastPlayedAt", "lastPlayedAt", { unique: false });
    }
  }
  if (!db.objectStoreNames.contains("lyrics")) {
    const store = db.createObjectStore("lyrics", { keyPath: "trackId" });
    store.createIndex("lastCheckedAt", "lastCheckedAt", { unique: false });
    store.createIndex("syncLevel", "syncLevel", { unique: false });
  }
  if (!db.objectStoreNames.contains("artists")) {
    const store = db.createObjectStore("artists", { keyPath: "id" });
    store.createIndex("lastCheckedAt", "lastCheckedAt", { unique: false });
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      createSchema(request.result, request.transaction);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeRecords(
  db: IDBDatabase,
  storeName: "tracks" | "lyrics" | "artists" | "audio",
  records: unknown[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const record of records) store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(new Error(`${storeName} import aborted`));
  });
}

async function importAudio(manifest: MigrationManifest): Promise<void> {
  const db = await openDb();
  try {
    const saved = Number(localStorage.getItem(AUDIO_PROGRESS) ?? "0");
    let imported = Number.isFinite(saved) ? saved : 0;
    if (imported < 0 || imported > manifest.audio.length) imported = 0;
    for (let index = imported; index < manifest.audio.length; index += 1) {
      const row = manifest.audio[index];
      const response = await fetch(
        `${MIGRATION_BASE}/blobs/${encodeURIComponent(row.file)}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        console.warn(`[migration] audio ${row.trackId}: HTTP ${response.status}`);
      } else {
        const buffer = await response.arrayBuffer();
        const blob = new Blob([buffer], {
          type: row.mimeType || "application/octet-stream",
        });
        const record: Record<string, unknown> = {
          trackId: row.trackId,
          blob,
          mimeType: row.mimeType,
          byteSize: blob.size,
          savedAt: row.savedAt ?? Date.now(),
        };
        if (row.lastPlayedAt !== undefined) {
          record.lastPlayedAt = row.lastPlayedAt;
        }
        await writeRecords(db, "audio", [record]);
      }
      localStorage.setItem(AUDIO_PROGRESS, String(index + 1));
      if ((index + 1) % 20 === 0 || index + 1 === manifest.audio.length) {
        console.info(
          `[migration] audio cache ${index + 1}/${manifest.audio.length}`,
        );
      }
    }
    localStorage.setItem(AUDIO_FLAG, "1");
    localStorage.removeItem(AUDIO_PROGRESS);
    await tauriCall("migration_idb_finish");
    console.info(
      `[migration] audio cache complete (${manifest.audio.length} tracks)`,
    );
  } finally {
    db.close();
  }
}

export async function migrateIndexedDb(): Promise<void> {
  if (!runningInTauri()) return;

  // Once both halves are imported, there is nothing left to read. Skipping the
  // manifest fetch keeps startup independent from the migration directory.
  if (
    localStorage.getItem(META_FLAG) === "1" &&
    localStorage.getItem(AUDIO_FLAG) === "1"
  ) {
    await tauriCall("migration_idb_finish").catch(() => {});
    return;
  }

  let manifest: MigrationManifest | null = null;
  try {
    const response = await fetch(`${MIGRATION_BASE}/manifest.json`, {
      cache: "no-store",
    });
    if (!response.ok) return;
    manifest = (await response.json()) as MigrationManifest;
  } catch (err) {
    console.warn("[migration] cannot read the IndexedDB dump", err);
    return;
  }
  if (!manifest) return;

  try {
    if (localStorage.getItem(META_FLAG) !== "1") {
      const db = await openDb();
      try {
        await writeRecords(db, "tracks", manifest.tracks);
        await writeRecords(db, "lyrics", manifest.lyrics);
        await writeRecords(db, "artists", manifest.artists);
      } finally {
        db.close();
      }
      localStorage.setItem(META_FLAG, "1");
      console.info(
        `[migration] imported ${manifest.tracks.length} tracks, ${manifest.lyrics.length} lyrics, ${manifest.artists.length} artists`,
      );
    }
  } catch (err) {
    console.warn("[migration] IndexedDB metadata import failed", err);
  }

  if (localStorage.getItem(AUDIO_FLAG) === "1") {
    await tauriCall("migration_idb_finish").catch(() => {});
    return;
  }
  if (manifest.audio.length === 0) {
    localStorage.setItem(AUDIO_FLAG, "1");
    await tauriCall("migration_idb_finish").catch(() => {});
    return;
  }

  // 490 MB of blobs: do not block the first paint, the cache page fills up
  // while the app is already usable.
  void importAudio(manifest).catch((err) => {
    console.warn("[migration] IndexedDB audio import failed", err);
  });
}
