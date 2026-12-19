import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { shim, create } = vi.hoisted(() => ({
  shim: {
    eval: undefined as
      | ((
          data: { output: string },
          env: Record<string, string | undefined>,
        ) => Promise<unknown>)
      | undefined,
  },
  create: vi.fn(),
}));

vi.mock("youtubei.js/web", () => ({
  Platform: { shim },
  Innertube: { create },
}));

vi.mock("../session/visitorSession", () => ({
  getClientVisitorData: async () => "visitor",
}));

import { getWebPlayer, resetWebRemixSession } from "./webRemixAudio";

describe("web remix player evaluation", () => {
  beforeEach(() => {
    resetWebRemixSession();
    shim.eval = undefined;
    create.mockResolvedValue({ session: { player: {} } });
  });

  afterEach(() => {
    delete (window as unknown as { gearmusicElectron?: unknown }).gearmusicElectron;
    vi.clearAllMocks();
  });

  it("delegates player evaluation to the desktop worker bridge", async () => {
    const evalBridge = vi.fn(
      async (
        _output: string,
        n: string,
        sp: string,
        sig: string,
      ): Promise<{ sig?: string; n?: string }> => {
        expect([n, sp, sig]).toEqual(["N", "SP", "SIG"]);
        return { sig: "newsig", n: "newn" };
      },
    );
    (window as unknown as { gearmusicElectron: unknown }).gearmusicElectron = {
      youtubeEvalPlayer: evalBridge,
    };

    await getWebPlayer();
    await expect(
      shim.eval!(
        { output: "function process(){}" },
        { n: "N", sp: "SP", sig: "SIG" },
      ),
    ).resolves.toEqual({ sig: "newsig", n: "newn" });
    expect(evalBridge).toHaveBeenCalledWith(
      "function process(){}",
      "N",
      "SP",
      "SIG",
    );
  });

  it("refuses to evaluate in the renderer when the bridge is missing", async () => {
    await getWebPlayer();
    await expect(
      shim.eval!({ output: "function process(){}" }, { n: "N" }),
    ).rejects.toThrow(/desktop app/i);
  });
});
