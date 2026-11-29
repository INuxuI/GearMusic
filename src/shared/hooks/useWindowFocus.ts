import { useEffect, useState } from "react";

function readFocus(): boolean {
  if (typeof document === "undefined") return true;
  return typeof document.hasFocus === "function" ? document.hasFocus() : true;
}

/**
 * Tracks whether the app window currently owns OS focus.
 *
 * Decorative background animations are paused while the window is in the
 * background. Audio playback and timers are untouched; only the visuals stop.
 */
export function useWindowFocus(): boolean {
  const [focused, setFocused] = useState(readFocus);

  useEffect(() => {
    const sync = () => setFocused(readFocus());
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);

    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", sync);
    sync();

    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return focused;
}

export default useWindowFocus;
