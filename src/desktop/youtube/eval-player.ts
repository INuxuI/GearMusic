export interface PlayerEvalResult {
  sig?: string;
  n?: string;
}

export function evalPlayerScript(
  output: string,
  env: { n?: string; sp?: string; sig?: string } = {},
): PlayerEvalResult {
  const args = [env.n, env.sp, env.sig].map((value) =>
    JSON.stringify(typeof value === "string" ? value : ""),
  );
  return new Function(
    `${output}\nreturn process(${args.join(", ")});`,
  )() as PlayerEvalResult;
}
