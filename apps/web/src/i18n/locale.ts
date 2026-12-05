/**
 * Locale for the web UI. `he` is the Hebrew draft, `ru` is the current Russian copy.
 * Choice is stored in localStorage. With no choice, a browser language that starts
 * with `he` selects Hebrew; every other language stays Russian.
 */

export const LOCALES = ["he", "ru"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_STORAGE_KEY = "levex.locale";

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "he" || value === "ru";
}

export function browserLocale(language: string | undefined): Locale {
  return (language ?? "").toLowerCase().startsWith("he") ? "he" : "ru";
}

export function readStoredLocale(storage: Pick<Storage, "getItem"> | null): Locale | null {
  try {
    const stored = storage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Stored choice, otherwise the browser language. */
export function detectLocale(language?: string, storage: Pick<Storage, "getItem"> | null = safeStorage()): Locale {
  return readStoredLocale(storage) ?? browserLocale(language ?? (typeof navigator !== "undefined" ? navigator.language : ""));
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
