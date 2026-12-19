export const DEFAULT_PRIMARY_API = "https://api.tryliner.fun";

const API_HOSTS = new Set([
  "api.tryliner.fun",
  "beta.tryliner.fun",
  "staging.tryliner.fun",
]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isSecureBaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (parsed.pathname !== "/" || parsed.search || parsed.hash) return false;
    if (
      parsed.protocol === "https:" &&
      API_HOSTS.has(parsed.hostname) &&
      !parsed.port
    ) {
      return true;
    }
    return (
      Boolean(import.meta.env.DEV) &&
      LOOPBACK_HOSTS.has(parsed.hostname) &&
      (parsed.protocol === "https:" || parsed.protocol === "http:")
    );
  } catch {
    return false;
  }
}

export function resolveApiBaseUrl(envUrl: string | undefined): string {
  const clean = envUrl?.trim().replace(/\/+$/, "");
  return clean && isSecureBaseUrl(clean) ? clean : DEFAULT_PRIMARY_API;
}

const baseUrl = resolveApiBaseUrl(
  import.meta.env.VITE_API_URL as string | undefined,
);

export function getApiBaseUrl(): string {
  return baseUrl;
}
