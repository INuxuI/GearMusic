import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PRIMARY_API,
  isSecureBaseUrl,
  resolveApiBaseUrl,
} from "./baseUrl";

describe("api base url", () => {
  it("uses the primary api when no override is set", () => {
    expect(resolveApiBaseUrl(undefined)).toBe(DEFAULT_PRIMARY_API);
    expect(resolveApiBaseUrl("  ")).toBe(DEFAULT_PRIMARY_API);
  });

  it("accepts the GearMusic hosts over https and trims trailing slashes", () => {
    for (const host of [
      "api.tryliner.fun",
      "beta.tryliner.fun",
      "staging.tryliner.fun",
    ]) {
      expect(resolveApiBaseUrl(`https://${host}/`)).toBe(`https://${host}`);
      expect(isSecureBaseUrl(`https://${host}`)).toBe(true);
    }
  });

  it("refuses unknown https hosts, credentials, paths, queries and fragments", () => {
    for (const url of [
      "https://staging.example.com",
      "https://evil.tryliner.fun",
      "https://api.tryliner.fun.evil.com",
      "https://api.tryliner.fun/path",
      "https://api.tryliner.fun/?x=1",
      "https://api.tryliner.fun/#frag",
      "https://user:pass@api.tryliner.fun",
    ]) {
      expect(isSecureBaseUrl(url)).toBe(false);
      expect(resolveApiBaseUrl(url)).toBe(DEFAULT_PRIMARY_API);
    }
  });

  it("accepts loopback only in dev", () => {
    for (const url of [
      "http://localhost:1337",
      "http://127.0.0.1:1337",
      "http://[::1]:1337",
    ]) {
      expect(isSecureBaseUrl(url)).toBe(true);
      expect(resolveApiBaseUrl(url)).toBe(url);
    }
    vi.stubEnv("DEV", false);
    for (const url of [
      "http://localhost:1337",
      "http://127.0.0.1:1337",
      "http://[::1]:1337",
      "https://127.0.0.1:1337",
    ]) {
      expect(isSecureBaseUrl(url)).toBe(false);
      expect(resolveApiBaseUrl(url)).toBe(DEFAULT_PRIMARY_API);
    }
    vi.unstubAllEnvs();
  });

  it("refuses plain http to a remote host and malformed urls", () => {
    expect(resolveApiBaseUrl("http://edge.tryliner.fun:10518")).toBe(
      DEFAULT_PRIMARY_API,
    );
    expect(resolveApiBaseUrl("not a url")).toBe(DEFAULT_PRIMARY_API);
  });
});
