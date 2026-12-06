import { useEffect } from "react";
import { useTranslation } from "@/languages";

/**
 * Pushes the current locale's labels to the native tray menu. The tray icon is
 * created before the renderer boots, so it starts with English defaults and is
 * localized here on mount and after every language change.
 */
export function useTrayLabels() {
  const { t, locale } = useTranslation();

  useEffect(() => {
    const bridge = window.gearmusicElectron;
    if (!bridge?.updateTrayLabels) return;
    void bridge
      .updateTrayLabels({
        show: t("tray.show"),
        quit: t("tray.quit"),
        tooltip: "GearMusic",
      })
      .catch(() => {});
  }, [t, locale]);
}
