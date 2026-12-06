/**
 * Locale for the web UI. `he` is Hebrew, `ru` is Russian.
 * A saved choice in localStorage wins. Otherwise the first `ru`, `he`, or legacy `iw`
 * in `navigator.languages` wins. If neither language is listed, the page stays Russian.
 */
import type { Locale } from "./types";

export type { Locale } from "./types";

export const LOCALES = ["he", "ru"] as const satisfies readonly Locale[];

export const LOCALE_STORAGE_KEY = "levex.locale";

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "he" || value === "ru";
}

/** `he` / `he-IL`, and the legacy code `iw`. Anything else is not Hebrew. */
export function localeFromTag(tag: string | null | undefined): Locale | null {
  const primary = (tag ?? "").toLowerCase().split("-")[0] ?? "";
  if (primary === "he" || primary === "iw") return "he";
  if (primary === "ru") return "ru";
  return null;
}

/** First supported language in the list. Neither `ru` nor `he` means Russian. */
export function localeFromLanguages(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const locale = localeFromTag(tag);
    if (locale) return locale;
  }
  return "ru";
}

export function browserLocale(language: string | undefined): Locale {
  return localeFromTag(language ?? "") ?? "ru";
}

export function readStoredLocale(storage: Pick<Storage, "getItem"> | null): Locale | null {
  try {
    const stored = storage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Stored choice, otherwise the browser language list in order. */
export function detectLocale(language?: string, storage: Pick<Storage, "getItem"> | null = safeStorage()): Locale {
  const stored = readStoredLocale(storage);
  if (stored) return stored;
  if (language !== undefined) return browserLocale(language);
  const languages = typeof navigator !== "undefined" ? navigator.languages : undefined;
  const list = languages?.length
    ? languages
    : [typeof navigator !== "undefined" ? navigator.language : ""];
  return localeFromLanguages(list);
}

export function dirFor(locale: Locale): "rtl" | "ltr" {
  return locale === "he" ? "rtl" : "ltr";
}

/**
 * A block whose copy is still Russian. Inside a Hebrew page this keeps the
 * paragraph left-to-right, so «+10 XP» and «~5 мин» are not reordered.
 */
export const RU_BLOCK = { lang: "ru", dir: "ltr" } as const;

export function applyDocumentLocale(locale: Locale, root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null): void {
  if (!root) return;
  root.lang = locale;
  root.dir = dirFor(locale);
}

export function writeStoredLocale(locale: Locale, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* private mode: the choice still applies for this visit */
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
