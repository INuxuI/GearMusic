import type { MqttClient } from "mqtt";
import {
  createHostIdentity,
  createRoomKey,
  normalizeRoomCode,
  openMessage,
  roomTopic,
  sealMessage,
  type HostIdentity,
  type RoomCipher,
} from "./roomCrypto";
import type { RoomMessage } from "./types";

// Public, no-account MQTT broker over WebSockets. Room messages are encrypted
// and signed in `roomCrypto` before they reach the broker, and the topic is a
// hash of the room code.
const BROKER_URL = "wss://broker.emqx.io:8084/mqtt";

interface RoomSession {
  code: string;
  topic: string;
  cipher: RoomCipher;
  host: HostIdentity | null;
  client: MqttClient;
  publishChain: Promise<void>;
  incomingChain: Promise<void>;
}

let current: RoomSession | null = null;
// Incremented whenever the room changes, so a slow MQTT/crypto setup cannot
// connect to a room the user already left.
let generation = 0;
let mqttModulePromise: Promise<typeof import("mqtt")> | null = null;
let hostIdentity: { code: string; identity: HostIdentity } | null = null;
// Guests pin the host's signing key per room so another participant cannot
// forge room state.
const trustedHostKeys = new Map<string, string>();

function loadMqtt(): Promise<typeof import("mqtt")> {
  if (!mqttModulePromise) {
    mqttModulePromise = import("mqtt").catch((error) => {
      mqttModulePromise = null;
      throw error;
    });
  }
  return mqttModulePromise;
}

async function identityFor(code: string): Promise<HostIdentity> {
  if (hostIdentity?.code === code) return hostIdentity.identity;
  const identity = await createHostIdentity();
  hostIdentity = { code, identity };
  return identity;
}

export function isRoomClientConnected(): boolean {
  return Boolean(current?.client.connected);
}

export function connectToRoom(
  code: string,
  clientId: string,
  onMessage: (message: RoomMessage) => void,
  onConnect?: () => void,
  options: { host?: boolean } = {},
): void {
  const normalized = normalizeRoomCode(code);
  if (!normalized) return;
  if (current && current.code === normalized && current.client.connected) return;

  const id = ++generation;
  current?.client.end(true);
  current = null;

  void Promise.all([
    loadMqtt(),
    createRoomKey(normalized),
    roomTopic(normalized),
    options.host ? identityFor(normalized) : Promise.resolve(null),
  ])
    .then(([{ default: mqtt }, cipher, topic, host]) => {
      if (id !== generation) return;
      const next = mqtt.connect(BROKER_URL, {
        clientId: `gearmusic_${clientId}`,
        clean: true,
        reconnectPeriod: 2000,
        connectTimeout: 8000,
      });
      const session: RoomSession = {
        code: normalized,
        topic,
        cipher,
        host,
        client: next,
        publishChain: Promise.resolve(),
        incomingChain: Promise.resolve(),
      };
      current = session;

      next.on("connect", () => {
        if (id !== generation) return;
        next.subscribe(topic, { qos: 0 }, () => {
          try {
            onConnect?.();
          } catch (error) {
            console.warn("[listenTogether] room connect hook failed", error);
          }
        });
      });

      next.on("message", (_topic, payload) => {
        if (id !== generation) return;
        session.incomingChain = session.incomingChain
          .then(async () => {
            if (id !== generation) return;
            const pinned = trustedHostKeys.get(normalized) ?? null;
            const opened = await openMessage(
              cipher,
              payload.toString(),
              pinned,
            );
            if (!opened || id !== generation) return;
            // Only guests pin a host key; the host never trusts a state from
            // someone else.
            if (opened.hostKey && !pinned && !session.host) {
              trustedHostKeys.set(normalized, opened.hostKey);
            }
            onMessage(opened.message as RoomMessage);
          })
          .catch(() => {});
      });
    })
    .catch((error) => {
      if (id !== generation) return;
      console.warn("[listenTogether] MQTT unavailable", error);
    });
}

export function publishToRoom(code: string, message: RoomMessage): void {
  const session = current;
  if (
    !session ||
    session.code !== normalizeRoomCode(code) ||
    !session.client.connected
  ) {
    return;
  }

  // Chain publications so state/action order survives async encryption.
  session.publishChain = session.publishChain
    .then(async () => {
      if (current !== session || !session.client.connected) return;
      const sealed = await sealMessage(session.cipher, message, session.host);
      if (current !== session || !session.client.connected) return;
      session.client.publish(session.topic, sealed, { qos: 0 });
    })
    .catch((error) => {
      console.warn("[listenTogether] publish failed", error);
    });
}

export function disconnectFromRoom(): void {
  generation += 1;
  current?.client.end(true);
  current = null;
}
