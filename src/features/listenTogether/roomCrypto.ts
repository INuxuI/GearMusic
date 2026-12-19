const TOPIC_PREFIX = "gearmusic/room/v2/";
const HKDF_SALT = "gearmusic-listen-together-v2";
const ENVELOPE_VERSION = 2;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface RoomCipher {
  key: CryptoKey;
}

export interface HostIdentity {
  publicKey: string;
  privateKey: CryptoKey;
}



function subtle(): SubtleCrypto {
  const value = globalThis.crypto?.subtle;
  if (!value) throw new Error("Web Crypto is unavailable");
  return value;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Room codes are typed by hand: ignore case, dashes and stray spaces. */
export function normalizeRoomCode(code: string): string {
  return code.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function createRoomKey(code: string): Promise<RoomCipher> {
  const normalized = normalizeRoomCode(code);
  if (!normalized) throw new Error("Empty room code");
  const crypto = subtle();
  const material = await crypto.importKey(
    "raw",
    encoder.encode(normalized),
    "HKDF",
    false,
    ["deriveKey"],
  );
  const key = await crypto.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(HKDF_SALT),
      info: encoder.encode(`room-key-v${ENVELOPE_VERSION}`),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { key };
}

/**
 * The broker topic is a hash of the code, never the code itself: a wildcard
 * subscriber cannot recover a 12-character room code from the topic.
 */
export async function roomTopic(code: string): Promise<string> {
  const normalized = normalizeRoomCode(code);
  if (!normalized) throw new Error("Empty room code");
  const digest = await subtle().digest(
    "SHA-256",
    encoder.encode(normalized),
  );
  return `${TOPIC_PREFIX}${toHex(new Uint8Array(digest))}`;
}

export async function createHostIdentity(): Promise<HostIdentity> {
  const crypto = subtle();
  const pair = await crypto.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const spki = await crypto.exportKey("spki", pair.publicKey);
  return {
    publicKey: toBase64(new Uint8Array(spki)),
    privateKey: pair.privateKey,
  };
}

/**
 * Every message is AES-GCM sealed with the room key. Host state is also
 * ECDSA-signed so a guest can verify it came from the host and not from
 * another participant.
 */
export async function sealMessage(
  cipher: RoomCipher,
  message: unknown,
  host?: HostIdentity | null,
): Promise<string> {
  const crypto = subtle();
  const body = JSON.stringify(message);
  const signed = host && (message as { type?: unknown })?.type === "state";

  let signature: string | undefined;
  if (signed) {
    const bytes = await crypto.sign(
      { name: "ECDSA", hash: "SHA-256" },
      host.privateKey,
      encoder.encode(body),
    );
    signature = toBase64(new Uint8Array(bytes));
  }

  const outer = signature
    ? JSON.stringify({ body, hostKey: host!.publicKey, sig: signature })
    : JSON.stringify({ body });
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.encrypt(
    { name: "AES-GCM", iv },
    cipher.key,
    encoder.encode(outer),
  );
  return JSON.stringify({
    v: ENVELOPE_VERSION,
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  });
}

export interface OpenedMessage {
  message: unknown;
  hostKey: string | null;
}

const verifyKeyCache = new Map<string, CryptoKey>();

async function verifyKey(publicKey: string): Promise<CryptoKey> {
  const cached = verifyKeyCache.get(publicKey);
  if (cached) return cached;
  const key = await subtle().importKey(
    "spki",
    fromBase64(publicKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  verifyKeyCache.set(publicKey, key);
  return key;
}

/**
 * Returns null for anything that was not sealed by a room member, or whose
 * host signature is missing/invalid.
 */
export async function openMessage(
  cipher: RoomCipher,
  payload: string,
  trustedHostKey: string | null,
): Promise<OpenedMessage | null> {
  try {
    const envelope = JSON.parse(payload) as {
      v?: unknown;
      iv?: unknown;
      data?: unknown;
    };
    if (
      envelope.v !== ENVELOPE_VERSION ||
      typeof envelope.iv !== "string" ||
      typeof envelope.data !== "string"
    ) {
      return null;
    }

    const crypto = subtle();
    const plain = await crypto.decrypt(
      { name: "AES-GCM", iv: fromBase64(envelope.iv) },
      cipher.key,
      fromBase64(envelope.data),
    );
    const outer = JSON.parse(decoder.decode(plain)) as {
      body?: unknown;
      hostKey?: unknown;
      sig?: unknown;
    };
    if (typeof outer.body !== "string") return null;

    const message = JSON.parse(outer.body) as { type?: unknown };
    if (
      !message ||
      typeof message !== "object" ||
      typeof message.type !== "string"
    ) {
      return null;
    }

    if (message.type !== "state") {
      return { message, hostKey: null };
    }

    if (typeof outer.hostKey !== "string" || typeof outer.sig !== "string") {
      return null;
    }
    if (trustedHostKey && trustedHostKey !== outer.hostKey) return null;

    const valid = await crypto.verify(
      { name: "ECDSA", hash: "SHA-256" },
      await verifyKey(outer.hostKey),
      fromBase64(outer.sig),
      encoder.encode(outer.body),
    );
    if (!valid) return null;

    return { message, hostKey: outer.hostKey };
  } catch {
    return null;
  }
}
