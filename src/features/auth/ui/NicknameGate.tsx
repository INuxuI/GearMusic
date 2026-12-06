import { useEffect, useState } from "react";
import { useTranslation } from "@/languages";
import { cn } from "@/shared/lib";
import TextInput from "@/shared/ui/TextInput";
import WindowControls from "@/features/navigation/ui/WindowControls";
import { useWindowState } from "@/features/navigation/hooks/useWindowState";
import { useLocalProfile } from "@/features/profile/store/localProfileStore";
import { useAuth } from "@/features/social/useAuth";
import { promptYoutubeSyncAfterAuth } from "@/features/youtube-auth/lib/promptYoutubeSync";
import LoginBrandPanel from "./LoginBrandPanel";
import LoginBackdrop from "./LoginBackdrop";

export function NicknameGate() {
  const { t } = useTranslation();
  const { isEdgeToEdge } = useWindowState();
  const setNickname = useLocalProfile((state) => state.setNickname);
  const { signIn, signUp } = useAuth();

  const [tab, setTab] = useState<"local" | "account">("account");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [value, setValue] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pseudo, setPseudo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const showAccount = () => setTab("account");
    window.addEventListener("gearmusic:show-account", showAccount);
    return () => window.removeEventListener("gearmusic:show-account", showAccount);
  }, []);

  const localizeError = (message: string): string => {
    const text = message.toLowerCase();
    if (text.includes("username_taken"))
      return t("login.errors.username_taken") || message;
    if (text.includes("invalid_username"))
      return t("login.errors.username_invalid") || message;
    if (
      text.includes("invalid login credentials") ||
      text.includes("invalid credentials") ||
      text.includes("pseudo introuvable")
    )
      return t("login.errors.invalid_credentials");
    if (text.includes("email not confirmed"))
      return t("login.errors.email_not_confirmed") || message;
    if (text.includes("rate limit") || text.includes("too many"))
      return t("login.errors.rate_limit") || message;
    if (text.includes("already registered") || text.includes("already in use"))
      return t("login.errors.email_already_used");
    if (text.includes("failed to fetch") || text.includes("network"))
      return t("login.errors.server_unavailable");
    return message;
  };

  const submitAccount = async () => {
    setBusy(true);
    setError(null);
    const message =
      mode === "login"
        ? await signIn(email, password)
        : await signUp(email, password, pseudo.trim());
    if (message) {
      setError(localizeError(message));
      setBusy(false);
      return;
    }
    // The auth store restores the account pseudo as the local nickname.
    setBusy(false);
    promptYoutubeSyncAfterAuth();
  };

  return (
    <main
      className={cn(
        "relative flex h-full w-full items-center justify-center overflow-hidden bg-bg-primary",
        isEdgeToEdge
          ? "rounded-none border-0"
          : "rounded-item border border-border-primary",
      )}
    >
      <LoginBackdrop edgeToEdge={isEdgeToEdge} />
      <WindowControls variant="glass" isFullscreen />

      <section className="relative z-10 mx-4 my-auto grid max-h-[calc(100%-48px)] w-full max-w-[780px] grid-cols-[300px_1fr] gap-[8px] overflow-y-auto rounded-panel border border-border-primary bg-bg-panel p-[8px]">
        <LoginBrandPanel
          title={t("auth.nickname_title") || "Bienvenue sur GearMusic"}
          subtitle={
            t("auth.nickname_subtitle") ||
            "Choisis un pseudo pour commencer à écouter."
          }
        />

        <div className="flex w-full flex-col justify-center px-[28px] pb-[22px] pt-[26px]">
          {tab === "local" ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setNickname(value);
              }}
              className="flex flex-col gap-[14px]"
            >
              <label
                htmlFor="nickname-input"
                className="text-label font-[500] text-text-secondary"
              >
                {t("auth.nickname_label") || "Pseudo"}
              </label>
              <TextInput
                id="nickname-input"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder={t("auth.nickname_placeholder") || "Ton pseudo"}
                autoFocus
              />
              <button
                type="submit"
                disabled={!value.trim()}
                className="h-[40px] w-full cursor-pointer rounded-[10px] border-0 bg-btn-primary-bg text-[13.5px] font-[500] text-btn-primary-text transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("auth.nickname_continue") || "Continuer"}
              </button>
              <button
                type="button"
                onClick={() => setTab("account")}
                className="mx-auto h-[24px] cursor-pointer rounded-[8px] border-0 bg-transparent px-[8px] text-[11.5px] text-text-tertiary transition-colors hover:text-text-primary"
              >
                {t("auth.sign_in") || "Sign in"}
              </button>
            </form>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void submitAccount();
              }}
              className="flex flex-col gap-[12px]"
            >
              <div className="flex gap-[6px]">
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className={cn(
                    "h-[30px] flex-1 cursor-pointer rounded-[9px] border-0 text-[12px]",
                    mode === "login"
                      ? "bg-fill-strong text-text-primary"
                      : "bg-transparent text-text-tertiary",
                  )}
                >
                  {t("auth.sign_in")}
                </button>
                <button
                  type="button"
                  onClick={() => setMode("register")}
                  className={cn(
                    "h-[30px] flex-1 cursor-pointer rounded-[9px] border-0 text-[12px]",
                    mode === "register"
                      ? "bg-fill-strong text-text-primary"
                      : "bg-transparent text-text-tertiary",
                  )}
                >
                  {t("auth.create_account")}
                </button>
              </div>

              <TextInput
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  mode === "register"
                    ? "Email"
                    : t("auth.email_or_pseudo") || "Email or username"
                }
              />
              <TextInput
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("login.label_password") || "Password"}
                rightSlot={
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword
                        ? t("login.hide_password") || "Hide password"
                        : t("login.show_password") || "Show password"
                    }
                    title={
                      showPassword
                        ? t("login.hide_password") || "Hide password"
                        : t("login.show_password") || "Show password"
                    }
                    className="flex cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-text-tertiary hover:text-text-primary"
                  >
                    {showPassword ? (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden
                      >
                        <path d="M2 2l20 20" />
                        <path d="M6.7 6.7C4 8.4 2 12 2 12s3.5 7 10 7c2 0 3.8-.6 5.3-1.5" />
                        <path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-3 3.7" />
                        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                      </svg>
                    ) : (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden
                      >
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                }
              />
              {mode === "register" ? (
                <TextInput
                  value={pseudo}
                  onChange={(e) => setPseudo(e.target.value)}
                  placeholder={t("auth.pseudo") || "Username"}
                />
              ) : null}

              {error ? (
                <p className="m-0 text-[11px] text-red-400">{error}</p>
              ) : null}

              <button
                type="submit"
                disabled={
                  busy ||
                  !email ||
                  password.length < 6 ||
                  (mode === "register" && !pseudo.trim())
                }
                className="h-[40px] w-full cursor-pointer rounded-[10px] border-0 bg-btn-primary-bg text-[13.5px] font-[500] text-btn-primary-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy
                  ? "Patientez…"
                  : mode === "login"
                    ? t("auth.sign_in") || "Sign in"
                    : t("auth.create_account") || "Create account"}
              </button>
              <button
                type="button"
                onClick={() => setTab("local")}
                className="mx-auto h-[24px] cursor-pointer rounded-[8px] border-0 bg-transparent px-[8px] text-[11.5px] text-text-tertiary transition-colors hover:text-text-primary"
              >
                {t("auth.continue_local") || "Continue locally"}
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
