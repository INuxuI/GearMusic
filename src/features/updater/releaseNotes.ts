import type { Locale } from "@/languages/locale";

const NOTES_SECTION = /<!--\s*notes:([a-z]{2,3})\s*\r?\n([\s\S]*?)-->/gi;

/**
 * Release bodies can carry one hidden notes block per language:
 *
 * <!-- notes:fr
 * - Correction des playlists d'album
 * -->
 *
 * The selected language wins, English is the fallback, and bodies without
 * sections keep their existing text. HTML comments stay invisible on GitHub.
 */
export function selectReleaseNotes(
  body: string | undefined,
  locale: Locale,
): string | undefined {
  if (!body) return undefined;

  const sections = new Map<string, string>();
  for (const match of body.matchAll(NOTES_SECTION)) {
    const code = match[1].toLowerCase();
    const text = match[2].trim();
    if (text && !sections.has(code)) {
      sections.set(code, text);
    }
  }

  return (
    sections.get(locale) ?? sections.get("en") ?? (body.trim() || undefined)
  );
}
