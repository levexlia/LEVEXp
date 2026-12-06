/** The two UI languages. A catalog value is required for each one. */
export type Locale = "ru" | "he";

/** Both languages, same shape. A key only in `ru` or only in `he` does not typecheck. */
export type ByLocale<T> = { [L in Locale]: T };
