import type { Locale } from "./locale";
import type { PluralCategory, PluralForms } from "./types";

const numbers = new Map<Locale, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();
const plurals = new Map<Locale, Intl.PluralRules>();

/** Digits for the active locale. Small integers stay plain (`50`, not grouped). */
export function formatNumber(value: number, locale: Locale): string {
  let format = numbers.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale);
    numbers.set(locale, format);
  }
  return format.format(value);
}

/**
 * A calendar value in the player's zone (Asia/Jerusalem), formatted for `locale`.
 * Callers pass the fields they want (`weekday`, `day`, `month`).
 */
export function formatDate(date: Date, locale: Locale, options: Intl.DateTimeFormatOptions): string {
  const key = `${locale}:${JSON.stringify(options)}`;
  let format = dates.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Jerusalem", ...options });
    dates.set(key, format);
  }
  return format.format(date);
}

export function pluralCategory(count: number, locale: Locale): PluralCategory {
  let rules = plurals.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    plurals.set(locale, rules);
  }
  const selected = rules.select(count);
  if (selected === "one" || selected === "two" || selected === "few" || selected === "many" || selected === "other") return selected;
  return "other";
}

export function fill(template: string, vars: Record<string, string | number>, locale: Locale): string {
  return template.replace(/\{(\w+)\}/g, (token, key: string) => {
    const value = vars[key];
    if (value === undefined) return token;
    return typeof value === "number" ? formatNumber(value, locale) : value;
  });
}

/** `{n}` is the count. Other placeholders are passed through {@link fill}. */
export function plural(forms: PluralForms, count: number, locale: Locale, extra: Record<string, string | number> = {}): string {
  const category = pluralCategory(count, locale);
  return fill(forms[category] || forms.other, { n: count, ...extra }, locale);
}
