import { useState, useEffect } from "react";
import { useTheme } from "next-themes";
import { useTranslation, LOCALE_OPTIONS } from "@/languages";
import {
  MenuSelect,
  Slider,
  ToggleSwitch,
  type SelectOption,
} from "@/shared/ui";
import { revealThemeChange } from "@/shared/lib";
import { SettingBlock, SettingRow, SettingSection } from "../controls";
import { ThemeCard } from "./ThemeCard";
import {
  BACKGROUND_STYLES,
  useBackgroundStyleStore,
  type BackgroundStyle,
} from "@/features/visuals";

export function AppearanceTab({ searchQuery }: { searchQuery?: string }) {
  const { t, locale, setLocale } = useTranslation();
  const [mounted, setMounted] = useState(false);
  const { theme, setTheme } = useTheme();
  const electron = typeof window !== "undefined" ? window.gearmusicElectron : null;
  const [rememberWindowBounds, setRememberWindowBounds] = useState(false);
  const [closeToTray, setCloseToTray] = useState(true);
  const backgroundStyle = useBackgroundStyleStore((state) => state.style);
  const setBackgroundStyle = useBackgroundStyleStore((state) => state.setStyle);
  const coverBlur = useBackgroundStyleStore((state) => state.blur);
  const setCoverBlur = useBackgroundStyleStore((state) => state.setBlur);
  const coverVisibility = useBackgroundStyleStore((state) => state.visibility);
  const setCoverVisibility = useBackgroundStyleStore(
    (state) => state.setVisibility,
  );
  const coverMotion = useBackgroundStyleStore((state) => state.motion);
  const setCoverMotion = useBackgroundStyleStore((state) => state.setMotion);
  const backgroundOptions: SelectOption<BackgroundStyle>[] =
    BACKGROUND_STYLES.map((value) => ({
      value,
      label: t(`settings.background.${value}`),
    }));

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    electron
      ?.getRememberWindowBounds?.()
      .then((enabled) => {
        if (!cancelled) setRememberWindowBounds(enabled);
      })
      .catch(() => {});
    electron
      ?.getCloseToTray?.()
      .then((enabled) => {
        if (!cancelled) setCloseToTray(enabled);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [electron]);

  const changeRememberWindowBounds = (enabled: boolean) => {
    setRememberWindowBounds(enabled);
    electron
      ?.setRememberWindowBounds?.(enabled)
      .then(setRememberWindowBounds)
      .catch(() => setRememberWindowBounds(!enabled));
  };

  const changeCloseToTray = (enabled: boolean) => {
    setCloseToTray(enabled);
    electron
      ?.setCloseToTray?.(enabled)
      .then(setCloseToTray)
      .catch(() => setCloseToTray(!enabled));
  };

  return (
    <SettingSection>
      <SettingRow
        title={t("settings.language.label")}
        description={t("settings.language.description")}
        titleKey="settings.language.label"
        descKey="settings.language.description"
        searchQuery={searchQuery}
        control={
          mounted ? (
            <MenuSelect
              options={LOCALE_OPTIONS}
              value={locale}
              onChange={setLocale}
              className="min-w-[130px]"
              aria-label={t("settings.language.label")}
            />
          ) : (
            <span />
          )
        }
      />

      <SettingBlock
        title={t("settings.theme.title")}
        description={t("settings.theme.description")}
        titleKey="settings.theme.title"
        descKey="settings.theme.description"
        searchQuery={searchQuery}
      >
        {mounted ? (
          <div className="grid grid-cols-3 gap-[10px]">
            {(
              [
                { value: "system", label: t("settings.theme.system") },
                { value: "light", label: t("settings.theme.light") },
                { value: "dark", label: t("settings.theme.dark") },
              ] as const
            ).map((item) => {
              return (
                <ThemeCard
                  key={item.value}
                  mode={item.value}
                  label={item.label}
                  active={theme === item.value}
                  onSelect={(event) =>
                    revealThemeChange(() => setTheme(item.value), {
                      x: event.clientX,
                      y: event.clientY,
                    })
                  }
                />
              );
            })}
          </div>
        ) : null}
      </SettingBlock>

      <SettingRow
        title={t("settings.background.title")}
        description={t("settings.background.description")}
        titleKey="settings.background.title"
        descKey="settings.background.description"
        searchQuery={searchQuery}
        control={
          <MenuSelect
            options={backgroundOptions}
            value={backgroundStyle}
            onChange={setBackgroundStyle}
            className="min-w-[130px]"
            aria-label={t("settings.background.title")}
          />
        }
      />

      <SettingRow
        title={t("settings.background.blur_title")}
        description={t("settings.background.blur_description")}
        titleKey="settings.background.blur_title"
        descKey="settings.background.blur_description"
        searchQuery={searchQuery}
        control={
          <Slider
            value={coverBlur}
            onChange={setCoverBlur}
            min={0}
            max={80}
            unit="px"
            ariaLabel={t("settings.background.blur_title")}
            className="w-[180px]"
          />
        }
      />

      <SettingRow
        title={t("settings.background.visibility_title")}
        description={t("settings.background.visibility_description")}
        titleKey="settings.background.visibility_title"
        descKey="settings.background.visibility_description"
        searchQuery={searchQuery}
        control={
          <Slider
            value={coverVisibility}
            onChange={setCoverVisibility}
            min={0}
            max={100}
            unit="%"
            ariaLabel={t("settings.background.visibility_title")}
            className="w-[180px]"
          />
        }
      />

      <SettingRow
        title={t("settings.background.motion_title")}
        description={t("settings.background.motion_description")}
        titleKey="settings.background.motion_title"
        descKey="settings.background.motion_description"
        searchQuery={searchQuery}
        control={
          <ToggleSwitch checked={coverMotion} onChange={setCoverMotion} />
        }
      />

      {electron?.setRememberWindowBounds ? (
        <SettingRow
          title={t("settings.remember_window_bounds.title")}
          description={t("settings.remember_window_bounds.description")}
          titleKey="settings.remember_window_bounds.title"
          descKey="settings.remember_window_bounds.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={rememberWindowBounds}
              onChange={changeRememberWindowBounds}
            />
          }
        />
      ) : null}

      {electron?.setCloseToTray ? (
        <SettingRow
          title={t("settings.close_to_tray.title")}
          description={t("settings.close_to_tray.description")}
          titleKey="settings.close_to_tray.title"
          descKey="settings.close_to_tray.description"
          searchQuery={searchQuery}
          control={
            <ToggleSwitch
              checked={closeToTray}
              onChange={changeCloseToTray}
            />
          }
        />
      ) : null}
    </SettingSection>
  );
}
