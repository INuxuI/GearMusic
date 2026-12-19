import { useMemo } from "react";
import { Refresh1Line } from "@mingcute/react";
import { useTranslation, getTranslationsForAllLocales } from "@/languages";
import appIcon from "@/assets/app-icon.png";
import { AboutTabLinks } from "./AboutTabLinks";
import { AboutBackdrop } from "./AboutBackdrop";
import { useAboutAppVersion } from "./useAboutAppVersion";
import { SETTINGS_HERO_CLASS } from "../controls";

export function AboutTab({ searchQuery }: { searchQuery?: string }) {
  const { t } = useTranslation();
  const {
    appVersion,
    bundleInfo,
    checkingUpdate,
    lastCheckedTime,
    handleCheckUpdates,
  } = useAboutAppVersion();

  const isMatch = useMemo(() => {
    if (!searchQuery?.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    const searchableKeys = [
      "settings.about.gearmusic",
      "settings.about.tagline",
      "settings.about.updates_title",
      "settings.about.build_info",
    ];
    return searchableKeys.some((k) =>
      getTranslationsForAllLocales(k).some((txt) =>
        txt.toLowerCase().includes(q),
      ),
    );
  }, [searchQuery]);

  if (!isMatch) return null;

  return (
    <div className={`${SETTINGS_HERO_CLASS} flex min-h-[340px] w-full flex-col p-[24px]`}>
      <AboutBackdrop />
      <div className="relative flex items-start justify-between">
        <div className="flex flex-col items-start gap-[8px]">
          <img
            src={appIcon}
            alt=""
            width={34}
            height={34}
            className="h-[34px] w-[34px]"
            draggable={false}
          />
          <span className="font-montserrat text-[29px] font-[650] leading-[34px] tracking-[-0.028em] text-text-primary">
            {t("settings.about.gearmusic")}
          </span>
        </div>
        <span className="inline-flex h-[30px] items-center gap-[7px] rounded-full border border-border-alpha-14 bg-fill px-[11px] text-[11.5px] font-medium text-text-secondary backdrop-blur-[18px] select-none">
          <span className="size-[8px] rounded-full bg-emerald-400" />v
          {bundleInfo?.bundleVersion || appVersion}
        </span>
      </div>

      <div className="relative mt-auto flex flex-col items-start gap-[10px] pt-[40px]">
        <span className="text-body text-text-secondary select-none">
          {bundleInfo?.isOta
            ? `Client ${bundleInfo.bundleVersion}${bundleInfo.sha256 ? ` (${bundleInfo.sha256.slice(0, 7)})` : ""} · Core ${appVersion}`
            : `Client ${appVersion} (native)`}
          {lastCheckedTime ? ` · ${lastCheckedTime}` : ""}
        </span>
        <button
          type="button"
          onClick={handleCheckUpdates}
          disabled={checkingUpdate}
          className="flex h-[36px] items-center gap-[8px] rounded-full border-0 bg-btn-primary-bg px-[15px] text-[12.5px] font-semibold text-btn-primary-text shadow-[0_8px_22px_rgba(0,0,0,0.32)] transition-transform duration-150 hover:-translate-y-px active:scale-[0.97] disabled:cursor-default disabled:opacity-70"
        >
          <Refresh1Line
            size={18}
            className={checkingUpdate ? "animate-spin" : undefined}
          />
          {checkingUpdate
            ? t("settings.about.checking_updates")
            : t("settings.about.check_updates")}
        </button>
        <div className="mt-[18px]">
          <AboutTabLinks />
        </div>
      </div>
    </div>
  );
}
