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

/** The two UI languages. A catalog value is required for each one. */
export type Locale = "ru" | "he";

/** Both languages, same shape. A key only in `ru` or only in `he` does not typecheck. */
export type ByLocale<T> = { [L in Locale]: T };
