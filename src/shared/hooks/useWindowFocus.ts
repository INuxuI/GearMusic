import { useEffect, useState } from "react";

interface WindowActivity {
  isFocused?: boolean;
  isVisible?: boolean;
}

type FocusListener = (focused: boolean) => void;

// Native window state from the Tauri bridge. WebView2 can keep
// `document.hasFocus()` true while the window is minimized or was launched in
// the background, so the OS-level state is authoritative when provided.
let activity: WindowActivity = {};
let subscribed = false;
const listeners = new Set<FocusListener>();

function readFocus(): boolean {
  if (activity.isVisible === false) return false;
  if (activity.isFocused !== undefined) return activity.isFocused;
  if (typeof document === "undefined") return true;
  return typeof document.hasFocus === "function" ? document.hasFocus() : true;
}

// Global CSS hook: while the window is in the background, backdrop blurs,
// transitions and looping animations are switched off (see globals.css).
function syncInactiveAttribute(focused: boolean): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (!root) return;
  if (focused) root.removeAttribute("data-window-inactive");
  else root.setAttribute("data-window-inactive", "");
}

function notify(): void {
  const focused = readFocus();
  syncInactiveAttribute(focused);
  for (const listener of listeners) listener(focused);
}

function handleDomFocusChange(): void {
  notify();
}

function applyActivity(next: WindowActivity): void {
  if (
    activity.isFocused === next.isFocused &&
    activity.isVisible === next.isVisible
  ) {
    return;
  }
  activity = next;
  notify();
}

function ensureSubscribed(): void {
  if (subscribed || typeof window === "undefined") return;
  subscribed = true;
  const bridge = window.gearmusicElectron;
  bridge?.onWindowStateChange?.((state) =>
    applyActivity({ isFocused: state.isFocused, isVisible: state.isVisible }),
  );
  bridge
    ?.getWindowState?.()
    .then((state) =>
      applyActivity({ isFocused: state.isFocused, isVisible: state.isVisible }),
    )
    .catch(() => {});
  window.addEventListener("focus", handleDomFocusChange);
  window.addEventListener("blur", handleDomFocusChange);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleDomFocusChange);
  }
}

/** Snapshot for non-React callers (engine warm-up, one-off checks). */
export function isWindowFocused(): boolean {
  ensureSubscribed();
  return readFocus();
}

/** Subscribe to focus changes for non-React callers (animation loops). */
export function onWindowFocusChange(listener: FocusListener): () => void {
  ensureSubscribed();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tracks whether the app window is active: focused and visible.
 *
 * Decorative background animations, glass blur and progress transitions are
 * paused while the window is in the background. Audio playback and timers are
 * untouched; only the visuals stop.
 */
export function useWindowFocus(): boolean {
  const [focused, setFocused] = useState(readFocus);

  useEffect(() => {
    ensureSubscribed();
    const sync = () => setFocused(readFocus());
    listeners.add(sync);
    notify();

    return () => {
      listeners.delete(sync);
      if (listeners.size === 0) {
        document.documentElement?.removeAttribute("data-window-inactive");
      }
    };
  }, []);

  return focused;
}

export default useWindowFocus;
