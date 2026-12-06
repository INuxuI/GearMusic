import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
import { type Locale, getStoredLocale, storeLocale } from "./locale";
import { loadLocale } from "./data";
import { createTranslatorSync, type TFunction } from "./translator";

interface I18nContextValue {
  locale: Locale;
  t: TFunction;
  setLocale: (locale: Locale) => void;
  loading: boolean;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [loading, setLoading] = useState(false);

  const setLocale = useCallback(
    (newLocale: Locale) => {
      if (newLocale === locale) return;
      // The current locale stays active until its dictionary is ready, so the
      // UI never flips to untranslated keys during the switch.
      setLoading(true);
      void loadLocale(newLocale)
        .then(() => {
          storeLocale(newLocale);
          setLocaleState(newLocale);
        })
        .catch((error) => {
          console.warn("[i18n] locale could not be loaded", error);
        })
        .finally(() => setLoading(false));
    },
    [locale],
  );

  const t: TFunction = useMemo(() => createTranslatorSync(locale), [locale]);

  const value = useMemo(
    () => ({ locale, t, setLocale, loading }),
    [locale, t, setLocale, loading],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    // fallback gracefully so components never crash during hmr or outside provider
    const locale = getStoredLocale();
    return {
      locale,
      t: createTranslatorSync(locale),
      setLocale: storeLocale,
      loading: false,
    };
  }
  return ctx;
}
