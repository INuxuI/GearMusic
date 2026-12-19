import { useEffect, useState } from "react";
import { SiApplemusic } from "react-icons/si";
import { useTranslation } from "@/languages";
import { Button, useToast } from "@/shared/ui";
import {
  getAppleMusicSession,
  onAppleMusicAuthChanged,
  signInAppleMusic,
  signOutAppleMusic,
} from "@/features/library/services/appleMusic/appleMusicSession";
import { importAppleMusicAccountPlaylists } from "@/features/library/services/appleMusic/appleMusicImport";
import { SettingRow, SettingSection } from "../controls";

export function AppleMusicTab({ searchQuery }: { searchQuery?: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [session, setSession] = useState(getAppleMusicSession);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const available =
    typeof window !== "undefined" &&
    Boolean(window.gearmusicElectron?.appleMusicAuth);

  useEffect(() => {
    const refresh = () => setSession(getAppleMusicSession());
    const unsubscribe = onAppleMusicAuthChanged(refresh);
    window.addEventListener("focus", refresh);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function importPlaylists() {
    if (importing) return;
    setImporting(true);
    setError("");
    try {
      const count = await importAppleMusicAccountPlaylists(
        ({ done, total, title }) => setProgress(`${done}/${total} — ${title}`),
      );
      toast(t("settings.apple_music.imported", { count }), "checkmark");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress("");
      setImporting(false);
    }
  }

  async function handleConnect() {
    setBusy(true);
    setError("");
    try {
      const next = await signInAppleMusic();
      setSession(next);
      toast(t("settings.apple_music.connected"), "checkmark");
      await importPlaylists();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setError("");
    await signOutAppleMusic();
    setSession(null);
  }

  return (
    <div className="flex flex-col gap-[20px]">
      <SettingSection
        label={
          t("settings.apple_music.section_account") || "Apple Music account"
        }
      >
        <SettingRow
          title={t("settings.apple_music.account_title") || "Account"}
          description={
            session
              ? t("settings.apple_music.status_connected")
              : t("settings.apple_music.status_disconnected")
          }
          titleKey="settings.apple_music.account_title"
          descKey={
            session
              ? "settings.apple_music.status_connected"
              : "settings.apple_music.status_disconnected"
          }
          searchQuery={searchQuery}
          icon={<SiApplemusic size={20} />}
          control={
            session ? (
              <Button variant="secondary" onClick={() => void handleSignOut()}>
                {t("settings.apple_music.sign_out")}
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy || !available}
                onClick={() => void handleConnect()}
              >
                {busy
                  ? t("settings.apple_music.connecting")
                  : t("settings.apple_music.connect")}
              </Button>
            )
          }
        />
        {session ? (
          <SettingRow
            title={t("settings.apple_music.import_title") || "Import playlists"}
            description={t("settings.apple_music.import_desc")}
            titleKey="settings.apple_music.import_title"
            descKey="settings.apple_music.import_desc"
            searchQuery={searchQuery}
            control={
              <Button
                variant="secondary"
                disabled={importing}
                onClick={() => void importPlaylists()}
              >
                {importing
                  ? t("settings.apple_music.connecting")
                  : t("settings.apple_music.import")}
              </Button>
            }
          />
        ) : null}
        {!searchQuery?.trim() ? (
          <p className="m-0 px-[12px] pb-[12px] text-[11.5px] leading-[16px] text-text-tertiary">
            {available
              ? t("settings.apple_music.connection_note")
              : t("settings.apple_music.desktop_only")}
          </p>
        ) : null}
        {progress || error ? (
          <p className="m-0 px-[12px] pb-[12px] text-caption text-accent-secondary">
            {error || progress}
          </p>
        ) : null}
      </SettingSection>
    </div>
  );
}
