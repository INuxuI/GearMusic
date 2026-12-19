import type { RoomParticipant } from "./types";

/** Three missed heartbeats (guests send one every 10 s). */
export const LISTENER_TTL_MS = 30_000;
/** Hosts publish state every 2 s; four missed ticks means the room is gone. */
export const HOST_TIMEOUT_MS = 8_000;

export function activeListeners(
  listeners: RoomParticipant[],
  lastSeen: Map<string, number>,
  now: number,
): RoomParticipant[] {
  return listeners.filter((listener) => {
    const seen = lastSeen.get(listener.id);
    return seen !== undefined && now - seen < LISTENER_TTL_MS;
  });
}

export function hostTimedOut(lastStateAt: number | null, now: number): boolean {
  return lastStateAt !== null && now - lastStateAt > HOST_TIMEOUT_MS;
}

/** Adds a participant, or refreshes the name of an existing one. */
export function upsertListener(
  listeners: RoomParticipant[],
  participant: RoomParticipant,
): RoomParticipant[] {
  const index = listeners.findIndex((item) => item.id === participant.id);
  if (index < 0) return [...listeners, participant];
  if (listeners[index].name === participant.name) return listeners;
  return listeners.map((item, position) =>
    position === index ? participant : item,
  );
}
