import { createContext, useContext, type ReactNode } from "react";
import { catalogFor } from "./catalog";
import type { Catalog } from "./ru";
import type { Locale } from "./locale";
import { useI18n } from "./useI18n";

/**
 * A Russian island (`RU_BLOCK`) on a Hebrew page. Descendants that build
 * meta lines read Russian from here, not the page locale. Translated screens
 * (the map, «Сегодня») sit outside the provider and keep the page language.
 */
const BlockLocaleContext = createContext<Locale | null>(null);

export function RussianBlock({ children }: { children: ReactNode }) {
  return <BlockLocaleContext.Provider value="ru">{children}</BlockLocaleContext.Provider>;
}

/** Page locale, or Russian while inside {@link RussianBlock}. */
export function useBlockLocale(): { locale: Locale; t: Catalog } {
  const page = useI18n();
  const block = useContext(BlockLocaleContext);
  if (!block) return page;
  return { locale: block, t: catalogFor(block) };
}
