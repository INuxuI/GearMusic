import { useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "@/languages";
import { cn } from "@/shared/lib";
import { useDismissOnOutsideClick } from "@/shared/hooks";
import { useYoutubeSignInStore } from "../store/youtubeSignInStore";
import { useYoutubeSignInPrompt } from "../hooks/useYoutubeSignInPrompt";
import ActivationPanel from "./ActivationPanel";
import TrackBadge from "./TrackBadge";
import LogoPattern from "./LogoPattern";

const buttonBase =
  "h-[40px] shrink-0 rounded-item px-[18px] text-[14.5px] font-[500] transition-colors";

export default function YoutubeSignInNotice() {
  useYoutubeSignInPrompt();
  const { t } = useTranslation();
  const open = useYoutubeSignInStore((state) => state.open);
  const phase = useYoutubeSignInStore((state) => state.phase);
  const code = useYoutubeSignInStore((state) => state.code);
  const error = useYoutubeSignInStore((state) => state.error);
  const reason = useYoutubeSignInStore((state) => state.reason);
  const dismiss = useYoutubeSignInStore((state) => state.dismiss);
  const retry = useYoutubeSignInStore((state) => state.retry);
  const failed = phase === "error";
  const syncing = reason === "sync";
  const noticeRef = useRef<HTMLDivElement | null>(null);
  useDismissOnOutsideClick(noticeRef, dismiss, open);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={noticeRef}
          role="dialog"
          aria-live="polite"
          data-no-window-drag
          initial={{ opacity: 0, y: -16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className={cn(
            "fixed left-1/2 top-[44px] z-[9998] -translate-x-1/2",
            "flex w-[600px] max-w-[calc(100vw-24px)] items-stretch gap-[20px] overflow-hidden p-[18px]",
            "rounded-[26px] bg-bg-elevated/55 shadow-[0_24px_80px_rgba(0,0,0,0.35)]",
            "backdrop-blur-[40px] backdrop-saturate-150",
          )}
        >
          <LogoPattern />
          <div className="relative flex min-w-0 flex-1 flex-col">
            <TrackBadge />
            <h2 className="mt-[14px] text-heading font-[600] leading-[1.25] tracking-[-0.01em] text-text-primary">
              {syncing
                ? t("youtube_auth.sync_title") ||
                  "Sign in to sync your YouTube playlists"
                : t("youtube_auth.title") ||
                  "Sign in to YouTube to keep listening"}
            </h2>
            <p className="mt-[8px] text-label leading-[1.45] text-text-secondary">
              {syncing
                ? t("youtube_auth.sync_description") ||
                  "Sign in with your Google/YouTube account to show your playlists in GearMusic and keep them in sync."
                : t("youtube_auth.description") ||
                  "YouTube blocks audio streams without sign-in (BotGuard check). Signing in with your Google/YouTube account confirms you are a real listener and lifts the limits."}
            </p>
            {error ? (
              <p className="mt-[10px] break-words text-[11px] leading-[1.4] text-red-300">
                Erreur : {error}
              </p>
            ) : null}
            <div className="mt-[16px] flex flex-wrap gap-[8px]">
              <button
                type="button"
                disabled={!failed}
                onClick={failed ? retry : undefined}
                className={cn(
                  buttonBase,
                  "bg-text-primary/75 text-bg-primary/80",
                  failed ? "hover:bg-text-primary/90" : "cursor-default",
                )}
              >
                {failed
                  ? t("youtube_auth.retry") || "Try again"
                  : t("youtube_auth.waiting") || "Waiting for sign-in…"}
              </button>
              <button
                type="button"
                onClick={dismiss}
                className={cn(
                  buttonBase,
                  "bg-black/[0.06] text-text-primary hover:bg-black/[0.1]",
                  "dark:bg-white/[0.1] dark:hover:bg-white/[0.15]",
                )}
              >
                {t("youtube_auth.not_now") || "Not now"}
              </button>
            </div>
          </div>
          <ActivationPanel code={code} />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
