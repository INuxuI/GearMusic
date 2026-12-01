import { useCallback } from "react";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { publishToRoom } from "./roomClient";
import { useListenTogetherStore } from "./store";
import type { RoomActionKind, RoomPermissions } from "./types";

function permissionFor(action: RoomActionKind): keyof RoomPermissions {
  if (action === "togglePlay") return "playPause";
  if (action === "playNext") return "addToQueue";
  return action;
}

/** Which transport actions a guest is currently allowed to use. */
export function useRoomPermissions() {
  const role = useListenTogetherStore((state) => state.role);
  const permissions = useListenTogetherStore((state) => state.permissions);
  const isGuest = role === "guest";
  return {
    isGuest,
    skipNext: !isGuest || permissions.skipNext,
    skipPrevious: !isGuest || permissions.skipPrevious,
    playPause: !isGuest || permissions.playPause,
  };
}

/**
 * Guest transport buttons forward the action to the host when allowed;
 * otherwise (and for the host) the local action runs as usual.
 */
export function useRoomControl() {
  const role = useListenTogetherStore((state) => state.role);
  const code = useListenTogetherStore((state) => state.code);
  const clientId = useListenTogetherStore((state) => state.clientId);
  const permissions = useListenTogetherStore((state) => state.permissions);
  const name = useLocalProfile((state) => state.nickname || "Invité");

  return useCallback(
    (action: RoomActionKind, local: () => void) => {
      if (role === "guest") {
        if (!permissions[permissionFor(action)]) return;
        publishToRoom(code, {
          type: "action",
          from: clientId,
          name,
          action,
        });
        return;
      }
      local();
    },
    [role, code, clientId, permissions, name],
  );
}
