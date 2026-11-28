import { useEffect } from "react";
import { YoutubeFill } from "@mingcute/react";
import { useTranslation } from "@/languages";
import {
  DialogActions,
  DialogButton,
  DialogHeader,
  showToast,
} from "@/shared/ui";
import Dialog from "@/shared/ui/Dialog";
import {
  isYoutubeSignedIn,
  onYoutubeAuthChanged,
  reloadYoutubeAuthSession,
  useYoutubePreferences,
} from "@/shared/youtube";
import { useYoutubeSyncPromptStore } from "../store/youtubeSyncPromptStore";
import { useYoutubeSignInStore } from "../store/youtubeSignInStore";

export default function YoutubeSyncPrompt() {
  const { t } = useTranslation();
  const open = useYoutubeSyncPromptStore((state) => state.open);
  const close = useYoutubeSyncPromptStore((state) => state.close);
  const showSignIn = useYoutubeSignInStore((state) => state.show);

  // Another tab/flow may connect YouTube while this dialog is open.
  useEffect(() => {
    if (!open) return;
    reloadYoutubeAuthSession();
    if (isYoutubeSignedIn()) {
      close();
      return;
    }
    return onYoutubeAuthChanged(() => {
      if (isYoutubeSignedIn()) close();
    });
  }, [open, close]);

  const sync = () => {
    close();
    showSignIn("sync", () => {
      useYoutubePreferences.getState().setSyncLibrary(true);
      showToast.success(t("youtube_auth.sync_connected"), {
        description: t("youtube_auth.sync_connected_description"),
      });
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && close()}
      maxWidth={420}
    >
      <div className="flex flex-col gap-[16px] p-[20px]">
        <div className="flex items-start gap-[12px]">
          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-fill text-text-secondary">
            <YoutubeFill size={19} />
          </span>
          <DialogHeader
            className="flex-1"
            title={t("youtube_auth.sync_prompt_title")}
            description={t("youtube_auth.sync_prompt_description")}
          />
        </div>
        <DialogActions>
          <DialogButton type="button" onClick={close}>
            {t("youtube_auth.sync_later")}
          </DialogButton>
          <DialogButton type="button" variant="primary" onClick={sync}>
            {t("youtube_auth.sync_connect")}
          </DialogButton>
        </DialogActions>
      </div>
    </Dialog>
  );
}
