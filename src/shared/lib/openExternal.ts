/** Open an http(s) URL in the user's default browser. */
export function openExternalUrl(url: string): void {
  if (typeof window === "undefined") return;
  const bridge = window.gearmusicElectron;
  if (bridge?.openExternal) {
    void bridge.openExternal(url).catch(() => {});
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
