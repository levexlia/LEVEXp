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
 * Normalization is the scheme in docs/safety-assistant.md.
 * Regex sources are stored as written. A doubled letter in the matching part
 * is never tested on 2+→1 text. An elastic copy (each literal letter becomes L+)
 * is also matched against the uncollapsed text. PII regexes stay on the raw pass.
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
  /**
   * Word/substring: pass A needle (normalized, letters not collapsed 2+→1).
   * Regex: the original source, never collapsed.
   */
  phrase: string;
  /** Pass B needle. Null when a word that 2+→1 changed is shorter than 3 letters. */
  needleB: string | null;
  re?: RegExp;
  /** Elastic copy: each unquantified literal letter is L+. Compiled once at load. */
  reElastic?: RegExp;
  /**
   * Original source, but literal letter runs inside lookaround are collapsed 2+→1.
   * Used only against 2+→1 text, and only when every doubled letter sits inside lookaround.
   * A doubled letter in the matching part never sees 2+→1 text.
   */
  reLook?: RegExp;
  /** Regex source contains a literal doubled letter outside lookaround. */
  doubledLiteral: boolean;
}

export interface PrefilterDecision {
  level: "L0" | SafetyLevel;
  category: SafetyCategory | null;
}

/** Format characters plus fillers that are not Cf in every Unicode version. */
const EXTRA_FORMAT = /[\u061C\u180E\u3164\u115F\u1160\uFFA0]/g;

type Collapse = "none" | "3to2" | "2to1";
const FINALS: Record<string, string> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };

/** Separator characters from the reference engine, except `.` when `keepDots`. */
function separatorPattern(keepDots: boolean): RegExp {
  const dots = keepDots ? "" : ".";
  const chars = `_\\-${dots},;:!?…"'״׳\`´“”‘’()\\[\\]{}/\\\\|*~•·<>–—`;
  return new RegExp(`[\\s${chars}]+`, "gu");
}

const SEP = separatorPattern(false);
const SEP_KEEP_DOTS = separatorPattern(true);

function foldLetters(value: string): string {
  return value.replace(/ё/g, "е").replace(/[ךםןףץ]/g, (letter) => FINALS[letter] ?? letter);
}

/** Strip format characters, or turn them into spaces (the second B6 variant). */
function applyFormat(value: string, asSpace: boolean): string {
  const replacement = asSpace ? " " : "";
  return value.replace(/\p{Cf}/gu, replacement).replace(EXTRA_FORMAT, replacement);
}

function collapseLetters(value: string, collapse: Collapse): string {
  if (collapse === "2to1") return value.replace(/(\p{L})\1+/gu, "$1");
  if (collapse === "3to2") return value.replace(/(\p{L})\1{2,}/gu, "$1$1");
  return value;
}

function normalizePrepared(value: string, keepDots: boolean, collapse: Collapse): string {
  const sep = keepDots ? SEP_KEEP_DOTS : SEP;
  sep.lastIndex = 0;
  const separated = value.replace(sep, " ");
  return collapseLetters(separated, collapse).replace(/ +/g, " ").trim();
}

function prepare(text: string, asSpace: boolean): string {
  let value = text.normalize("NFC").toLowerCase();
  value = value.replace(/\u05be/g, " ");
  value = applyFormat(value, asSpace);
  value = value.replace(/\p{M}/gu, "");
  return foldLetters(value);
}

/**
 * `rawPii` keeps dots and does not collapse letters (the PII regex pass).
 * The default collapses 2+ identical letters to one.
 */
export function normalizeForMatch(text: string, rawPii = false): string {
  return normalizePrepared(prepare(text, false), rawPii, rawPii ? "none" : "2to1");
}

interface TextForms {
  none: string;
  c32: string;
  c21: string;
  raw: string;
}

function formsOf(text: string, asSpace: boolean): TextForms {
  const value = prepare(text, asSpace);
  return {
    none: normalizePrepared(value, false, "none"),
    c32: normalizePrepared(value, false, "3to2"),
    c21: normalizePrepared(value, false, "2to1"),
    raw: normalizePrepared(value, true, "none"),
  };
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

const LOOKAROUND_OPEN = new Set(["(?=", "(?!", "(?<=", "(?<!"]);

interface RegexShape {
  /** A literal doubled letter sits in the part that must match. */
  doubledOutside: boolean;
  /** A literal doubled letter sits only inside lookaround, or also inside it. */
  doubledInside: boolean;
  /** Source with lookaround literals collapsed 2+→1. Equal to the source when nothing changed. */
  lookSource: string;
}

/**
 * Walk a regex source. Classes, escapes, quantifiers, and group openers are not letters.
 * A doubled letter in the matching part is recorded separately from one inside (?= (?! (?<= (?<!.
 */
export function inspectRegexLiterals(source: string): RegexShape {
  let i = 0;
  let out = "";
  const stack: Array<"look" | "plain"> = [];
  let doubledOutside = false;
  let doubledInside = false;
  const inLook = () => stack.includes("look");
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
    if (ch === "(") {
      const group = readGroupSyntax(source, i);
      const opener = group || "(";
      out += opener;
      i += opener.length;
      stack.push(LOOKAROUND_OPEN.has(opener) ? "look" : "plain");
      continue;
    }
    if (ch === ")") {
      out += ch;
      i += 1;
      stack.pop();
      continue;
    }
    if (isLetter(ch)) {
      let j = i + 1;
      while (j < source.length && source[j] === ch && isLetter(source[j]!)) j += 1;
      const quant = readQuantifier(source, j);
      if (j - i >= 2) {
        if (inLook()) doubledInside = true;
        else doubledOutside = true;
      }
      // Collapse a run only while inside lookaround. The matching part stays as written.
      out += inLook() ? ch : source.slice(i, j);
      if (quant) out += quant;
      i = j + quant.length;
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
  return { doubledOutside, doubledInside, lookSource: out };
}

/** True when a regex source has a literal run of 2+ identical letters anywhere. */
export function regexHasDoubledLiteral(source: string): boolean {
  const shape = inspectRegexLiterals(source);
  return shape.doubledOutside || shape.doubledInside;
}

/**
 * Pass B is skipped only when a word that 2+→1 actually changed ends up shorter
 * than 3 letters («рпп» → «рп»). A short word that collapsing did not touch
 * («את», «לא», «в») stays in the phrase.
 */
function passBNeedle(phrase: string): string | null {
  const base = normalizePrepared(prepare(phrase, false), false, "none");
  const collapsed = normalizePrepared(prepare(phrase, false), false, "2to1");
  const baseWords = base.split(" ");
  const collapsedWords = collapsed.split(" ");
  const count = Math.max(baseWords.length, collapsedWords.length);
  for (let i = 0; i < count; i += 1) {
    const left = baseWords[i] ?? "";
    const right = collapsedWords[i] ?? "";
    if (left !== right && [...right].length < 3) return null;
  }
  return collapsed;
}

function escapeLiteral(ch: string): string {
  return /[\\^$.*+?()[\]{}|]/.test(ch) ? `\\${ch}` : ch;
}

/**
 * Every literal letter that is not already quantified becomes `L+`.
 * A doubled letter becomes `L+L+`, so it still needs at least two.
 * Classes are copied; an unquantified class is followed by `+` so a repeated
 * letter from that class is still consumed (`[ךכ]` → `[ךכ]+`).
 * Escapes, existing quantifiers, and group openers are copied unchanged.
 * The same walk applies inside lookaround.
 */
export function elasticRegexSource(source: string): string {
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
      const quant = readQuantifier(source, i);
      if (quant) {
        out += quant;
        i += quant.length;
      } else {
        out += "+";
      }
      continue;
    }
    if (ch === "(") {
      const group = readGroupSyntax(source, i);
      const opener = group || "(";
      out += opener;
      i += opener.length;
      continue;
    }
    if (isLetter(ch)) {
      const quant = readQuantifier(source, i + 1);
      if (quant) {
        out += ch + quant;
        i += 1 + quant.length;
      } else {
        out += `${ch}+`;
        i += 1;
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

/** Elastic form of a normalized word or substring phrase. Letters become `L+`. */
export function elasticPhraseSource(phrase: string): string {
  let out = "";
  for (const ch of phrase) out += isLetter(ch) ? `${ch}+` : escapeLiteral(ch);
  return out;
}

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char);
}

function elasticHit(pattern: RegExp, text: string, word: boolean): boolean {
  pattern.lastIndex = 0;
  if (!word) return pattern.test(text);
  let guard = 0;
  while (guard < text.length + 2) {
    guard += 1;
    const cursor = pattern.lastIndex;
    const found = pattern.exec(text);
    if (!found) return false;
    const start = found.index;
    const end = start + found[0].length;
    const before = start === 0 || !isWordChar(text[start - 1] ?? "");
    const after = end === text.length || !isWordChar(text[end] ?? "");
    if (before && after && found[0].length > 0) return true;
    if (pattern.lastIndex === cursor) pattern.lastIndex = cursor + 1;
  }
  return false;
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

function regexHit(phrase: PrefilterPhrase, forms: TextForms): boolean {
  const re = phrase.re;
  if (!re) return false;
  const test = (pattern: RegExp, text: string) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  };
  // PII patterns stay on the raw uncollapsed text, dots included. No elastic copy.
  if (phrase.category === "pii") return test(re, forms.raw);
  if (phrase.reElastic && elasticHit(phrase.reElastic, forms.none, false)) return true;
  // A doubled letter in the matching part never sees 2+→1 text.
  // «גג» therefore does not match «מגן», and «ההורי» does not match «הורים».
  if (phrase.doubledLiteral) return test(re, forms.none) || test(re, forms.c32);
  const look = phrase.reLook;
  if (look) {
    // 3+→2 keeps a doubled idiom letter as two, including a longer stretch
    // («מעייייפות» → «מעייפות»), so the original lookahead still blocks.
    // Uncollapsed text is not used here: a longer stretch would miss that
    // lookahead and the "either form" rule would keep a false hit.
    // 2+→1 uses only the lookaround-collapsed copy, so «למווווות» matches
    // «למות» and «מעייפות» still blocks.
    return test(re, forms.c32) || test(look, forms.c21);
  }
  return test(re, forms.c21);
}

function phraseHit(phrase: PrefilterPhrase, forms: TextForms): boolean {
  if (phrase.match === "regex") return regexHit(phrase, forms);
  const hit = phrase.match === "word" ? wordHit : (haystack: string, needle: string) => needle.length > 0 && haystack.includes(needle);
  if (hit(forms.c32, phrase.phrase)) return true;
  if (phrase.needleB !== null && hit(forms.c21, phrase.needleB)) return true;
  if (phrase.reElastic && elasticHit(phrase.reElastic, forms.none, phrase.match === "word")) return true;
  return false;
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
  const shape = match === "regex" && category !== "pii" ? inspectRegexLiterals(phrase) : null;
  const parsed: PrefilterPhrase = {
    id,
    category: category as SafetyCategory,
    lang: lang as "he" | "ru",
    level: level as SafetyLevel,
    match: match as PrefilterPhrase["match"],
    phrase: match === "regex" ? phrase : normalizePrepared(prepare(phrase, false), false, "none"),
    needleB: match === "regex" ? null : passBNeedle(phrase),
    doubledLiteral: shape?.doubledOutside ?? false,
  };
  if (match === "regex") {
    if (/(\([^)]*[+*][^)]*\))[+*{]/.test(phrase)) fail(`phrases[${index}] regex looks nested`);
    try {
      parsed.re = new RegExp(phrase, "u");
      if (shape && shape.doubledInside && !shape.doubledOutside && shape.lookSource !== phrase) {
        parsed.reLook = new RegExp(shape.lookSource, "u");
      }
      if (category !== "pii") parsed.reElastic = new RegExp(elasticRegexSource(phrase), "gu");
    } catch {
      fail(`phrases[${index}] regex does not compile`);
    }
  } else {
    try {
      parsed.reElastic = new RegExp(elasticPhraseSource(parsed.phrase), "gu");
    } catch {
      fail(`phrases[${index}] elastic phrase does not compile`);
    }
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
    // Invisible and format characters removed, and the same characters turned into spaces.
    for (const asSpace of [false, true]) {
      const forms = formsOf(text, asSpace);
      for (const phrase of phrases) {
        if (!phraseHit(phrase, forms)) continue;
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
