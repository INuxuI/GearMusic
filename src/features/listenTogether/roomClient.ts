import type { MqttClient } from "mqtt";
import type { RoomMessage } from "./types";

// Public, no-account MQTT broker over WebSockets. Room codes are random and
// messages are never retained, so nothing persists on the broker.
const BROKER_URL = "wss://broker.emqx.io:8084/mqtt";
const ROOM_PREFIX = "gearmusic/room/";

let client: MqttClient | null = null;
let currentTopic = "";
// Incremented whenever the room changes, so a slow MQTT import cannot connect
// to a room the user already left.
let generation = 0;
let mqttModulePromise: Promise<typeof import("mqtt")> | null = null;

function loadMqtt(): Promise<typeof import("mqtt")> {
  if (!mqttModulePromise) {
    mqttModulePromise = import("mqtt").catch((error) => {
      mqttModulePromise = null;
      throw error;
    });
  }
  return mqttModulePromise;
}

export function roomTopic(code: string): string {
  return `${ROOM_PREFIX}${code.toLowerCase().replace(/[^a-z0-9]/g, "")}/v1`;
}

export function isRoomClientConnected(): boolean {
  return Boolean(client?.connected);
}

export function connectToRoom(
  code: string,
  clientId: string,
  onMessage: (message: RoomMessage) => void,
  onConnect?: () => void,
): void {
  const topic = roomTopic(code);
  if (client && currentTopic === topic && client.connected) return;

  const id = ++generation;
  currentTopic = topic;
  client?.end(true);
  client = null;

  // MQTT is only needed inside a listening room. Importing it lazily keeps
  // ~320 KB of client code out of the normal startup path.
  void loadMqtt()
    .then(({ default: mqtt }) => {
      if (id !== generation) return;
      const next = mqtt.connect(BROKER_URL, {
        clientId: `gearmusic_${clientId}`,
        clean: true,
        reconnectPeriod: 2000,
        connectTimeout: 8000,
      });
      client = next;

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
        try {
          const message = JSON.parse(payload.toString()) as RoomMessage;
          if (message && typeof message.type === "string") onMessage(message);
        } catch {}
      });
    })
    .catch((error) => {
      if (id !== generation) return;
      console.warn("[listenTogether] MQTT unavailable", error);
    });
}

export function publishToRoom(code: string, message: RoomMessage): void {
  if (!client?.connected || roomTopic(code) !== currentTopic) return;
  client.publish(currentTopic, JSON.stringify(message), { qos: 0 });
}

export function disconnectFromRoom(): void {
  generation += 1;
  client?.end(true);
  client = null;
  currentTopic = "";
}
