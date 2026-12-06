import en from "./locales/en.json";
import { SUPPORTED_LOCALES, type Locale } from "./locale";

type LocaleModule = { default: Record<string, unknown> };
type LazyLocale = Exclude<Locale, "en">;

// English is the fallback dictionary and always ships with the shell. Every
// other locale is a separate chunk loaded on demand (or during idle time), so
// startup does not pay for ten translation files the user may never read.
export const translations: Partial<Record<Locale, Record<string, unknown>>> = {
  en,
};

const loaders: Record<LazyLocale, () => Promise<LocaleModule>> = {
  ru: () => import("./locales/ru.json"),
  uk: () => import("./locales/uk.json"),
  es: () => import("./locales/es.json"),
  de: () => import("./locales/de.json"),
  it: () => import("./locales/it.json"),
  fr: () => import("./locales/fr.json"),
  pl: () => import("./locales/pl.json"),
  tr: () => import("./locales/tr.json"),
  pt: () => import("./locales/pt.json"),
  id: () => import("./locales/id.json"),
};

const pending = new Map<Locale, Promise<void>>();

export function loadLocale(locale: Locale): Promise<void> {
  if (locale === "en" || translations[locale]) return Promise.resolve();
  let promise = pending.get(locale);
  if (!promise) {
    promise = loaders[locale]()
      .then((module) => {
        translations[locale] = module.default;
      })
      .finally(() => {
        pending.delete(locale);
      });
    pending.set(locale, promise);
  }
  return promise;
}

export function loadAllLocales(): Promise<void> {
  return Promise.all(SUPPORTED_LOCALES.map(loadLocale)).then(() => undefined);
}
