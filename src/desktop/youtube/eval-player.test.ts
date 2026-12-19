import { describe, expect, it } from "vitest";
import { evalPlayerScript } from "./eval-player";

describe("evalPlayerScript", () => {
  it("runs the player output with quoted arguments and returns its result", () => {
    const output = `function process(n, sp, s) { return { n: n + "!", sig: s + ":" + sp }; }`;
    expect(evalPlayerScript(output, { n: 'a"b', sp: "x", sig: "y" })).toEqual({
      n: 'a"b!',
      sig: "y:x",
    });
  });

  it("defaults missing arguments to empty strings", () => {
    const output = `function process(n, sp, s) { return { n, sig: s, sp }; }`;
    expect(evalPlayerScript(output, {})).toEqual({ n: "", sig: "", sp: "" });
  });
});
