import { useEffect, useRef } from "react";
import {
  usePlayerStore,
  playerEngine,
  playerRuntime,
  setRoomSyncPlayback,
} from "@/features/player";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { connectToRoom, disconnectFromRoom, publishToRoom } from "./roomClient";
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
  const lastHostQueue = useRef("");

  // Windows taskbar thumbnail controls must reflect guest permissions.
  useEffect(() => {
    const bridge = window.linerElectron;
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
      lastHostQueue.current = "";
      disconnectFromRoom();
      return;
    }

    const room = getRoomState();
    const clientId = room.clientId;

    connectToRoom(code, clientId, async (message) => {
      const current = getRoomState();
      if (current.role === "off" || current.code !== code) return;

      if (message.type === "hello") {
        if (message.from === clientId) return;
        if (current.role === "host") {
          const exists = current.listeners.some((l) => l.id === message.from);
          if (!exists)
            current.setListeners([
              ...current.listeners,
              { id: message.from, name: message.name || "Invité" },
            ]);
        }
        return;
      }

      if (message.type === "state") {
        if (current.role !== "guest" || message.from === clientId) return;
        applying.current = true;

        try {
          const hostTrackId = message.track?.id ?? null;
          // Only load when the HOST changes track. Comparing with the local
          // track caused a reload every 2 s on canonicalised / versioned IDs.
          if (message.track && hostTrackId !== lastHostTrackId.current) {
            lastHostTrackId.current = hostTrackId;
            setRoomSyncPlayback(true);
            try {
              await playerEngine.playTrack(
                message.track,
                [message.track],
                "Listen together",
                message.track.coverUrl,
              );
            } finally {
              setRoomSyncPlayback(false);
            }
          }

          const now = usePlayerStore.getState();

          // Mirror the host's queue exactly (including a cleared queue).
          if (Array.isArray(message.queue)) {
            const queueIds = message.queue.map((t) => t.id).join("|");
            if (queueIds !== lastHostQueue.current) {
              lastHostQueue.current = queueIds;
              now.setQueue(message.queue);
              const currentId = usePlayerStore.getState().currentTrack?.id;
              const index = message.queue.findIndex((t) => t.id === currentId);
              usePlayerStore
                .getState()
                .setCurrentTrack(
                  usePlayerStore.getState().currentTrack,
                  index >= 0 ? index : 0,
                );
            }
          }

          if (!message.track || now.status === "loading") return;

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

        current.setPermissions(message.permissions);
        current.setListeners(message.listeners);
        current.setConnected(true);
        current.setActivity(
          message.track ? `Écoute : ${message.track.title}` : null,
        );
        return;
      }

      if (message.type === "action") {
        if (current.role !== "host" || message.from === clientId) return;
        const permissionKey =
          message.action === "togglePlay" ? "playPause" : message.action;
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
        } else if (message.action === "playTrack" && message.track) {
          await playerEngine.playTrack(
            message.track,
            [message.track],
            "Listen together",
            message.track.coverUrl,
          );
        }
      }
    });

    const hello = () =>
      publishToRoom(code, { type: "hello", from: clientId, name });
    hello();
    const helloTimer = window.setTimeout(hello, 800);

    let publishTimer: number | undefined;
    const publishState = () => {
      const current = getRoomState();
      if (current.role !== "host") return;
      const player = usePlayerStore.getState();
      const message: RoomStateMessage = {
        type: "state",
        from: current.clientId,
        hostName: current.name,
        track: player.currentTrack,
        queue: player.queue,
        status: player.status,
        positionMs: player.positionMs,
        positionAt: Date.now(),
        permissions: current.permissions,
        listeners: current.listeners,
      };
      publishToRoom(code, message);
    };

    let unsubscribe: (() => void) | undefined;
    if (role === "host") {
      unsubscribe = usePlayerStore.subscribe(() => {
        if (applying.current) return;
        if (publishTimer) window.clearTimeout(publishTimer);
        publishTimer = window.setTimeout(publishState, 200);
      });
      publishState();
    }

    const interval = window.setInterval(publishState, 2000);
    const markConnected = window.setTimeout(
      () => getRoomState().setConnected(true),
      500,
    );

    return () => {
      window.clearTimeout(helloTimer);
      window.clearTimeout(markConnected);
      window.clearInterval(interval);
      if (publishTimer) window.clearTimeout(publishTimer);
      unsubscribe?.();
      disconnectFromRoom();
    };
  }, [role, code, name]);
}
