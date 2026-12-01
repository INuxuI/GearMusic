import type { Track } from "@/shared/types";
import type { RepeatMode } from "@/features/player/store/playerStore";

export type RoomRole = "off" | "host" | "guest";

export interface RoomPermissions {
  skipNext: boolean;
  skipPrevious: boolean;
  playPause: boolean;
  addToQueue: boolean;
  playTrack: boolean;
}

export const DEFAULT_PERMISSIONS: RoomPermissions = {
  skipNext: false,
  skipPrevious: false,
  playPause: false,
  addToQueue: true,
  playTrack: false,
};

export interface RoomParticipant {
  id: string;
  name: string;
}

export interface RoomStateMessage {
  type: "state";
  from: string;
  hostName: string;
  track: Track | null;
  queue: Track[];
  status: string;
  shuffle: boolean;
  repeat: RepeatMode;
  positionMs: number;
  positionAt: number;
  permissions: RoomPermissions;
  listeners: RoomParticipant[];
}

export interface RoomHelloMessage {
  type: "hello";
  from: string;
  name: string;
}

export type RoomActionKind =
  | "skipNext"
  | "skipPrevious"
  | "togglePlay"
  | "addToQueue"
  | "playNext"
  | "playTrack";

export interface RoomActionMessage {
  type: "action";
  from: string;
  name: string;
  action: RoomActionKind;
  track?: Track;
}

export type RoomMessage =
  RoomStateMessage | RoomHelloMessage | RoomActionMessage;
