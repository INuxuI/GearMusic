import {
  ExitFill,
  PlayCircleFill,
  Playlist2Fill,
  UserQuestionFill,
} from "@mingcute/react";
import { useTranslation } from "@/languages";
import { MenuSelect, ToggleSwitch } from "@/shared/ui";
import { useYoutubePreferences } from "@/shared/youtube";
import { useYoutubeLibraryItems } from "@/features/library/hooks/useYoutubeLibraryItems";
import { useYoutubeLikeMirrorStore } from "@/features/library/store/youtubeLikeMirrorStore";
import { YoutubeAccountCard } from "@/features/youtube-auth";
import { SettingRow, SettingSection, SETTINGS_PANEL_CLASS } from "../controls";

export function YoutubeTab({ searchQuery }: { searchQuery?: string }) {
  const { t } = useTranslation();
  const accountPlayback = useYoutubePreferences((s) => s.accountPlayback);
  const setAccountPlayback = useYoutubePreferences((s) => s.setAccountPlayback);
  const promptSignIn = useYoutubePreferences((s) => s.promptSignIn);
  const setPromptSignIn = useYoutubePreferences((s) => s.setPromptSignIn);
  const syncLibrary = useYoutubePreferences((s) => s.syncLibrary);
  const setSyncLibrary = useYoutubePreferences((s) => s.setSyncLibrary);
  const signOutWithGearMusic = useYoutubePreferences((s) => s.signOutWithGearMusic);
  const setSignOutWithGearMusic = useYoutubePreferences(
    (s) => s.setSignOutWithGearMusic,
  );
  const youtubePlaylists = useYoutubeLibraryItems();
  const likeTarget = useYoutubeLikeMirrorStore((s) => s.targetPlaylistId);
  const setLikeTarget = useYoutubeLikeMirrorStore((s) => s.setTarget);
  const likeTargetOptions = [
    { value: "", label: t("common.off") || "Off" },
    ...youtubePlaylists
      .filter((item) => item.kind === "playlist")
      .map((item) => ({ value: item.id, label: item.title })),
  ];

  return (
    <div className="flex flex-col gap-[20px]">
      {!searchQuery?.trim() && (
        <div className={SETTINGS_PANEL_CLASS}>
          <YoutubeAccountCard />
        </div>
      )}
      <SettingSection
        label={t("settings.youtube.section_playback") || "Playback"}
      >
        <SettingRow
          title={
            t("settings.youtube.account_playback.title") ||
            "Play through your account"
          }
          description={
            t("settings.youtube.account_playback.description") ||
            "Request YouTube audio with your signed-in account so streams are not blocked."
          }
          explained
          icon={<PlayCircleFill size={20} />}
          titleKey="settings.youtube.account_playback.title"
          descKey="settings.youtube.account_playback.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={accountPlayback}
              onChange={setAccountPlayback}
            />
          }
        />
        <SettingRow
          title={t("settings.youtube.prompt_sign_in.title") || "Ask to sign in"}
          description={
            t("settings.youtube.prompt_sign_in.description") ||
            "Show the sign-in card when YouTube blocks playback instead of skipping the track."
          }
          explained
          icon={<UserQuestionFill size={20} />}
          titleKey="settings.youtube.prompt_sign_in.title"
          descKey="settings.youtube.prompt_sign_in.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch checked={promptSignIn} onChange={setPromptSignIn} />
          }
        />
        <SettingRow
          title={t("settings.youtube.sync_library.title") || "Sync library"}
          description={
            t("settings.youtube.sync_library.description") ||
            "Show playlists from your YouTube account in the library next to GearMusic playlists."
          }
          icon={<Playlist2Fill size={20} />}
          titleKey="settings.youtube.sync_library.title"
          descKey="settings.youtube.sync_library.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch checked={syncLibrary} onChange={setSyncLibrary} />
          }
        />
        <SettingRow
          title={t("player.youtube_target_title")}
          description={t("player.youtube_target_desc")}
          titleKey="player.youtube_target_title"
          descKey="player.youtube_target_desc"
          searchQuery={searchQuery}
          control={
            <MenuSelect
              options={likeTargetOptions}
              value={likeTarget ?? ""}
              onChange={(value) => setLikeTarget(value || null)}
              className="min-w-[150px]"
              aria-label={t("player.youtube_target_title")}
            />
          }
        />
      </SettingSection>
      <SettingSection
        label={t("settings.youtube.section_account") || "Account"}
      >
        <SettingRow
          title={
            t("settings.youtube.sign_out_with_gearmusic.title") ||
            "Sign out with GearMusic"
          }
          description={
            t("settings.youtube.sign_out_with_gearmusic.description") ||
            "Also sign out of YouTube when you sign out of your GearMusic account."
          }
          icon={<ExitFill size={20} />}
          titleKey="settings.youtube.sign_out_with_gearmusic.title"
          descKey="settings.youtube.sign_out_with_gearmusic.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={signOutWithGearMusic}
              onChange={setSignOutWithGearMusic}
            />
          }
        />
      </SettingSection>
    </div>
  );
}
