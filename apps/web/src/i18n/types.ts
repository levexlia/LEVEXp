/** Widen `as const` string literals to `string` while keeping every key. */
export type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends readonly (infer U)[]
      ? readonly Widen<U>[]
      : T extends object
        ? { [K in keyof T]: Widen<T[K]> }
        : T;

export type PluralCategory = "one" | "two" | "few" | "many" | "other";

export type PluralForms = Record<PluralCategory, string>;

export type { ByLocale, Locale } from "@levex/domain";
