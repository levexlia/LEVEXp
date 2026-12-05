/**
 * Mixed Hebrew lines («+10 XP · «…» הושלמה», «~25 דק׳ · בלי XP היום»).
 * Numbers, «XP» and «+N XP» are left-to-right isolates. A quoted mission
 * title is one isolate, so a number inside the title stays with the title.
 * Hebrew outside those tokens is an RTL isolate, so the words keep their
 * order inside a Russian `dir=ltr` block as well as on a Hebrew page.
 */

export type BidiPart =
  | { kind: "text"; text: string }
  | { kind: "ltr"; text: string }
  | { kind: "title"; text: string };

const TOKEN = /«([^»]*)»|\+\d+\s*XP|\d+\s*XP|~\d+|\bXP\b|\d+(?:\/\d+)?/g;

/** Split a mixed line into plain text, LTR tokens, and quoted titles. */
export function bidiParts(input: string): BidiPart[] {
  const parts: BidiPart[] = [];
  const re = new RegExp(TOKEN.source, "g");
  let last = 0;
  for (const match of input.matchAll(re)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: "text", text: input.slice(last, index) });
    if (match[1] !== undefined) {
      parts.push({ kind: "text", text: "«" });
      parts.push({ kind: "title", text: match[1] });
      parts.push({ kind: "text", text: "»" });
    } else {
      parts.push({ kind: "ltr", text: match[0] });
    }
    last = index + match[0].length;
  }
  if (last < input.length) parts.push({ kind: "text", text: input.slice(last) });
  return parts;
}

/**
 * True when Hebrew letters sit outside titles and LTR tokens, so the phrase
 * needs an RTL base. A Hebrew title inside a Russian sentence does not.
 */
export function phraseNeedsRtl(input: string): boolean {
  const outside = input.replace(new RegExp(TOKEN.source, "g"), "");
  return /[\u0590-\u05FF]/.test(outside);
}
