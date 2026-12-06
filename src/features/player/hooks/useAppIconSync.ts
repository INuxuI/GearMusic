import { useEffect } from "react";
import appIcon from "@/assets/app-icon.png";

async function renderIconDataUrl(): Promise<string> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to load app icon"));
  });
  img.src = appIcon;
  await loaded;

  const isMac = window.gearmusicElectron?.platform === "darwin";
  const canvas = document.createElement("canvas");
  canvas.width = isMac ? 1024 : 512;
  canvas.height = canvas.width;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // macOS dock icons keep a transparent margin; Windows wants a full-bleed icon.
  const inset = isMac ? 100 : 0;
  ctx.drawImage(
    img,
    inset,
    inset,
    canvas.width - inset * 2,
    canvas.width - inset * 2,
  );
  return canvas.toDataURL("image/png");
}

export function useAppIconSync() {
  useEffect(() => {
    let active = true;

    void renderIconDataUrl().then((dataUrl) => {
      if (!active || !dataUrl) return;

      if (window.gearmusicElectron?.setAppIcon) {
        window.gearmusicElectron.setAppIcon(dataUrl, {
          isDefault: true,
        });
      }

      let favicon =
        document.querySelector<HTMLLinkElement>("link[rel~='icon']");
      if (!favicon) {
        favicon = document.createElement("link");
        favicon.rel = "icon";
        document.head.appendChild(favicon);
      }
      favicon.href = dataUrl;
    });

    return () => {
      active = false;
    };
  }, []);
}
