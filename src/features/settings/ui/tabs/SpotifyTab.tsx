import { useEffect, useState } from "react";
import { SiSpotify } from "react-icons/si";
import {
  LuBookOpen,
  LuCheck,
  LuChevronDown,
  LuCopy,
  LuExternalLink,
} from "react-icons/lu";
import { useTranslation } from "@/languages";
import { openExternalUrl } from "@/shared/lib/openExternal";
import { Button, TextInput, useToast } from "@/shared/ui";
import {
  getSpotifySession,
  onSpotifyAuthChanged,
  signInSpotify,
  signOutSpotify,
} from "@/features/library/services/spotify/spotifySession";
import { useSpotifyPreferences } from "@/features/library/services/spotify/spotifyPreferences";
import { importSpotifyAccountPlaylists } from "@/features/library/services/spotify/spotifyImport";
import { SettingRow, SettingSection } from "../controls";

const REDIRECT_URI = "http://127.0.0.1:43175/callback";
const SPOTIFY_DASHBOARD_URL = "https://developer.spotify.com/dashboard";
const SPOTIFY_APPS_DOCS_URL =
  "https://developer.spotify.com/documentation/web-api/concepts/apps";

export function SpotifyTab({ searchQuery }: { searchQuery?: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const clientId = useSpotifyPreferences((state) => state.clientId);
  const setClientId = useSpotifyPreferences((state) => state.setClientId);
  const [session, setSession] = useState(getSpotifySession);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [showGuide, setShowGuide] = useState(() => !clientId && !session);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const refresh = () => setSession(getSpotifySession());
    const unsubscribe = onSpotifyAuthChanged(refresh);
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
      const count = await importSpotifyAccountPlaylists(
        ({ done, total, title }) => setProgress(`${done}/${total} — ${title}`),
      );
      toast(t("settings.spotify.imported", { count }), "checkmark");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress("");
      setImporting(false);
    }
  }

  async function copyRedirectUri() {
    setError("");
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(REDIRECT_URI);
      setCopied(true);
      toast(t("settings.spotify.copied"), "checkmark");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t("settings.spotify.copy_failed"));
    }
  }

  async function handleConnect() {
    if (!clientId.trim()) {
      setError(t("settings.spotify.need_client_id"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await signInSpotify(clientId.trim());
      setSession(next);
      toast(t("settings.spotify.connected"), "checkmark");
      await importPlaylists();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const guideSteps = [
    t("settings.spotify.guide_step_1"),
    t("settings.spotify.guide_step_2"),
    t("settings.spotify.guide_step_3"),
    t("settings.spotify.guide_step_4"),
    t("settings.spotify.guide_step_5"),
  ];

  return (
    <div className="flex flex-col gap-[20px]">
      <SettingSection
        label={t("settings.spotify.section_account") || "Spotify account"}
      >
        <SettingRow
          title={t("settings.spotify.account_title") || "Account"}
          description={
            session
              ? t("settings.spotify.status_connected")
              : t("settings.spotify.status_disconnected")
          }
          titleKey="settings.spotify.account_title"
          descKey={
            session
              ? "settings.spotify.status_connected"
              : "settings.spotify.status_disconnected"
          }
          searchQuery={searchQuery}
          icon={<SiSpotify size={20} />}
          control={
            session ? (
              <Button variant="secondary" onClick={() => void signOutSpotify()}>
                {t("settings.spotify.sign_out")}
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void handleConnect()}
              >
                {busy
                  ? t("settings.spotify.connecting")
                  : t("settings.spotify.connect")}
              </Button>
            )
          }
        />
        {session ? (
          <SettingRow
            title={t("settings.spotify.import_title") || "Import playlists"}
            description={t("settings.spotify.import_desc")}
            titleKey="settings.spotify.import_title"
            descKey="settings.spotify.import_desc"
            searchQuery={searchQuery}
            control={
              <Button
                variant="secondary"
                disabled={importing}
                onClick={() => void importPlaylists()}
              >
                {importing
                  ? t("settings.spotify.connecting")
                  : t("settings.spotify.import")}
              </Button>
            }
          />
        ) : null}
        <SettingRow
          title={t("settings.spotify.client_id_title") || "Client ID"}
          description={t("settings.spotify.client_id_desc")}
          titleKey="settings.spotify.client_id_title"
          descKey="settings.spotify.client_id_desc"
          searchQuery={searchQuery}
          control={
            <TextInput
              size="sm"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder="Spotify Client ID"
              spellCheck={false}
              className="w-[210px] !rounded-full !border-border-alpha-14 !bg-fill !px-[12px]"
            />
          }
        />
        <SettingRow
          title={t("settings.spotify.redirect_title") || "Redirect URI"}
          description={t("settings.spotify.redirect_desc")}
          titleKey="settings.spotify.redirect_title"
          descKey="settings.spotify.redirect_desc"
          searchQuery={searchQuery}
          control={
            <div className="flex flex-wrap items-center justify-end gap-[6px]">
              <code className="rounded bg-fill-strong px-[8px] py-[5px] text-caption text-text-secondary">
                {REDIRECT_URI}
              </code>
              <button
                type="button"
                onClick={() => void copyRedirectUri()}
                aria-label={
                  copied
                    ? t("settings.spotify.copied")
                    : t("settings.spotify.copy_redirect")
                }
                title={
                  copied
                    ? t("settings.spotify.copied")
                    : t("settings.spotify.copy_redirect")
                }
                className="inline-flex h-[30px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-alpha-14 bg-fill text-text-secondary transition-colors hover:bg-fill-hover hover:text-text-primary"
              >
                {copied ? <LuCheck size={14} /> : <LuCopy size={14} />}
              </button>
            </div>
          }
        />
        {!searchQuery?.trim() ? (
          <div className="px-[7px] pb-[7px]">
            <button
              type="button"
              onClick={() => setShowGuide((value) => !value)}
              aria-expanded={showGuide}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-[10px] rounded-[12px] border-0 bg-transparent px-[12px] py-[10px] text-left transition-colors hover:bg-fill"
            >
              <span className="flex items-center gap-[8px] text-label font-[500] text-text-primary">
                <LuBookOpen size={15} className="text-text-secondary" />
                {t("settings.spotify.guide_title")}
              </span>
              <LuChevronDown
                size={15}
                className={`shrink-0 text-text-tertiary transition-transform ${
                  showGuide ? "rotate-180" : ""
                }`}
              />
            </button>
            {showGuide ? (
              <div className="mt-[6px] rounded-[12px] border border-border-alpha-14 bg-fill p-[14px]">
                <p className="m-0 text-caption leading-[18px] text-text-secondary">
                  {t("settings.spotify.guide_intro")}
                </p>
                <ol className="m-0 mt-[12px] flex list-none flex-col gap-[10px] p-0">
                  {guideSteps.map((step, index) => (
                    <li key={step} className="flex gap-[10px]">
                      <span className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-fill-strong text-[11px] font-[600] text-text-secondary">
                        {index + 1}
                      </span>
                      <span className="text-caption leading-[18px] text-text-secondary">
                        {step}
                      </span>
                    </li>
                  ))}
                </ol>
                <div className="mt-[12px] flex flex-wrap items-center gap-[8px]">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openExternalUrl(SPOTIFY_DASHBOARD_URL)}
                  >
                    <LuExternalLink size={14} />
                    {t("settings.spotify.guide_open_dashboard")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openExternalUrl(SPOTIFY_APPS_DOCS_URL)}
                  >
                    <LuBookOpen size={14} />
                    {t("settings.spotify.guide_official")}
                  </Button>
                </div>
                <p className="m-0 mt-[10px] text-[11px] leading-[16px] text-text-tertiary">
                  {t("settings.spotify.guide_note")}
                </p>
                <p className="m-0 mt-[4px] text-[11px] leading-[16px] text-text-tertiary">
                  {t("settings.spotify.guide_secret")}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
        {progress || error ? (
          <p className="m-0 px-[12px] pb-[10px] text-caption text-accent-secondary">
            {error || progress}
          </p>
        ) : null}
      </SettingSection>
    </div>
  );
}
