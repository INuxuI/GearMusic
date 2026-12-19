import { useState, useRef, useEffect, useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Refresh1Line } from "@mingcute/react";
import { useTranslation } from "@/languages";
import {
  useOverlaySettingsStore,
  type OverlayPosition,
  type OverlayTheme,
  getEnglishKeyFromEvent,
  normalizeShortcutToEnglish,
} from "@/features/overlay";
import { useShortcutsStore } from "@/features/shortcuts";
import { acquireEscapeGuard } from "@/shared/utils/escapeGuard";
import { MenuSelect, ToggleSwitch, Tooltip } from "@/shared/ui";
import { SettingRow, SettingSection, SegmentedControl } from "../controls";

const POSITION_CONFIG = [
  {
    value: "top-left" as const,
    key: "settings.overlay.position.top_left",
    fallback: "Top Left",
  },
  {
    value: "top-center" as const,
    key: "settings.overlay.position.top_center",
    fallback: "Top Middle",
  },
  {
    value: "top-right" as const,
    key: "settings.overlay.position.top_right",
    fallback: "Top Right",
  },
] as const;

const THEME_OPTIONS: { value: OverlayTheme; key: string }[] = [
  { value: "classic", key: "settings.overlay.theme.classic" },
  { value: "cover", key: "settings.overlay.theme.cover" },
  { value: "glass", key: "settings.overlay.theme.glass" },
  { value: "minimal", key: "settings.overlay.theme.minimal" },
  { value: "neon", key: "settings.overlay.theme.neon" },
];

const DEFAULT_SHORTCUT = "Alt+Shift+O";

type RecordingTarget = "toggle" | "lock";

function formatAcceleratorForDisplay(accelerator: string): string {
  if (!accelerator) return "None";
  return accelerator
    .split("+")
    .map((p) => {
      if (p === "Control" || p === "CommandOrControl") return "Ctrl";
      if (p === "Command") return "Cmd";
      return p;
    })
    .join(" + ");
}

export function OverlayTab({ searchQuery }: { searchQuery?: string }) {
  const { t } = useTranslation();

  const enabled = useOverlaySettingsStore((s) => s.enabled);
  const setEnabled = useOverlaySettingsStore((s) => s.setEnabled);

  const position = useOverlaySettingsStore((s) => s.position);
  const setPosition = useOverlaySettingsStore((s) => s.setPosition);

  const positionOptions = useMemo(
    () =>
      POSITION_CONFIG.map((opt) => ({
        value: opt.value,
        label: t(opt.key) || opt.fallback,
      })),
    [t],
  );

  const theme = useOverlaySettingsStore((s) => s.theme);
  const setTheme = useOverlaySettingsStore((s) => s.setTheme);
  const themeOptions = useMemo(
    () => THEME_OPTIONS.map((opt) => ({ value: opt.value, label: t(opt.key) })),
    [t],
  );

  const shortcut = useOverlaySettingsStore((s) => s.shortcut);
  const setShortcut = useOverlaySettingsStore((s) => s.setShortcut);
  const lockShortcut = useOverlaySettingsStore((s) => s.lockShortcut);
  const setLockShortcut = useOverlaySettingsStore((s) => s.setLockShortcut);

  const autoShowOnMinimize = useOverlaySettingsStore(
    (s) => s.autoShowOnMinimize,
  );
  const setAutoShowOnMinimize = useOverlaySettingsStore(
    (s) => s.setAutoShowOnMinimize,
  );

  const alwaysOnTop = useOverlaySettingsStore((s) => s.alwaysOnTop);
  const setAlwaysOnTop = useOverlaySettingsStore((s) => s.setAlwaysOnTop);

  const [recordingTarget, setRecordingTarget] =
    useState<RecordingTarget | null>(null);
  const isRecording = recordingTarget !== null;
  const [heldModifiers, setHeldModifiers] = useState<string[]>([]);
  const recordButtonRef = useRef<HTMLButtonElement>(null);
  const lockRecordButtonRef = useRef<HTMLButtonElement>(null);

  // Suspend the registered global hotkeys while recording. Otherwise the OS
  // swallows the key combo that is already bound (e.g. pressing the current
  // shortcut again) and the recorder never receives it, so it can't be saved.
  useEffect(() => {
    useShortcutsStore.getState().setIsRecording(isRecording);
    // Esc cancels recording instead of closing the settings dialog
    const releaseEscape = isRecording ? acquireEscapeGuard() : null;
    return () => {
      releaseEscape?.();
      useShortcutsStore.getState().setIsRecording(false);
    };
  }, [isRecording]);

  useEffect(() => {
    if (!isRecording) {
      setHeldModifiers([]);
      return;
    }

    const updateModifiers = (e: KeyboardEvent) => {
      const parts: string[] = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      if (e.metaKey) parts.push("Cmd");
      setHeldModifiers(parts);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setHeldModifiers([]);
        setRecordingTarget(null);
        return;
      }

      updateModifiers(e);

      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
        return;
      }

      const englishKey = getEnglishKeyFromEvent(e);
      if (!englishKey) {
        return;
      }

      const hasModifier = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey;
      const isFKey = /^F\d{1,2}$/i.test(englishKey);

      if (!hasModifier && !isFKey) {
        return;
      }

      const parts: string[] = [];
      if (e.ctrlKey) parts.push("Control");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      if (e.metaKey) parts.push("Command");
      parts.push(englishKey);

      const normalized = normalizeShortcutToEnglish(parts.join("+"));
      if (normalized) {
        if (recordingTarget === "lock") {
          setLockShortcut(normalized);
        } else {
          setShortcut(normalized);
          useShortcutsStore
            .getState()
            .setGlobalShortcut("toggleOverlay", normalized);
        }
        setHeldModifiers([]);
        setRecordingTarget(null);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      updateModifiers(e);
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (
        recordButtonRef.current &&
        !recordButtonRef.current.contains(e.target as Node) &&
        lockRecordButtonRef.current &&
        !lockRecordButtonRef.current.contains(e.target as Node)
      ) {
        setHeldModifiers([]);
        setRecordingTarget(null);
      }
    };

    const handleWindowBlur = () => {
      setHeldModifiers([]);
      setRecordingTarget(null);
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [isRecording, recordingTarget, setShortcut, setLockShortcut]);

  return (
    <SettingSection>
      <SettingRow
        title={t("settings.overlay.enabled.title") || "Enable overlay"}
        description={
          t("settings.overlay.enabled.description") ||
          "Show a floating miniature player above other windows."
        }
        explained
        titleKey="settings.overlay.enabled.title"
        descKey="settings.overlay.enabled.description"
        searchQuery={searchQuery}
        control={<ToggleSwitch checked={enabled} onChange={setEnabled} />}
      />

      <div
        className={
          enabled
            ? "flex flex-col transition-all duration-200"
            : "flex flex-col opacity-40 grayscale pointer-events-none select-none transition-all duration-200"
        }
      >
        <SettingRow
          title={t("settings.overlay.position.title") || "Position"}
          description={
            t("settings.overlay.position.description") ||
            "Choose where the overlay appears on your desktop."
          }
          titleKey="settings.overlay.position.title"
          descKey="settings.overlay.position.description"
          searchQuery={searchQuery}
          control={
            <SegmentedControl<OverlayPosition>
              options={positionOptions}
              value={position}
              onChange={setPosition}
              disabled={!enabled}
              ariaLabel="Overlay Position"
            />
          }
        />

        <SettingRow
          title={t("settings.overlay.shortcut.title") || "Global shortcut"}
          description={
            t("settings.overlay.shortcut.description") ||
            "Toggle the desktop overlay from any application across the system."
          }
          titleKey="settings.overlay.shortcut.title"
          descKey="settings.overlay.shortcut.description"
          searchQuery={searchQuery}
          control={
            <div className="flex items-center gap-1.5">
              <AnimatePresence>
                {shortcut !== DEFAULT_SHORTCUT && enabled && (
                  <Tooltip
                    content={
                      t("settings.overlay.shortcut.reset") ||
                      "Reset to Alt+Shift+O"
                    }
                    side="top"
                    sideOffset={6}
                  >
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{ duration: 0.1, ease: "easeOut" }}
                      aria-label={
                        t("settings.overlay.shortcut.reset") || "Reset shortcut"
                      }
                      onClick={() => {
                        setHeldModifiers([]);
                        setRecordingTarget(null);
                        setShortcut(DEFAULT_SHORTCUT);
                        useShortcutsStore
                          .getState()
                          .setGlobalShortcut("toggleOverlay", DEFAULT_SHORTCUT);
                      }}
                      className="h-[30px] w-[30px] rounded-full border border-border-alpha-14 bg-fill outline-none flex items-center justify-center hover:bg-fill-hover text-text-secondary hover:text-text-primary backdrop-blur-[18px] transition-colors cursor-pointer select-none active:scale-[0.95]"
                    >
                      <Refresh1Line size={15} />
                    </motion.button>
                  </Tooltip>
                )}
              </AnimatePresence>

              <button
                ref={recordButtonRef}
                type="button"
                disabled={!enabled}
                onClick={() => {
                  if (enabled) {
                    setHeldModifiers([]);
                    setRecordingTarget((prev) =>
                      prev === "toggle" ? null : "toggle",
                    );
                  }
                }}
                className={`h-[30px] px-3 rounded-full border text-[11.5px] font-medium transition-colors flex items-center justify-center outline-none select-none backdrop-blur-[18px] ${
                  !enabled
                    ? "border-border-alpha-14 bg-fill text-text-tertiary cursor-not-allowed opacity-50"
                    : recordingTarget === "toggle"
                      ? heldModifiers.length > 0
                        ? "border-border-alpha-14 bg-fill-strong text-text-primary cursor-pointer"
                        : "border-border-alpha-14 bg-fill-strong text-text-secondary cursor-pointer"
                      : "border-border-alpha-14 bg-fill hover:bg-fill-hover text-text-primary cursor-pointer active:scale-[0.99]"
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {recordingTarget === "toggle" ? (
                    <motion.span
                      key={
                        heldModifiers.length > 0
                          ? heldModifiers.join("+")
                          : "waiting"
                      }
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.08, ease: "easeOut" }}
                      className={
                        heldModifiers.length > 0
                          ? "leading-none"
                          : "tracking-widest leading-none"
                      }
                    >
                      {heldModifiers.length > 0
                        ? `${heldModifiers.join(" + ")} + ...`
                        : "···"}
                    </motion.span>
                  ) : (
                    <motion.span
                      key="display"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.1, ease: "easeOut" }}
                      className="leading-none"
                    >
                      {formatAcceleratorForDisplay(shortcut)}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            </div>
          }
        />

        <SettingRow
          title={t("settings.overlay.theme.title") || "Appearance"}
          description={
            t("settings.overlay.theme.description") ||
            "Choose the visual style of the overlay."
          }
          titleKey="settings.overlay.theme.title"
          descKey="settings.overlay.theme.description"
          searchQuery={searchQuery}
          control={
            <MenuSelect<OverlayTheme>
              options={themeOptions}
              value={theme}
              onChange={setTheme}
              disabled={!enabled}
              aria-label={t("settings.overlay.theme.title") || "Appearance"}
              className="min-w-[150px]"
            />
          }
        />

        <SettingRow
          title={t("settings.overlay.lock_shortcut.title") || "Lock overlay"}
          description={
            t("settings.overlay.lock_shortcut.description") ||
            "Bind a key that makes the mouse pass through the overlay so games keep focus. Press it again to unlock."
          }
          titleKey="settings.overlay.lock_shortcut.title"
          descKey="settings.overlay.lock_shortcut.description"
          searchQuery={searchQuery}
          control={
            <div className="flex items-center gap-1.5">
              <button
                ref={lockRecordButtonRef}
                type="button"
                disabled={!enabled}
                onClick={() => {
                  if (enabled) {
                    setHeldModifiers([]);
                    setRecordingTarget((prev) =>
                      prev === "lock" ? null : "lock",
                    );
                  }
                }}
                className={`h-[30px] px-3 rounded-full border text-[11.5px] font-medium transition-colors flex items-center justify-center outline-none select-none backdrop-blur-[18px] ${
                  !enabled
                    ? "border-border-alpha-14 bg-fill text-text-tertiary cursor-not-allowed opacity-50"
                    : recordingTarget === "lock"
                      ? "border-border-alpha-14 bg-fill-strong text-text-secondary cursor-pointer"
                      : "border-border-alpha-14 bg-fill hover:bg-fill-hover text-text-primary cursor-pointer active:scale-[0.99]"
                }`}
              >
                {recordingTarget === "lock"
                  ? heldModifiers.length > 0
                    ? `${heldModifiers.join(" + ")} + ...`
                    : "···"
                  : formatAcceleratorForDisplay(lockShortcut)}
              </button>
            </div>
          }
        />

        <SettingRow
          title={
            t("settings.overlay.auto_show_on_minimize.title") ||
            "Auto-show on minimize"
          }
          description={
            t("settings.overlay.auto_show_on_minimize.description") ||
            "Automatically show the overlay when GearMusic is minimized."
          }
          titleKey="settings.overlay.auto_show_on_minimize.title"
          descKey="settings.overlay.auto_show_on_minimize.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={autoShowOnMinimize}
              onChange={setAutoShowOnMinimize}
              disabled={!enabled}
            />
          }
        />

        <SettingRow
          title={t("settings.overlay.always_on_top.title") || "Always on top"}
          description={
            t("settings.overlay.always_on_top.description") ||
            "Keep the overlay floating above other windows."
          }
          titleKey="settings.overlay.always_on_top.title"
          descKey="settings.overlay.always_on_top.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={alwaysOnTop}
              onChange={setAlwaysOnTop}
              disabled={!enabled}
            />
          }
        />
      </div>
    </SettingSection>
  );
}

export default OverlayTab;
