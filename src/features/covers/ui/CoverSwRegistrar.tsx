import { useEffect } from "react";

export function CoverSwRegistrar() {
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    // The mobile PWA installs a bridge shim too, but it is still a browser app
    // and needs its service worker to be installable from the home screen.
    const isMobile = document.documentElement.classList.contains("mobile-mode");
    const isElectron =
      !isMobile &&
      (window.location.protocol === "file:" ||
        typeof (window as any).gearmusicElectron !== "undefined");

    if (isElectron) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const reg of registrations) {
          void reg.unregister();
        }
      });
      return;
    }

    navigator.serviceWorker
      .register("/cover-sw.js", { scope: "/" })
      .catch(() => {
        // SW registration failure is non-fatal — images still load, just uncached.
      });
  }, []);

  return null;
}
