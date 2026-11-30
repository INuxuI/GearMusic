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
      <div className="flex min-w-0 items-center gap-[10px] rounded-item bg-fill p-[8px] pr-[6px]">
        <span className="relative shrink-0">
          <UserAvatar user={null} size={32} />
          <span
            aria-hidden
            className="absolute right-[-1px] bottom-[-1px] h-[9px] w-[9px] rounded-full bg-emerald-500"
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px] font-sans">
          <span className="truncate text-body leading-[16px] font-[500] text-text-primary">
            {nickname ?? "GearMusic"}
          </span>
          <span className="truncate text-caption leading-[15px] text-text-tertiary">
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
          className="flex h-[30px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-control border-0 bg-transparent p-0 text-text-tertiary transition-colors hover:bg-border-alpha-14 hover:text-text-primary"
        >
          <ExitLine size={16} />
        </button>
      </div>
    </div>
  );
}
