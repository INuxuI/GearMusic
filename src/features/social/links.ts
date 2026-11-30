export interface ProfileLink {
  label: string;
  url: string;
}

/** Profile links are rendered as anchors, so only http(s) URLs are allowed. */
export function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Drop malformed links and anything that is not an http(s) URL. */
export function sanitizeLinks(value: unknown): ProfileLink[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (link): link is { label?: unknown; url?: unknown } =>
        Boolean(link) && typeof link === "object",
    )
    .map((link) => ({
      label: typeof link.label === "string" ? link.label.trim() : "",
      url: typeof link.url === "string" ? link.url.trim() : "",
    }))
    .filter((link) => isSafeHttpUrl(link.url))
    .map((link) => ({
      label: link.label || link.url,
      url: link.url,
    }));
}
