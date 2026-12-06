/**
 * Makes the device/OS back button close the panel that is currently open
 * instead of leaving the app. Works in the PWA and in the future APK WebView.
 */
type CloseHandler = () => void;

let stack: CloseHandler[] = [];
let listening = false;
let ignoreNextPop = false;

function isMobileMode(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("mobile-mode")
  );
}

function ensureListening(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", () => {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
    const handler = stack.pop();
    if (handler) handler();
  });
}

/** Register an overlay. Returns a cleanup function for normal (UI) closing. */
export function pushMobileOverlay(onClose: CloseHandler): () => void {
  if (!isMobileMode()) return () => {};
  ensureListening();
  stack.push(onClose);
  window.history.pushState({ gearmusicOverlay: true }, "");

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    const index = stack.lastIndexOf(onClose);
    if (index >= 0) stack.splice(index, 1);
    // The overlay was closed through the UI: drop its history entry without
    // triggering another overlay close.
    if (window.history.state?.gearmusicOverlay) {
      ignoreNextPop = true;
      window.history.back();
    }
  };
}
