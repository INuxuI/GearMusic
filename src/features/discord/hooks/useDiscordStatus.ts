import { useEffect, useState } from "react";
import type { DiscordConnectionStatus } from "../contracts";
import {
  isWindowVisible,
  onWindowVisibilityChange,
} from "@/shared/utils/windowVisibility";

const POLL_INTERVAL_MS = 4000;

export function useDiscordStatus() {
  const [status, setStatus] = useState<DiscordConnectionStatus>({
    connected: false,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const checkStatus = () => {
      const getStatus = window.gearmusicElectron?.getDiscordStatus;
      if (!getStatus) {
        setLoading(false);
        return;
      }
      void getStatus()
        .then((next) => {
          if (!cancelled && next) setStatus(next);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    checkStatus();
    // No need to poll a hidden main window; refresh once when it comes back.
    const interval = setInterval(() => {
      if (isWindowVisible()) checkStatus();
    }, POLL_INTERVAL_MS);
    const stopWatchingVisibility = onWindowVisibilityChange((visible) => {
      if (visible) checkStatus();
    });
    return () => {
      cancelled = true;
      clearInterval(interval);
      stopWatchingVisibility();
    };
  }, []);

  return { status, loading };
}
