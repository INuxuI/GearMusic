import { ExitLine } from "@mingcute/react";
import { UserAvatar } from "@/shared/ui";
import { useTranslation } from "@/languages";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useAuth } from "@/features/social/useAuth";

interface SettingsUserFooterProps {
  onClose: () => void;
}

export function SettingsUserFooter({ onClose }: SettingsUserFooterProps) {
  const { t } = useTranslation();
  const nickname = useLocalProfile((state) => state.nickname);
  const { user, signOut } = useAuth();
  const setNickname = useLocalProfile((state) => state.setNickname);
  const actionLabel = user
    ? t("social.sign_out") || "Se déconnecter"
    : t("settings.profile.change_nickname") || "Changer le pseudo";

  return (
    <div className="shrink-0 px-[10px] pt-[6px] pb-[10px]">
      <div className="flex min-w-0 items-center gap-[10px] rounded-[16px] border border-border-alpha-14 bg-bg-glass p-[7px] pr-[6px] shadow-[0_1px_0_rgba(255,255,255,0.05)_inset] backdrop-blur-[26px] backdrop-saturate-[1.35]">
        <span className="relative shrink-0">
          <UserAvatar user={null} size={32} />
          <span
            aria-hidden
            className="absolute right-[-1px] bottom-[-1px] h-[9px] w-[9px] rounded-full bg-[#41e08b] shadow-[0_0_0_3px_rgba(65,224,139,0.16)]"
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px] font-sans">
          <span className="truncate text-[12.5px] font-semibold leading-[16px] text-text-primary">
            {nickname ?? "GearMusic"}
          </span>
          <span className="truncate text-[11px] leading-[14px] text-text-tertiary">
            {user
              ? t("social.online_account") || "Online account"
              : t("settings.local_profile") || "Profil local"}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            onClose();
            if (user) {
              void signOut();
              setNickname("");
            } else {
              setNickname("");
            }
          }}
          title={actionLabel}
          aria-label={actionLabel}
          className="flex h-[28px] w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-alpha-14 bg-fill p-0 text-text-tertiary transition-colors hover:bg-fill-hover hover:text-text-primary"
        >
          <ExitLine size={15} />
        </button>
      </div>
    </div>
  );
}
