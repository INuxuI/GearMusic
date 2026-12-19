import { describe, expect, it } from "vitest";
import {
  createHostIdentity,
  createRoomKey,
  normalizeRoomCode,
  openMessage,
  roomTopic,
  sealMessage,
} from "./roomCrypto";
import { makeRoomCode } from "./store";

describe("Listen Together room crypto", () => {
  it("normalizes room codes identically for display and transport", () => {
    expect(normalizeRoomCode(" LNR-ABCD-EFGH-JKMN ")).toBe(
      "lnrabcdefghjkmn",
    );
    expect(normalizeRoomCode("lnr abcd efgh jkmn")).toBe("lnrabcdefghjkmn");
  });

  it("creates high-entropy room codes", () => {
    const first = makeRoomCode();
    const second = makeRoomCode();
    expect(first).toMatch(/^LNR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(second).not.toBe(first);
    expect(normalizeRoomCode(first)).toHaveLength(15);
  });

  it("derives a topic that does not reveal the room code", async () => {
    const topic = await roomTopic("LNR-ABCD-EFGH-JKMN");
    expect(topic).toBe(await roomTopic("lnr abcd efgh jkmn"));
    expect(topic).not.toContain("lnrabcdefghjkmn");
    expect(topic.startsWith("gearmusic/room/v2/")).toBe(true);
  });

  it("encrypts and decrypts messages with the room key", async () => {
    const cipher = await createRoomKey("LNR-ABCD-EFGH-JKMN");
    const sealed = await sealMessage(cipher, {
      type: "hello",
      from: "guest",
      name: "Guest",
    });

    const opened = await openMessage(cipher, sealed, null);

    expect(opened?.message).toEqual({
      type: "hello",
      from: "guest",
      name: "Guest",
    });
  });

  it("cannot read a message sealed for another room code", async () => {
    const sealed = await sealMessage(
      await createRoomKey("LNR-ABCD-EFGH-JKMN"),
      { type: "hello", from: "guest", name: "Guest" },
    );

    const opened = await openMessage(
      await createRoomKey("LNR-WXYZ-2345-6789"),
      sealed,
      null,
    );

    expect(opened).toBeNull();
  });

  it("rejects tampered payloads", async () => {
    const cipher = await createRoomKey("LNR-ABCD-EFGH-JKMN");
    const sealed = JSON.parse(
      await sealMessage(cipher, {
        type: "hello",
        from: "guest",
        name: "A",
      }),
    );
    sealed.data = `${sealed.data.slice(0, -2)}AA`;

    expect(await openMessage(cipher, JSON.stringify(sealed), null)).toBeNull();
  });

  it("requires a valid host signature for room state", async () => {
    const cipher = await createRoomKey("LNR-ABCD-EFGH-JKMN");
    const host = await createHostIdentity();
    const state = {
      type: "state",
      from: "host-client",
      hostName: "Host",
      permissions: {},
      listeners: [],
    };

    const unsigned = await sealMessage(cipher, state);
    expect(await openMessage(cipher, unsigned, null)).toBeNull();

    const signed = await sealMessage(cipher, state, host);
    const opened = await openMessage(cipher, signed, null);
    expect(opened?.message).toEqual(state);
    expect(opened?.hostKey).toBe(host.publicKey);

    const pinned = await openMessage(cipher, signed, host.publicKey);
    expect(pinned?.message).toEqual(state);

    const impostor = await createHostIdentity();
    const forged = await sealMessage(cipher, state, impostor);
    expect(await openMessage(cipher, forged, host.publicKey)).toBeNull();
  });

  it("does not require a host signature for guest messages", async () => {
    const cipher = await createRoomKey("LNR-ABCD-EFGH-JKMN");
    const sealed = await sealMessage(cipher, {
      type: "action",
      from: "guest",
      name: "Guest",
      action: "skipNext",
    });

    expect(await openMessage(cipher, sealed, "unrelated-pin")).not.toBeNull();
  });
});
