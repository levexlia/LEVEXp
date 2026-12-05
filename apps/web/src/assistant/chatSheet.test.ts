/**
 * The chat sheet is centred by one rule (styles.css: left 50%, right auto,
 * translateX(-50%)). levex-chat.css used to set left:0 and right:0 and, once the
 * chat was lazy, that file loaded last and overrode `left`. RTL then ignores
 * `left` when left, right and width are all set, which is why a phone-only
 * [dir=rtl] patch could not cover Russian. These cases are the viewports from
 * the report: 390×844 and 1280×800, Russian (ltr) and Hebrew (rtl).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const web = join(process.cwd(), "apps/web/src");
const read = (path: string) => readFileSync(join(web, path), "utf8");

const NAV = 224;

interface Rule { media: string; selectors: string; body: string }

function matchBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  throw new Error("unbalanced css");
}

function parseCss(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Rule[] = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i]!)) i++;
    if (i >= text.length) break;
    if (text.startsWith("@media", i)) {
      const open = text.indexOf("{", i);
      const query = text.slice(i + 6, open).trim();
      const end = matchBrace(text, open);
      for (const rule of parseCss(text.slice(open + 1, end))) out.push({ ...rule, media: rule.media || query });
      i = end + 1;
      continue;
    }
    if (text[i] === "@") {
      const open = text.indexOf("{", i);
      i = matchBrace(text, open) + 1;
      continue;
    }
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const end = matchBrace(text, open);
    out.push({ media: "", selectors: text.slice(i, open).trim(), body: text.slice(open + 1, end) });
    i = end + 1;
  }
  return out;
}

function declarations(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const part of body.split(";")) {
    const at = part.indexOf(":");
    if (at <= 0) continue;
    out.push([part.slice(0, at).trim(), part.slice(at + 1).trim().replace(/\s+/g, " ")]);
  }
  return out;
}

function selectorHits(selectors: string, dir: "ltr" | "rtl"): number | null {
  let spec: number | null = null;
  for (const raw of selectors.split(",")) {
    const sel = raw.replace(/\s+/g, " ").trim();
    if (sel === ".lx-chat") spec = Math.max(spec ?? 0, 1);
    if (dir === "rtl" && sel === '[dir="rtl"] .lx-chat') spec = Math.max(spec ?? 0, 2);
  }
  return spec;
}

function mediaOn(media: string, desktop: boolean): boolean {
  if (!media) return true;
  if (media.includes("prefers-reduced-motion")) return false;
  if (media.replace(/\s+/g, "").includes("min-width:1024px")) return desktop;
  return false;
}

/** Winning `.lx-chat` declarations. `lateArt` appends levex-chat.css again, the way a lazy chunk would. */
function cascade(dir: "ltr" | "rtl", desktop: boolean, lateArt: boolean): Map<string, string> {
  const main = read("main.tsx");
  const imports = [...main.matchAll(/^import "([^"]+\.css)";/gm)].map((match) => match[1]!);
  const files = imports.map((spec) => spec.replace(/^\.\//, ""));
  const rules = files.flatMap((file) => parseCss(read(file)).map((rule) => ({ ...rule, file })));
  const extra = lateArt ? parseCss(read("assistant/levex-chat.css")).map((rule) => ({ ...rule, file: "assistant/levex-chat.css" })) : [];
  const won = new Map<string, { value: string; spec: number }>();
  for (const rule of [...rules, ...extra]) {
    if (!mediaOn(rule.media, desktop)) continue;
    const spec = selectorHits(rule.selectors, dir);
    if (spec === null) continue;
    for (const [key, value] of declarations(rule.body)) {
      const prev = won.get(key);
      if (!prev || spec >= prev.spec) won.set(key, { value, spec });
    }
  }
  return new Map([...won].map(([key, item]) => [key, item.value]));
}

function lengthOf(input: string, vw: number): number {
  const expr = input.replace(/\s+/g, "").replace(/var\(--lx-nav-w\)/g, `${NAV}px`);
  let i = 0;
  const parseExpr = (): number => {
    let value = parseTerm();
    while (expr[i] === "+" || expr[i] === "-") {
      const op = expr[i++]!;
      const right = parseTerm();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };
  const parseTerm = (): number => {
    let value = parseFactor();
    while (expr[i] === "*" || expr[i] === "/") {
      const op = expr[i++]!;
      const right = parseFactor();
      value = op === "*" ? value * right : value / right;
    }
    return value;
  };
  const parseFactor = (): number => {
    if (expr.startsWith("min(", i)) {
      i += 4;
      const args = [parseExpr()];
      while (expr[i] === ",") {
        i++;
        args.push(parseExpr());
      }
      if (expr[i++] !== ")") throw new Error(`min() ${expr}`);
      return Math.min(...args);
    }
    if (expr.startsWith("calc(", i)) {
      i += 5;
      const value = parseExpr();
      if (expr[i++] !== ")") throw new Error(`calc() ${expr}`);
      return value;
    }
    const match = /^(-?\d*\.?\d+)(px|vw|%)?/.exec(expr.slice(i));
    if (!match) throw new Error(`cannot read «${expr.slice(i)}» from ${input}`);
    i += match[0].length;
    const n = Number(match[1]);
    return match[2] === "vw" || match[2] === "%" ? (n / 100) * vw : n;
  };
  const value = parseExpr();
  if (i !== expr.length) throw new Error(`trailing «${expr.slice(i)}» in ${input}`);
  return value;
}

function shiftX(transform: string, width: number): number {
  if (/translateX\(\s*-50%\s*\)/.test(transform) || /translate\(\s*-50%\s*,/.test(transform)) return -width / 2;
  throw new Error(`transform does not centre horizontally: ${transform}`);
}

interface Box { x: number; width: number; right: number }

/** Used horizontal box of the sheet. Percentages resolve against the viewport (the fixed root). */
function sheetBox(dir: "ltr" | "rtl", vw: number, lateArt: boolean): Box {
  const desktop = vw >= 1024;
  const style = cascade(dir, desktop, lateArt);
  const left = style.get("left");
  const right = style.get("right");
  const widthCss = style.get("width");
  const transform = style.get("transform");
  if (!left || !right || !widthCss || !transform) throw new Error(`missing placement: ${JSON.stringify([...style])}`);
  expect(right, "right must stay auto so RTL cannot drop left").toBe("auto");
  const width = lengthOf(widthCss, vw);
  const x = lengthOf(left, vw) + shiftX(transform, width);
  return { x, width, right: x + width };
}

const VIEWPORTS = [
  { locale: "ru", dir: "ltr" as const, vw: 390, vh: 844 },
  { locale: "ru", dir: "ltr" as const, vw: 1280, vh: 800 },
  { locale: "he", dir: "rtl" as const, vw: 390, vh: 844 },
  { locale: "he", dir: "rtl" as const, vw: 1280, vh: 800 },
];

describe("chat sheet horizontal position", () => {
  it("loads the scene15 art before the rule that centres the sheet, and not from the lazy chunk", () => {
    const imports = [...read("main.tsx").matchAll(/^import "([^"]+\.css)";/gm)].map((match) => match[1]);
    const art = imports.indexOf("./assistant/levex-chat.css");
    const styles = imports.indexOf("./styles.css");
    expect(art).toBeGreaterThanOrEqual(0);
    expect(art).toBeLessThan(styles);
    expect(imports.at(-1)).toBe("./theme/levex-pro.css");
    expect(read("assistant/AssistantChat.tsx")).not.toMatch(/levex-chat\.css/);
  });

  it("keeps left, right and bottom off the mockup rule so a late copy cannot pin the sheet", () => {
    const rules = parseCss(read("assistant/levex-chat.css")).filter((rule) => selectorHits(rule.selectors, "rtl") !== null);
    expect(rules).toHaveLength(1);
    const keys = declarations(rules[0]!.body).map(([key]) => key);
    expect(keys).not.toContain("left");
    expect(keys).not.toContain("right");
    expect(keys).not.toContain("bottom");
  });

  it.each(VIEWPORTS)("stays fully on screen and centred for $locale at $vw×$vh", ({ dir, vw }) => {
    for (const lateArt of [false, true]) {
      const box = sheetBox(dir, vw, lateArt);
      expect(box.x, `x with late art ${lateArt}`).toBeGreaterThanOrEqual(-0.5);
      expect(box.right, `right edge with late art ${lateArt}`).toBeLessThanOrEqual(vw + 0.5);
      const center = box.x + box.width / 2;
      const expected = vw >= 1024 ? (dir === "rtl" ? (vw - NAV) / 2 : (vw + NAV) / 2) : vw / 2;
      expect(center, `centre with late art ${lateArt}`).toBeCloseTo(expected, 0);
      if (vw >= 1024) {
        if (dir === "ltr") expect(box.x).toBeGreaterThanOrEqual(NAV - 0.5);
        else expect(box.right).toBeLessThanOrEqual(vw - NAV + 0.5);
      }
    }
  });
});
