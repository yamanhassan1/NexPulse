// The terminal sandbox needs a Docker daemon. Hosted deployments that cannot
// provide one (for example Render) disable it with NEXPULSE_TERMINAL_ENABLED=false.
// Anything other than an explicit "false" keeps the local development default.
export const isTerminalEnabled = (env = process.env) =>
  String(env.NEXPULSE_TERMINAL_ENABLED ?? "").trim().toLowerCase() !== "false";
