import { useCallback, useEffect, useState } from "react";

/** Whether Liner is registered to start with Windows (desktop builds only). */
export function useLaunchAtLogin() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    void window.linerElectron
      ?.getLaunchAtLogin?.()
      .then((value) => setEnabled(Boolean(value)))
      .catch(() => {});
  }, []);

  const update = useCallback(async (value: boolean) => {
    setEnabled(value);
    try {
      const actual = await window.linerElectron?.setLaunchAtLogin?.(value);
      if (typeof actual === "boolean") setEnabled(actual);
    } catch {
      setEnabled(false);
    }
  }, []);

  return { enabled, setEnabled: update };
}
