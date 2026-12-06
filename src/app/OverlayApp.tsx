import { OverlayPlayer } from "@/features/overlay/ui/OverlayPlayer";
import { getAccountId } from "@/features/social/accountScope";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import "./globals.css";

export default function OverlayApp() {
  const accountId = getAccountId();
  if (accountId === "local" && !useLocalProfile.getState().nickname) {
    window.gearmusicElectron?.closeOverlay?.();
    return null;
  }

  return <OverlayPlayer />;
}
