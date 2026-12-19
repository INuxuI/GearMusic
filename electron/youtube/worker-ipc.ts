import { handleTrusted } from "../ipc-guard.js";
import type { PoTokenService } from "./potoken.js";

const IDENTIFIER = /^[\w=-]{1,128}$/;
const PLAYER_ID = /^[\w-]{4,32}$/;
const N_VALUE = /^[\w-]{1,64}$/;
const MAX_N_VALUES = 32;
const TV_SESSION_TIMEOUT_MS = 30_000;
const SOLVE_TIMEOUT_MS = 45_000;
const EVAL_TIMEOUT_MS = 30_000;

function readEvalRequest(payload: unknown): {
  output: string;
  n: string;
  sp: string;
  sig: string;
} {
  if (!payload || typeof payload !== "object") throw new Error("invalid request");
  const { output, n, sp, sig } = payload as Record<string, unknown>;
  if (typeof output !== "string" || output.length === 0 || output.length > 8_000_000)
    throw new Error("invalid player output");
  const text = (value: unknown) => {
    if (value === undefined) return "";
    if (typeof value !== "string" || value.length > 4096)
      throw new Error("invalid player argument");
    return value;
  };
  return { output, n: text(n), sp: text(sp), sig: text(sig) };
}

function readSolveRequest(payload: unknown): {
  playerId: string;
  values: string[];
} {
  if (!payload || typeof payload !== "object")
    throw new Error("invalid request");
  const { playerId, values } = payload as Record<string, unknown>;
  if (typeof playerId !== "string" || !PLAYER_ID.test(playerId))
    throw new Error("invalid player id");
  if (
    !Array.isArray(values) ||
    values.length > MAX_N_VALUES ||
    !values.every((value) => typeof value === "string" && N_VALUE.test(value))
  )
    throw new Error("invalid n values");
  return { playerId, values: values as string[] };
}

export function registerYoutubeWorkerIpc(service: PoTokenService): void {
  handleTrusted("potoken:mint", (_event, identifier: unknown) => {
    if (typeof identifier !== "string" || !IDENTIFIER.test(identifier))
      throw new Error("invalid identifier");
    return service.mint(identifier);
  });
  handleTrusted("youtube:tv-session", () =>
    service.getTvSession(TV_SESSION_TIMEOUT_MS),
  );
  handleTrusted("youtube:eval-player", (_event, payload: unknown) => {
    const { output, n, sp, sig } = readEvalRequest(payload);
    return service.evalPlayer(output, n, sp, sig, EVAL_TIMEOUT_MS);
  });
  handleTrusted("youtube:solve-n", (_event, payload: unknown) => {
    const { playerId, values } = readSolveRequest(payload);
    return service.solveN(playerId, values, SOLVE_TIMEOUT_MS);
  });
}
