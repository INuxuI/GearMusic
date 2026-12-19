import { create } from "zustand";
import { randomUuid } from "@/shared/utils/randomId";
import {
  DEFAULT_PERMISSIONS,
  type RoomParticipant,
  type RoomPermissions,
  type RoomRole,
} from "./types";

interface ListenTogetherState {
  role: RoomRole;
  code: string;
  clientId: string;
  name: string;
  permissions: RoomPermissions;
  listeners: RoomParticipant[];
  connected: boolean;
  activity: string | null;
  startHost: (name: string) => string;
  startGuest: (code: string, name: string) => void;
  leave: () => void;
  setPermissions: (patch: Partial<RoomPermissions>) => void;
  setListeners: (listeners: RoomParticipant[]) => void;
  setConnected: (connected: boolean) => void;
  setActivity: (activity: string | null) => void;
}

const clientId = randomUuid().slice(0, 8);

export function makeRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  // 12 characters = 60 bits, enough that the public topic hash cannot be
  // brute-forced offline to recover the room code.
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(
    bytes,
    (byte) => alphabet[byte % alphabet.length],
  );
  const group = (start: number) => chars.slice(start, start + 4).join("");
  return `LNR-${group(0)}-${group(4)}-${group(8)}`;
}

export const useListenTogetherStore = create<ListenTogetherState>((set) => ({
  role: "off",
  code: "",
  clientId,
  name: "",
  permissions: { ...DEFAULT_PERMISSIONS },
  listeners: [],
  connected: false,
  activity: null,
  startHost: (name) => {
    const code = makeRoomCode();
    set({
      role: "host",
      code,
      name,
      permissions: { ...DEFAULT_PERMISSIONS },
      listeners: [],
      connected: false,
      activity: null,
    });
    return code;
  },
  startGuest: (code, name) =>
    set({
      role: "guest",
      code: code.trim().toUpperCase(),
      name,
      permissions: { ...DEFAULT_PERMISSIONS },
      listeners: [],
      connected: false,
      activity: null,
    }),
  leave: () =>
    set({
      role: "off",
      code: "",
      listeners: [],
      connected: false,
      activity: null,
      permissions: { ...DEFAULT_PERMISSIONS },
    }),
  setPermissions: (patch) =>
    set((state) => ({
      permissions: { ...state.permissions, ...patch },
    })),
  setListeners: (listeners) => set({ listeners }),
  setConnected: (connected) => set({ connected }),
  setActivity: (activity) => set({ activity }),
}));

export function getRoomState() {
  return useListenTogetherStore.getState();
}
