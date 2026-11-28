import { ThemeProvider } from "next-themes";
import GlobalTooltip from "@/shared/ui/GlobalTooltip";
import { OverlayPlayer } from "@/features/overlay/ui/OverlayPlayer";
import { getAccountId } from "@/features/social/accountScope";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import "./globals.css";

export default function OverlayApp() {
  const accountId = getAccountId();
  if (accountId === "local" && !useLocalProfile.getState().nickname) {
    window.linerElectron?.closeOverlay?.();
    return null;
  }

  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="dark"
      enableSystem={false}
      forcedTheme="dark"
    >
      <GlobalTooltip />
      <OverlayPlayer />
    </ThemeProvider>
  );
}
