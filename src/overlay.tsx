import React from "react";
import ReactDOM from "react-dom/client";
import "@/desktop/installTauri";
import { primeTauriBridge } from "@/desktop/tauriBridge";
import { suppressNativeContextMenu } from "@/shared/utils/nativeContextMenu";
import OverlayApp from "@/app/OverlayApp";

suppressNativeContextMenu();

// Dedicated entry point for the always-on-top overlay window. It only pulls
// the player card and its dependencies instead of the whole main application
// shell, which keeps the overlay lightweight and fast to show.
async function boot(): Promise<void> {
  await primeTauriBridge();
  const rootElement = document.getElementById("root");
  if (!rootElement) return;
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <OverlayApp />
    </React.StrictMode>,
  );
}

void boot();
