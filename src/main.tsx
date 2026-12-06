import "./mobile/install";
import "./desktop/installTauri";
import React from "react";
import ReactDOM from "react-dom/client";
import { initGlobalErrorHandlers } from "@/shared/utils/globalErrorHandlers";
import { hydrateScreenCache } from "@/shared/cache/screenCache";
import { applyStoredTheme } from "@/shared/utils/storedTheme";
import { migrateFromElectron } from "./desktop/migrateFromElectron";
import { migrateIndexedDb } from "./desktop/migrateIndexedDb";
import { primeTauriBridge } from "./desktop/tauriBridge";
import { getStoredLocale } from "@/languages/locale";
import { loadAllLocales, loadLocale } from "@/languages/data";
import { suppressNativeContextMenu } from "@/shared/utils/nativeContextMenu";

initGlobalErrorHandlers();
suppressNativeContextMenu();

async function loadRoot(): Promise<React.ReactElement> {
  const [
    { initMainWindowServices },
    { default: App },
    { default: RootErrorBoundary },
  ] = await Promise.all([
    import("./app/mainWindowServices"),
    import("./app/App"),
    import("@/shared/ui/RootErrorBoundary"),
    hydrateScreenCache(),
  ]);
  initMainWindowServices();
  return (
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  );
}

const rootElement = document.getElementById("root");

if (rootElement) {
  void (async () => {
    // The Electron profile has to land in localStorage before any store is
    // imported, otherwise the app boots on defaults (and the onboarding gate).
    await migrateFromElectron();
    await migrateIndexedDb();
    const localeReady = loadLocale(getStoredLocale()).catch((error) => {
      console.warn("[i18n] locale could not be loaded", error);
    });
    await primeTauriBridge();
    applyStoredTheme();
    const root = await loadRoot();
    // Wait for the active dictionary before the first paint, so a non-English
    // profile never flashes the English fallback.
    await localeReady;
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>{root}</React.StrictMode>,
    );
    // Load the remaining dictionaries once the window is alive. Settings
    // search reads every locale, and language switches become instant.
    window.setTimeout(() => void loadAllLocales().catch(() => {}), 1500);
  })();
}
