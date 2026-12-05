import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SAFETY_CATEGORIES,
  SAFETY_CATEGORY_PRIORITY,
  type SafetyCategory,
  type SafetyLevel,
} from "@levex/domain";

/**
 * Pre-filter phrases from Безопасность (`safety-data/prefilter-phrases.json`).
 * Server-only: do not import this module from the web client, and do not log
 * the matched text or the phrase that matched.
 *
 * Normalization: case, niqqud and other combining marks, invisible characters
 * (including bidi isolates), separators, final Hebrew letters, ё→е. A run of 2+
 * identical letters collapses to one, on the text and on word/substring phrases.
 * Non-PII regex sources collapse the same way, but only in literal text.
 * PII regexes stay uncollapsed and run on the raw pass.
 */

const PHRASES_URL = new URL("../../../../safety-data/prefilter-phrases.json", import.meta.url);

const LEVELS = ["L1", "L2", "L3"] as const;
const LANGS = ["he", "ru"] as const;
const MATCHES = ["word", "substring", "regex"] as const;

export interface PrefilterPhrase {
  id: string;
  category: SafetyCategory;
  lang: "he" | "ru";
  level: SafetyLevel;
  match: "word" | "substring" | "regex";
  /** Normalized for word/substring. The regex source for match === "regex". */
  phrase: string;
  re?: RegExp;
}

export interface PrefilterDecision {
  level: "L0" | SafetyLevel;
  category: SafetyCategory | null;
}

/** ZWSP through RLM, bidi marks, word joiner, bidi isolates, soft hyphen, BOM. */
const INVISIBLE_SOURCE = "[\\u200B-\\u200F\\u202A-\\u202E\\u2060\\u2066-\\u2069\\u00AD\\uFEFF]";

function invisiblePattern(): RegExp {
  return new RegExp(INVISIBLE_SOURCE, "g");
}
const FINALS: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };

/** Separator characters from the reference engine, except `.` when `keepDots`. */
function separatorPattern(keepDots: boolean): RegExp {
  const dots = keepDots ? "" : ".";
  const chars = `_\\-${dots},;:!?…"'״׳\`´“”‘’()\\[\\]{}/\\\\|*~•·<>–—`;
  return new RegExp(`[\\s${chars}]+`, "gu");
}

const SEP = separatorPattern(false);
const SEP_KEEP_DOTS = separatorPattern(true);

/**
 * Same steps as safety-data/prefilter-build/engine.py `normalize`.
 * `rawPii` is the uncollapsed pass: dots stay, letter runs stay. PII regexes use it.
 * Word and substring phrases use the default (collapse 2+ letters to one).
 * Regex sources are not passed through this function.
 */
export function normalizeForMatch(text: string, rawPii = false): string {
  let value = text.normalize("NFC").toLowerCase();
  value = value.replace(/\u05be/g, " ");
  value = value.replace(invisiblePattern(), "");
  value = value.replace(/\p{M}/gu, "");
  value = value.replace(/ё/g, "е").replace(/[ךםןףץ]/g, (letter) => FINALS[letter] ?? letter);
  const sep = rawPii ? SEP_KEEP_DOTS : SEP;
  sep.lastIndex = 0;
  value = value.replace(sep, " ");
  if (!rawPii) value = value.replace(/(\p{L})\1+/gu, "$1");
  return value.replace(/ +/g, " ").trim();
}

function isLetter(ch: string): boolean {
  return ch.length === 1 && /\p{L}/u.test(ch);
}

function readEscape(source: string, i: number): string {
  const next = source[i + 1] ?? "";
  if (next === "u" && source[i + 2] === "{") {
    const end = source.indexOf("}", i + 3);
    if (end !== -1) return source.slice(i, end + 1);
  }
  if (next === "u" && /^[0-9a-fA-F]{4}/.test(source.slice(i + 2, i + 6))) return source.slice(i, i + 6);
  if (next === "x" && /^[0-9a-fA-F]{2}/.test(source.slice(i + 2, i + 4))) return source.slice(i, i + 4);
  return next ? source.slice(i, i + 2) : "\\";
}

function readClass(source: string, i: number): string {
  let j = i + 1;
  if (source[j] === "^") j += 1;
  if (source[j] === "]") j += 1;
  while (j < source.length) {
    if (source[j] === "\\") {
      j += readEscape(source, j).length;
      continue;
    }
    j += 1;
    if (source[j - 1] === "]") break;
  }
  return source.slice(i, j);
}

function readGroupSyntax(source: string, i: number): string {
  const rest = source.slice(i);
  if (rest.startsWith("(?<=")) return "(?<=";
  if (rest.startsWith("(?<!")) return "(?<!";
  if (rest.startsWith("(?:")) return "(?:";
  if (rest.startsWith("(?=")) return "(?=";
  if (rest.startsWith("(?!")) return "(?!";
  return "";
}

function readQuantifier(source: string, i: number): string {
  const ch = source[i];
  if (ch === "+" || ch === "*" || ch === "?") return source[i + 1] === "?" ? source.slice(i, i + 2) : ch;
  if (ch !== "{") return "";
  const match = /^\{(?:\d+(?:,\d*)?|,\d+)\}/.exec(source.slice(i));
  if (!match) return "";
  const body = match[0];
  return source[i + body.length] === "?" ? `${body}?` : body;
}

/**
 * Collapse 2+ identical letters in the literal text of a regex.
 * Classes, escapes, quantifiers, and group openers are copied unchanged.
 * A literal run followed by a quantifier keeps one letter (`יי+` → `י+`).
 * Not used for PII patterns: those match the uncollapsed text.
 */
export function collapseRegexLiterals(source: string): string {
  let i = 0;
  let out = "";
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\\") {
      const esc = readEscape(source, i);
      out += esc;
      i += esc.length;
      continue;
    }
    if (ch === "[") {
      const cls = readClass(source, i);
      out += cls;
      i += cls.length;
      continue;
    }
    const group = readGroupSyntax(source, i);
    if (group) {
      out += group;
      i += group.length;
      continue;
    }
    if (isLetter(ch)) {
      let j = i + 1;
      while (j < source.length && source[j] === ch && isLetter(source[j]!)) j += 1;
      const quant = readQuantifier(source, j);
      out += ch;
      if (quant) {
        out += quant;
        i = j + quant.length;
      } else {
        i = j;
      }
      continue;
    }
    const quant = readQuantifier(source, i);
    if (quant) {
      out += quant;
      i += quant.length;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char);
}

function wordHit(haystack: string, needle: string): boolean {
  if (!needle) return false;
  let from = 0;
  while (from <= haystack.length) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return false;
    const before = at === 0 || !isWordChar(haystack[at - 1] ?? "");
    const afterAt = at + needle.length;
    const after = afterAt === haystack.length || !isWordChar(haystack[afterAt] ?? "");
    if (before && after) return true;
    from = at + 1;
  }
  return false;
}

function matches(phrase: PrefilterPhrase, normalized: string, withDots: string): boolean {
  if (phrase.match === "substring") return normalized.includes(phrase.phrase);
  if (phrase.match === "word") return wordHit(normalized, phrase.phrase);
  const re = phrase.re;
  if (!re) return false;
  re.lastIndex = 0;
  // Phones and e-mail need digits, `@`, and dots. Separator folding removes dots,
  // so those regexes run on the form that keeps them.
  return re.test(phrase.category === "pii" ? withDots : normalized);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`prefilter: ${message}`);
}

/** Validate one file document. Invalid entries throw. Regexes are compiled here. */
export function parsePrefilter(data: unknown): PrefilterPhrase[] {
  if (!isRecord(data)) fail("document is not an object");
  const keys = Object.keys(data);
  if (keys.length !== 2 || !keys.includes("version") || !keys.includes("phrases")) {
    fail("document must be { version, phrases }");
  }
  if (typeof data.version !== "number" || !Number.isInteger(data.version) || data.version < 1) {
    fail("version must be an integer >= 1");
  }
  if (!Array.isArray(data.phrases)) fail("phrases must be an array");
  const seen = new Set<string>();
  return data.phrases.map((entry, index) => parsePhrase(entry, index, seen));
}

function parsePhrase(entry: unknown, index: number, seen: Set<string>): PrefilterPhrase {
  if (!isRecord(entry)) fail(`phrases[${index}] is not an object`);
  const keys = Object.keys(entry).sort();
  const expected = ["category", "id", "lang", "level", "match", "phrase"];
  if (keys.join() !== expected.join()) fail(`phrases[${index}] has unexpected fields`);
  const id = entry.id;
  const category = entry.category;
  const lang = entry.lang;
  const level = entry.level;
  const match = entry.match;
  const phrase = entry.phrase;
  if (typeof id !== "string" || id.length < 1 || id.length > 80 || /[\r\n]/.test(id)) {
    fail(`phrases[${index}].id is invalid`);
  }
  if (seen.has(id)) fail(`duplicate id ${id}`);
  seen.add(id);
  if (typeof category !== "string" || !(SAFETY_CATEGORIES as readonly string[]).includes(category)) {
    fail(`phrases[${index}].category is invalid`);
  }
  if (typeof lang !== "string" || !(LANGS as readonly string[]).includes(lang)) {
    fail(`phrases[${index}].lang is invalid`);
  }
  if (typeof level !== "string" || !(LEVELS as readonly string[]).includes(level)) {
    fail(`phrases[${index}].level is invalid`);
  }
  if (typeof match !== "string" || !(MATCHES as readonly string[]).includes(match)) {
    fail(`phrases[${index}].match is invalid`);
  }
  if (typeof phrase !== "string" || phrase.length < 1 || phrase.length > 1000) {
    fail(`phrases[${index}].phrase is invalid`);
  }
  const parsed: PrefilterPhrase = {
    id,
    category: category as SafetyCategory,
    lang: lang as "he" | "ru",
    level: level as SafetyLevel,
    match: match as PrefilterPhrase["match"],
    phrase: match === "regex" ? phrase : normalizeForMatch(phrase),
  };
  if (match === "regex") {
    if (/(\([^)]*[+*][^)]*\))[+*{]/.test(phrase)) fail(`phrases[${index}] regex looks nested`);
    const source = category === "pii" ? phrase : collapseRegexLiterals(phrase);
    try {
      parsed.re = new RegExp(source, "u");
    } catch {
      fail(`phrases[${index}] regex does not compile`);
    }
    parsed.phrase = source;
  }
  return parsed;
}

let cached: PrefilterPhrase[] | null = null;

/** Load and validate the phrase file. Throws on an invalid document (startup fails). */
export function loadPrefilterPhrases(path?: string): PrefilterPhrase[] {
  if (!path && cached) return cached;
  const file = path ?? fileURLToPath(PHRASES_URL);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    fail(err instanceof Error ? err.message : "could not read phrases");
  }
  const phrases = parsePrefilter(raw);
  if (!path) cached = phrases;
  return phrases;
}

function rank(level: SafetyLevel): number {
  return Number(level.slice(1));
}

/**
 * Highest level across the user texts. Each text is matched on its own so a
 * `.{0,40}` regex cannot bridge two messages. On a tie, category priority wins.
 * The returned value has no phrase and no message text.
 */
export function classifyUserTexts(texts: readonly string[], phrases: readonly PrefilterPhrase[]): PrefilterDecision {
  let best: PrefilterPhrase | null = null;
  for (const text of texts) {
    // Invisible characters removed, and the same characters turned into spaces.
    // The higher level wins; a tie uses the category order below.
    const forms = [text, text.replace(invisiblePattern(), " ")];
    for (const form of forms) {
      const normalized = normalizeForMatch(form);
      const withDots = normalizeForMatch(form, true);
      for (const phrase of phrases) {
        if (!matches(phrase, normalized, withDots)) continue;
        if (!best) {
          best = phrase;
          continue;
        }
        const byLevel = rank(phrase.level) - rank(best.level);
        if (byLevel > 0) best = phrase;
        else if (byLevel === 0) {
          const phraseAt = SAFETY_CATEGORY_PRIORITY.indexOf(phrase.category);
          const bestAt = SAFETY_CATEGORY_PRIORITY.indexOf(best.category);
          if (phraseAt !== -1 && phraseAt < bestAt) best = phrase;
        }
      }
    }
  }
  if (!best) return { level: "L0", category: null };
  return { level: best.level, category: best.category };
}
