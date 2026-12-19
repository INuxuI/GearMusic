import { useEffect, useRef } from "react";
import {
  playerEngine,
  setRoomSyncPlayback,
} from "@/features/player/engine/playerEngine";
import { playerRuntime } from "@/features/player/engine/playerRuntime";
import { usePlayerStore } from "@/features/player/store/playerStore";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { connectToRoom, disconnectFromRoom, publishToRoom } from "./roomClient";
import { activeListeners, hostTimedOut, upsertListener } from "./presence";
import { getRoomState, useListenTogetherStore } from "./store";
import type { RoomStateMessage } from "./types";

/** Keeps the local player in sync with the room (host publishes, guests follow). */
export function useRoomSync(): void {
  const role = useListenTogetherStore((state) => state.role);
  const code = useListenTogetherStore((state) => state.code);
  const name = useLocalProfile((state) => state.nickname || "Invité");
  const permissions = useListenTogetherStore((state) => state.permissions);
  const applying = useRef(false);
  const lastHostTrackId = useRef<string | null>(null);
  const listenerSeen = useRef(new Map<string, number>());
  const listenerSeenCode = useRef("");

  // Windows taskbar thumbnail controls must reflect guest permissions.
  useEffect(() => {
    const bridge = window.gearmusicElectron;
    if (!bridge?.setRoomControls) return;
    // null = host/normal; any object tells the main process to hide them.
    bridge.setRoomControls(
      role === "guest"
        ? {
            prev: permissions.skipPrevious,
            togglePlay: permissions.playPause,
            next: permissions.skipNext,
          }
        : null,
    );
    playerRuntime?.setRoomMediaControls(role !== "guest");
  }, [role, permissions]);

  useEffect(() => {
    if (role === "off" || !code) {
      lastHostTrackId.current = null;
      disconnectFromRoom();
      return;
    }

    const room = getRoomState();
    const clientId = room.clientId;
    if (listenerSeenCode.current !== code) {
      listenerSeen.current = new Map();
      listenerSeenCode.current = code;
    }

    const hello = () =>
      publishToRoom(code, { type: "hello", from: clientId, name });
    let lastHostStateAt: number | null = null;

    connectToRoom(code, clientId, async (message) => {
      const current = getRoomState();
      if (current.role === "off" || current.code !== code) return;

      if (message.type === "hello") {
        if (message.from === clientId) return;
        if (current.role === "host") {
          listenerSeen.current.set(message.from, Date.now());
          const listenerName =
            typeof message.name === "string" && message.name.trim()
              ? message.name.trim()
              : "Invité";
          const next = upsertListener(current.listeners, {
            id: message.from,
            name: listenerName,
          });
          if (next !== current.listeners) current.setListeners(next);
        }
        return;
      }

      if (message.type === "state") {
        if (current.role !== "guest" || message.from === clientId) return;
        lastHostStateAt = Date.now();
        applying.current = true;
        const hostTrack =
          message.track && typeof message.track.id === "string"
            ? message.track
            : null;

        try {
          const hostTrackId = hostTrack?.id ?? null;
          // Only load when the HOST changes track. Comparing with the local
          // track caused a reload every 2 s on canonicalised / versioned IDs.
          if (hostTrackId === null) {
            // An idle host means an idle room: never keep playing a local
            // track that is no longer part of the host queue.
            lastHostTrackId.current = null;
            const local = usePlayerStore.getState();
            if (local.currentTrack || local.queue.length > 0) {
              await playerEngine.stopAndClear();
            }
          } else if (hostTrack && hostTrackId !== lastHostTrackId.current) {
            lastHostTrackId.current = hostTrackId;
            setRoomSyncPlayback(true);
            try {
              await playerEngine.playTrack(
                hostTrack,
                [hostTrack],
                "Listen together",
                hostTrack.coverUrl,
              );
            } finally {
              setRoomSyncPlayback(false);
            }
          }

          // Mirror the host's queue exactly (including a cleared queue).
          // Compare with the guest's CURRENT queue, not with the last host
          // snapshot: a local edit, an auto-added radio track or a dropped
          // message then heals on the very next state tick.
          if (Array.isArray(message.queue)) {
            const localQueue = usePlayerStore.getState().queue;
            const inSync =
              localQueue.length === message.queue.length &&
              localQueue.every(
                (track, index) => track.id === message.queue[index].id,
              );
            if (!inSync) usePlayerStore.getState().setQueue(message.queue);
          }

          const now = usePlayerStore.getState();
          // Older hosts do not send the playback modes: only follow them
          // when present so mixed app versions still work.
          if (
            typeof message.shuffle === "boolean" &&
            now.shuffle !== message.shuffle
          ) {
            now.setShuffle(message.shuffle);
          }
          if (
            (message.repeat === "off" ||
              message.repeat === "all" ||
              message.repeat === "one") &&
            now.repeat !== message.repeat
          ) {
            now.setRepeat(message.repeat);
          }

          // Keep the highlighted row aligned with the host's queue without
          // forcing a reload when the guest already has the right track.
          if (hostTrack) {
            const anchorId = now.currentTrack?.id ?? hostTrack.id;
            const index = now.queue.findIndex((track) => track.id === anchorId);
            if (index >= 0 && index !== now.currentIndex) {
              now.setCurrentTrack(now.currentTrack, index);
            }
          }

          if (!hostTrack || now.status === "loading") return;

          const rate = now.playbackRate > 0 ? now.playbackRate : 1;
          const target =
            typeof message.positionMs === "number"
              ? message.positionMs +
                Math.max(0, Date.now() - (message.positionAt || Date.now())) *
                  rate
              : null;
          if (target !== null && Math.abs(target - now.positionMs) > 6000) {
            playerEngine.seek(target);
          }

          const hostPlaying = message.status === "playing";
          const localDecided =
            now.status === "playing" || now.status === "paused";
          if (
            (message.status === "playing" || message.status === "paused") &&
            localDecided &&
            (now.status === "playing") !== hostPlaying
          ) {
            void playerEngine.togglePlayPause();
          }
        } finally {
          applying.current = false;
        }

        if (message.permissions && typeof message.permissions === "object") {
          current.setPermissions(message.permissions);
        }
        if (Array.isArray(message.listeners)) {
          current.setListeners(message.listeners);
        }
        current.setConnected(true);
        current.setActivity(hostTrack ? `Écoute : ${hostTrack.title}` : null);
        return;
      }

      if (message.type === "action") {
        if (current.role !== "host" || message.from === clientId) return;
        // Room membership is the trust boundary: actions from an id that
        // never announced itself are ignored.
        if (!current.listeners.some((l) => l.id === message.from)) return;
        const permissionKey =
          message.action === "togglePlay"
            ? "playPause"
            : message.action === "playNext"
              ? "addToQueue"
              : message.action;
        const allowed = current.permissions[permissionKey];
        if (!allowed) {
          current.setActivity(`${message.name} n'a pas la permission`);
          return;
        }
        current.setActivity(`${message.name} : ${message.action}`);
        if (message.action === "skipNext") void playerEngine.skipNext();
        else if (message.action === "skipPrevious")
          void playerEngine.skipPrevious();
        else if (message.action === "togglePlay")
          void playerEngine.togglePlayPause();
        else if (message.action === "addToQueue" && message.track) {
          const state = usePlayerStore.getState();
          state.setQueue([...state.queue, message.track]);
        } else if (message.action === "playNext" && message.track) {
          playerEngine.playNext(message.track);
        } else if (message.action === "playTrack" && message.track) {
          // Play inside the host queue instead of replacing it: a guest
          // request must never wipe the queue everyone is listening to.
          const state = usePlayerStore.getState();
          const index = state.queue.findIndex(
            (track) => track.id === message.track?.id,
          );
          const queue =
            index >= 0 ? state.queue : [...state.queue, message.track];
          const queueIndex = index >= 0 ? index : queue.length - 1;
          await playerEngine.playTrack(
            queue[queueIndex],
            queue,
            "Listen together",
            queue[queueIndex].coverUrl,
            queueIndex,
            true,
          );
        }
      }
    }, hello, { host: role === "host" });

    hello();
    const helloTimer = window.setTimeout(hello, 800);
    const helloInterval =
      role === "guest" ? window.setInterval(hello, 10_000) : undefined;

    let publishTimer: number | undefined;
    const publishState = () => {
      const current = getRoomState();
      if (current.role !== "host") return;
      const player = usePlayerStore.getState();
      const listeners = activeListeners(
        current.listeners,
        listenerSeen.current,
        Date.now(),
      );
      if (listeners.length !== current.listeners.length) {
        current.setListeners(listeners);
      }
      const message: RoomStateMessage = {
        type: "state",
        from: current.clientId,
        hostName: current.name,
        track: player.currentTrack,
        queue: player.queue,
        status: player.status,
        shuffle: player.shuffle,
        repeat: player.repeat,
        positionMs: player.positionMs,
        positionAt: Date.now(),
        permissions: current.permissions,
        listeners,
      };
      publishToRoom(code, message);
    };

    let unsubscribe: (() => void) | undefined;
    if (role === "host") {
      unsubscribe = usePlayerStore.subscribe((state, previous) => {
        if (applying.current) return;
        // Position-only ticks are covered by the 2 s heartbeat. Publishing
        // the whole queue four times a second floods the broker, so only
        // queue/track/mode changes and real seeks are sent immediately.
        const changed =
          state.queue !== previous.queue ||
          state.currentTrack !== previous.currentTrack ||
          state.status !== previous.status ||
          state.shuffle !== previous.shuffle ||
          state.repeat !== previous.repeat ||
          Math.abs(state.positionMs - previous.positionMs) > 5_000;
        if (!changed) return;
        if (publishTimer) window.clearTimeout(publishTimer);
        publishTimer = window.setTimeout(publishState, 150);
      });
      publishState();
    }

    const checkHost = () => {
      if (!hostTimedOut(lastHostStateAt, Date.now())) return;
      // The host left or crashed: do not keep playing as if the room were
      // alive. A returning host resends its state and resyncs everything.
      lastHostStateAt = null;
      lastHostTrackId.current = null;
      const current = getRoomState();
      current.setConnected(false);
      current.setActivity(null);
      const local = usePlayerStore.getState();
      if (local.currentTrack || local.queue.length > 0) {
        void playerEngine.stopAndClear();
      }
    };

    const interval = window.setInterval(
      role === "guest" ? checkHost : publishState,
      2000,
    );
    const markConnected =
      role === "host"
        ? window.setTimeout(() => getRoomState().setConnected(true), 500)
        : undefined;

    return () => {
      window.clearTimeout(helloTimer);
      if (helloInterval !== undefined) window.clearInterval(helloInterval);
      window.clearTimeout(markConnected);
      window.clearInterval(interval);
      if (publishTimer) window.clearTimeout(publishTimer);
      unsubscribe?.();
      disconnectFromRoom();
    };
  }, [role, code, name]);
}
