import { useLayoutEffect, useSyncExternalStore } from "react";
import { catalogFor } from "./catalog";
import { applyDocumentLocale, detectLocale, writeStoredLocale, type Locale } from "./locale";

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads storage and the browser language on every call, so a fresh render sees a cleared choice. */
export function getLocale(): Locale {
  return detectLocale();
}

export function setLocale(next: Locale): void {
  writeStoredLocale(next);
  applyDocumentLocale(next);
  emit();
}

export function useI18n() {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  useLayoutEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);
  return { locale, setLocale, t: catalogFor(locale) };
}
