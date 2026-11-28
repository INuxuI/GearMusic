import Dialog from "@/shared/ui/Dialog";
import { DialogActions, DialogButton, DialogHeader } from "@/shared/ui";
import { LinkLine } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { openExternalUrl } from "@/shared/lib/openExternal";
import { useUpdaterStore } from "../store/updaterStore";

export default function UpdateModal() {
  const { t } = useTranslation();
  const isDialogOpen = useUpdaterStore((state) => state.isDialogOpen);
  const updateInfo = useUpdaterStore((state) => state.updateInfo);
  const skipUpdate = useUpdaterStore((state) => state.skipUpdate);
  const startDownload = useUpdaterStore((state) => state.startDownload);

  if (!updateInfo) return null;

  const releaseTag = updateInfo.version.startsWith("v")
    ? updateInfo.version
    : `v${updateInfo.version}`;
  const changelogUrl = `https://github.com/INuxuI/GearMusic/releases/tag/${releaseTag}`;
  const releaseNotes = updateInfo.releaseNotes?.replace(/<[^>]*>/g, "").trim();

  return (
    <Dialog
      open={isDialogOpen}
      onOpenChange={(open) => {
        if (!open) skipUpdate();
      }}
      maxWidth={420}
    >
      <div className="flex flex-col gap-[16px] px-[20px] pb-[20px]">
        <DialogHeader
          title={t("updater.modal_title") || "New Update Available"}
          description={
            <>
              {t("updater.modal_desc", { version: updateInfo.version }) ||
                `A new version of GearMusic (v${updateInfo.version}) is ready.`}{" "}
              <a
                href={changelogUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  openExternalUrl(changelogUrl);
                }}
                className="inline-flex items-center gap-[3px] text-[#2383e2] hover:bg-[#2383e2]/10 dark:hover:bg-[#2383e2]/15 px-[5px] py-[1px] -mx-[3px] rounded-control font-[500] cursor-pointer align-baseline select-none transition-colors"
              >
                <span>{t("updater.view_changelog") || "Changelog"}</span>
                <LinkLine size={12} className="inline shrink-0 opacity-80" />
              </a>
            </>
          }
        />

        {releaseNotes ? (
          <div className="flex flex-col gap-[6px] rounded-item bg-fill-subtle p-[10px]">
            <span className="text-caption font-[600] text-text-primary">
              {t("updater.whats_new") || "What's new"}
            </span>
            <div className="max-h-[150px] overflow-y-auto whitespace-pre-wrap text-caption leading-[18px] text-text-secondary">
              {releaseNotes}
            </div>
          </div>
        ) : null}

        <DialogActions>
          <DialogButton onClick={skipUpdate}>
            {t("updater.skip_button") || "Skip"}
          </DialogButton>
          <DialogButton variant="primary" onClick={() => void startDownload()}>
            {t("updater.update_button") || "Update"}
          </DialogButton>
        </DialogActions>
      </div>
    </Dialog>
  );
}
