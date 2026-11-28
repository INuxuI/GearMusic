import mqtt, { type MqttClient } from "mqtt";
import type { RoomMessage } from "./types";

// Public, no-account MQTT broker over WebSockets. Room codes are random and
// messages are never retained, so nothing persists on the broker.
const BROKER_URL = "wss://broker.emqx.io:8084/mqtt";
const ROOM_PREFIX = "liner/room/";

let client: MqttClient | null = null;
let currentTopic = "";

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
): MqttClient {
  const topic = roomTopic(code);
  if (client && currentTopic === topic && client.connected) return client;

  client?.end(true);
  currentTopic = topic;
  client = mqtt.connect(BROKER_URL, {
    clientId: `liner_${clientId}`,
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 8000,
  });

  client.on("connect", () => {
    client?.subscribe(topic, { qos: 0 }, () => {});
  });

  client.on("message", (_topic, payload) => {
    try {
      const message = JSON.parse(payload.toString()) as RoomMessage;
      if (message && typeof message.type === "string") onMessage(message);
    } catch {}
  });

  return client;
}

export function publishToRoom(code: string, message: RoomMessage): void {
  if (!client?.connected || roomTopic(code) !== currentTopic) return;
  client.publish(currentTopic, JSON.stringify(message), { qos: 0 });
}

export function disconnectFromRoom(): void {
  client?.end(true);
  client = null;
  currentTopic = "";
}
