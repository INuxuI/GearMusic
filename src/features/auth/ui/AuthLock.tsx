import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import AppFrame from "@/features/navigation/ui/AppFrame";
import { useWindowState } from "@/features/navigation/hooks/useWindowState";
import { NicknameGate } from "./NicknameGate";

const PROFILE_ROUTE = "/profile";

export function AuthLock({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const nickname = useLocalProfile((state) => state.nickname);
  // keeps the body's outer padding in step with maximize / fullscreen on every screen
  const { isEdgeToEdge } = useWindowState();

  useEffect(() => {
    if (!nickname && pathname !== PROFILE_ROUTE) {
      navigate(PROFILE_ROUTE, { replace: true });
    }
    if (nickname && pathname === PROFILE_ROUTE) {
      navigate("/", { replace: true });
    }
  }, [pathname, navigate, nickname]);

  if (!nickname) {
    if (pathname !== PROFILE_ROUTE) {
      return (
        <div
          className={`h-full w-full bg-bg-canvas ${isEdgeToEdge ? "rounded-none" : "rounded-item"}`}
        />
      );
    }
    return <NicknameGate />;
  }

  return <AppFrame>{children}</AppFrame>;
}

export default AuthLock;
