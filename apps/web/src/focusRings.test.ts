/**
 * Focus PR: every keyboard focus ring is visible. Cut-corner (clip-path) controls clip outlines and outer shadows,
 * so their ring is drawn inside the clip (edge recolour + inset ring); unclipped controls share one outline ring.
 * The CSS is resolved here like the browser does for one element (rules in import order, later wins), comparing
 * each control focused vs not focused. The real-browser pixel diff lives in the screenshot script
 * (levex_out/pro_focus/audit.cjs + diff.py).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
/** The order the browser gets them. App.tsx is imported first and pulls levex-joy.css.
 *  main.tsx then loads the theme files, the chat art (before styles.css — the chat
 *  chunk must not inject it later), styles.css, and levex-pro.css. rtl.css adds no focus ring. */
const FILES = ["assistant/levex-joy.css", "theme/levex-x.css", "theme/levex-scene18.css", "theme/levex-empty.css", "theme/levex-hint.css", "assistant/levex-chat.css", "styles.css", "theme/levex-pro.css"];
const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const sources = FILES.map((file) => ({ file, css: strip(readFileSync(join(here, file), "utf8")) }));

interface Rule { file: string; selectors: string[]; decls: Map<string, string>; media: string }
/** Rules with their @media condition ("" at the top level). Handles one level of @media nesting. */
function parse(file: string, css: string): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  const read = (text: string, media: string) => {
    for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const decls = new Map<string, string>();
      for (const part of match[2]!.split(";")) {
        const at = part.indexOf(":");
        if (at > 0) decls.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
      }
      out.push({ file, media, selectors: match[1]!.split(",").map((s) => s.trim().replace(/\s+/g, " ").replace(/\s*>\s*/g, " > ")), decls });
    }
  };
  while (i < css.length) {
    const at = css.indexOf("@media", i);
    if (at < 0) { read(css.slice(i), ""); break; }
    read(css.slice(i, at), "");
    const open = css.indexOf("{", at);
    let depth = 0; let end = open;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      if (css[end] === "}" && --depth === 0) break;
    }
    read(css.slice(open + 1, end), css.slice(at + 6, open).trim());
    i = end + 1;
  }
  return out;
}
const RULES = sources.flatMap(({ file, css }) => parse(file, css));
const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\s*>\s*/g, " > ").trim();

/** Declarations that apply to an element matched by exactly these selectors (top level + `media`), later wins. */
function resolve(selectors: string[], media = ""): Map<string, string> {
  const want = new Set(selectors.map(norm));
  const out = new Map<string, string>();
  for (const rule of RULES) {
    if (rule.media !== "" && rule.media !== media) continue;
    if (!rule.selectors.some((s) => want.has(s))) continue;
    for (const [k, v] of rule.decls) out.set(k, v);
  }
  return out;
}

const VISIBLE = ["background", "background-color", "box-shadow", "border-color", "outline", "color"] as const;
const hasBlur = (shadow: string) => shadow.split(/,(?![^(]*\))/).some((one) => {
  const nums = [...one.replace(/var\([^)]*\)|#[0-9a-f]+|rgba?\([^)]*\)/gi, "").matchAll(/(-?\d*\.?\d+)px|\b0\b/g)].map((m) => Number(m[1] ?? 0));
  return (nums[2] ?? 0) > 0; // x y BLUR spread
});

/**
 * Every clip-path rule in the CSS, sorted into interactive controls (with the selectors that draw their ring) and
 * containers / decoration. A new clip-path rule fails this test until it is classified here.
 */
const CLIPPED_CONTROLS: Record<string, { base: string[]; focus: string[] }> = {
  ".lx-btn": { base: [".lx-btn"], focus: [".lx-btn:focus-visible"] },
  ".lx-btn > .lx-btn__in": { base: [".lx-btn > .lx-btn__in"], focus: [".lx-btn:focus-visible > .lx-btn__in"] },
  ".lx-undo": { base: [".lx-undo"], focus: [".lx-undo-hit:focus-visible > .lx-undo"] },
  ".lx-undo > .lx-undo__in": { base: [".lx-undo > .lx-undo__in"], focus: [".lx-undo-hit:focus-visible > .lx-undo > .lx-undo__in"] },
  ".lx-week__nav button": { base: [".lx-week__nav button"], focus: [".lx-week__nav button:focus-visible"] },
  ".lx-check__box": { base: [".lx-check__box"], focus: [".lx-check input:focus-visible + .lx-check__box"] },
};
/** Clipped parts inside an unclipped button whose own ring sits inside the button box (outline-offset < 0). */
const RING_ON_PARENT: Record<string, string> = {
  ".mission__pin-in": ".mission__pin:focus-visible",
  ".mission__pin-in::before": ".mission__pin:focus-visible",
  ".mission__trash-in": ".mission__trash:focus-visible",
  ".mission__trash-in::before": ".mission__trash:focus-visible",
  ".lx-hint__chat-in": ".lx-hint__chat:focus-visible",
};
/** Text fields: the ring is an inset border/shadow already (never an outline). */
const FIELDS = [".lx-field input", ".lx-field select", ".lx-chat__field"];
/** The primary button's focus edge: clipped on purpose, sitting under an unclipped outline on the button. */
const FOCUS_EDGE = [".lx-btn--primary:focus-visible::before"];
/** Not focusable: containers, cards, badges, decoration (the place chips on the map are aria-hidden, tabindex -1;
 *  .lx-chip-q is not used by any component; filter chips switch the clip off). */
const NOT_CONTROLS = [
  ".cnt", ".profile-hero", ".stage-side", ".bars li", ".bars li::before", ".gallery li", ".ps-status", ".ps-cond", ".ps-reward", ".ps-missions li",
  ".mission", ".new-mission", ".toast", ".mission__hex", ".mission__hex::before", ".main-skel i", ".profile-card", ".gallery-card", ".journal-card",
  ".profile-avatar .portrait__clip", ".map-column", ".missions-aside > .own-missions", ".missions-aside > .done-history", ".profile > .journal > section",
  ".profile > .gallery-block", ".lx-sheet", ".lx-sheet > .lx-sheet__in", ".lx-chat", ".lx-chat > .lx-chat__in", ".lx-chat__in", ".lx-chat__ava .cr", ".lx-chat__st",
  ".lx-msg--bot .lx-msg__b", ".lx-msg--me .lx-msg__b", ".lx-msg__act", ".lx-typing", ".lx-chip-q", ".lx-chat__intro", ".lx-tag", ".lxC-card", ".lxC-card .in",
  ".lxC-rw", ".lxC-rw .in", ".lx-hint", ".lx-hint__in", ".lx-day", ".lx-sp", ".lx-sp:before", ".lx-entry", ".lx-chip", ".lx-chip > .lx-chip__in",
];

describe("every clip-path rule is classified", () => {
  it("controls, rings-on-parent, fields and non-controls cover exactly the clip-path selectors of the CSS", () => {
    const clipped = new Set<string>();
    for (const rule of RULES) {
      const clip = rule.decls.get("clip-path");
      if (!clip || clip === "none" || rule.media.includes("forced-colors")) continue;
      for (const s of rule.selectors) clipped.add(norm(s));
    }
    const known = new Set([...Object.keys(CLIPPED_CONTROLS), ...Object.keys(RING_ON_PARENT), ...FOCUS_EDGE, ...FIELDS, ...NOT_CONTROLS].map(norm));
    expect([...clipped].filter((s) => !known.has(s)).sort(), "unclassified clip-path selectors").toEqual([]);
  });
});

describe("cut-corner controls: focused vs not focused", () => {
  for (const [name, { base, focus }] of Object.entries(CLIPPED_CONTROLS)) {
    it(`${name}: a visible change drawn inside the clip, in the ring colour, no blur, no new glow`, () => {
      const off = resolve(base);
      const on = resolve([...base, ...focus]);
      const changed = VISIBLE.filter((prop) => (on.get(prop) ?? "") !== (off.get(prop) ?? ""));
      expect(changed.length, `${name}: nothing visible changes on focus`).toBeGreaterThan(0);
      // the change uses the shared ring colour, as an edge recolour or an inset ring (both survive the clip)
      const ringish = changed.filter((prop) => /var\(--lx-ring-(color|inset)\)/.test(on.get(prop) ?? ""));
      expect(ringish.length, `${name}: ${changed.join(", ")}`).toBeGreaterThan(0);
      // an outline would be clipped away: the focused state must not rely on it
      expect(on.get("outline") ?? "none").toMatch(/^(none|0)/);
      // no blur, no glow added by focus
      expect(hasBlur(on.get("box-shadow") ?? "")).toBe(false);
      expect(on.get("filter") ?? "").toBe(off.get("filter") ?? "");
      expect(on.get("clip-path")).toBe(off.get("clip-path"));
    });
  }

  it("the primary button keeps its glow, and its focus ring sits outside the clip", () => {
    const off = resolve([".lx-btn", ".lx-btn--primary"]);
    const on = resolve([".lx-btn", ".lx-btn--primary", ".lx-btn:focus-visible", ".lx-btn--primary:focus-visible"]);
    expect(off.get("filter")).toBe("var(--lx-glow-btn)");
    expect(on.get("filter")).toBe("var(--lx-glow-btn)");
    expect(off.get("background")).toBe("var(--lx-grad-neon)");
    expect(off.get("clip-path")).toMatch(/^polygon/);
    // clip off, so the outline is not eaten; the chamfer moves to ::before
    expect(on.get("clip-path")).toBe("none");
    expect(on.get("background")).toBe("transparent");
    expect(on.get("outline")).toBe("var(--lx-ring)");
    expect(on.get("outline-offset")).toBe("var(--lx-ring-offset)");
    expect(on.get("box-shadow")).toBe("0 0 0 var(--lx-ring-offset) var(--lx-bg-deep)");
    expect(hasBlur(on.get("box-shadow") ?? "")).toBe(false);
    const edge = resolve([".lx-btn--primary:focus-visible::before"]);
    expect(edge.get("background")).toBe("var(--lx-grad-neon)");
    expect(edge.get("clip-path")).toMatch(/^polygon\(var\(--c\)/);
    const inner = resolve([".lx-btn > .lx-btn__in", ".lx-btn:focus-visible > .lx-btn__in", ".lx-btn--primary:focus-visible > .lx-btn__in"]);
    expect(inner.get("box-shadow")).toBe("var(--lx-ring-inset)");
    expect(inner.get("z-index")).toBe("1");
    for (const rule of RULES) {
      if (rule.selectors.some((s) => s.includes(":focus-visible"))) {
        expect(rule.decls.has("filter"), rule.selectors.join(", ")).toBe(false);
        expect(hasBlur(rule.decls.get("box-shadow") ?? ""), rule.selectors.join(", ")).toBe(false);
      }
    }
  });

  it("«Включить заметки» shares the checkbox inner ring (2px cyan token, not a separate outline)", () => {
    const on = resolve([".lx-check__box", ".lx-check input:focus-visible + .lx-check__box"]);
    expect(on.get("border-color")).toBe("var(--lx-ring-color)");
    expect(on.get("box-shadow")).toBe("var(--lx-ring-inset)");
    expect(on.get("outline") ?? "none").toMatch(/^(none|0)/);
    const css = sources.map((source) => source.css).join("\n");
    expect(css).not.toMatch(/\.lx-week__notes input:focus-visible/);
  });

  it("step checkboxes use the same outline ring", () => {
    const ring = resolve([".activity__steps input:focus-visible"]);
    expect(ring.get("outline")).toBe("var(--lx-ring)");
    expect(ring.get("outline-offset")).toBe("var(--lx-ring-offset)");
  });

  it("the photo picker label and «Вернуть»/«Отменить» outside the hit wrapper get the same ring", () => {
    expect(resolve([".photo-pick__input:focus-visible + .photo-pick__btn"]).get("background")).toBe("var(--lx-ring-color)");
    expect(resolve([".photo-pick__input:focus-visible + .photo-pick__btn > .lx-btn__in"]).get("box-shadow")).toBe("var(--lx-ring-inset)");
    expect(resolve([".lx-undo:focus-visible"]).get("background")).toBe("var(--lx-ring-color)");
    expect(resolve([".lx-undo:focus-visible > .lx-undo__in"]).get("box-shadow")).toBe("var(--lx-ring-inset)");
  });

  for (const [part, parent] of Object.entries(RING_ON_PARENT)) {
    it(`${part}: the ring is the parent button's outline, inside its unclipped box`, () => {
      const owner = parent.replace(":focus-visible", "");
      expect(resolve([owner]).get("clip-path") ?? "none").toBe("none");
      const ring = resolve([parent]);
      expect(ring.get("outline")).toMatch(/2px solid var\(--lx-cyan-soft\)/);
      expect(Number(ring.get("outline-offset")?.replace("px", ""))).toBeLessThan(0);
    });
  }
});

describe("the shared ring", () => {
  it("one token set: 2px in --lx-cyan-soft, an outline form and an inset form", () => {
    const root = resolve([":root"]);
    expect(root.get("--lx-ring-color")).toBe("var(--lx-cyan-soft)");
    expect(root.get("--lx-ring-width")).toBe("2px");
    expect(root.get("--lx-ring")).toBe("var(--lx-ring-width) solid var(--lx-ring-color)");
    expect(root.get("--lx-ring-inset")).toMatch(/^inset 0 0 0 var\(--lx-ring-width\) var\(--lx-ring-color\)/);
    expect(hasBlur(root.get("--lx-ring-inset")!), "the inset ring is a ring, not a glow").toBe(false);
    expect(root.get("--lx-ring-inset")).toBe("inset 0 0 0 var(--lx-ring-width) var(--lx-ring-color), inset 0 0 0 3px var(--lx-bg-deep)");
  });

  it("quiet text buttons («Все миссии», «Сменить ник», «Показать более ранние», «Открыть»…), «Добавить: …», filter chips and swatches use it", () => {
    for (const selector of [".quiet:focus-visible", ".link:focus-visible", ".lx-ring:focus-visible", ".placeless__add:focus-visible", ".filter-chip:focus-visible", ".swatch:focus-visible"]) {
      const ring = resolve([selector]);
      expect(ring.get("outline"), selector).toBe("var(--lx-ring)");
      expect(ring.get("outline-offset"), selector).toBe("var(--lx-ring-offset)");
    }
    // a selected swatch (white «selected» outline) still changes visibly when focused
    const on = resolve([".swatch", ".swatch.on", ".swatch:focus-visible", ".swatch.on:focus-visible"]);
    expect(on.get("outline")).toBe("var(--lx-ring)");
    expect(resolve([".swatch", ".swatch.on"]).get("outline")).toBe("2px solid #fff");
  });

  it("390: the filter row leaves room for the ring inside its scroll box without moving the chips", () => {
    const row = resolve([".place-filter"], "(max-width: 1023px)");
    expect(row.get("overflow-x")).toBe("auto");
    expect(row.get("padding-block")).toBe("var(--lx-ring-room)");
    expect(row.get("margin-block")).toBe("calc(-1 * var(--lx-ring-room))");
    expect(row.get("padding-inline-start")).toBe("var(--lx-ring-room)");
    expect(row.get("margin-inline-start")).toBe("calc(-1 * var(--lx-ring-room))");
    // the room fits the ring: width + offset
    expect(resolve([":root"]).get("--lx-ring-room")).toBe("4px");
  });

  it("forced colours: the clip is switched off and a Highlight outline marks focus on every clipped control", () => {
    const media = "(forced-colors: active)";
    for (const sel of [".lx-btn", ".lx-btn > .lx-btn__in", ".lx-undo", ".lx-undo > .lx-undo__in", ".lx-week__nav button", ".lx-check__box"]) {
      expect(resolve([sel], media).get("clip-path"), sel).toBe("none");
    }
    for (const sel of [".lx-btn:focus-visible", ".lx-btn--primary:focus-visible", ".lx-undo-hit:focus-visible > .lx-undo", ".lx-week__nav button:focus-visible", ".lx-check input:focus-visible + .lx-check__box", ".quiet:focus-visible", ".filter-chip:focus-visible", ".activity__steps input:focus-visible"]) {
      expect(resolve([sel], media).get("outline"), sel).toBe("2px solid Highlight");
    }
    expect(resolve([".lx-btn--primary:focus-visible"], media).get("box-shadow")).toBe("none");
    expect(resolve([".lx-btn--primary:focus-visible::before"], media).get("content")).toBe("none");
  });
});

/** WCAG contrast of two colours (#rrggbb or rgb()/rgba() — alpha ignored, the fills sit on near-black). */
function contrast(a: string, b: string): number {
  const rgb = (c: string) => (c.startsWith("#") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number));
  const lum = (c: string) => {
    const [r, g, bl] = rgb(c).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("contrast ≥ 3:1", () => {
  const root = resolve([":root"]);
  const token = (name: string): string => {
    const value = root.get(name)!;
    return value.startsWith("var(") ? token(value.slice(4, -1)) : value;
  };
  const ring = token("--lx-cyan-soft");
  const colours = (value: string) => [...value.replace(/var\((--[a-z0-9-]+)\)/g, (_, n: string) => root.get(n) ?? "").matchAll(/#[0-9a-f]{6}|rgba?\([^)]*\)/gi)].map((m) => m[0]);

  it("the ring against every fill it sits on (inner layers of the clipped controls, the page)", () => {
    const fills = [
      ...colours(resolve([".lx-btn > .lx-btn__in"]).get("background") ?? ""),
      ...colours(resolve([".lx-btn--secondary > .lx-btn__in"]).get("background") ?? ""),
      ...colours(resolve([".lx-undo > .lx-undo__in"]).get("background") ?? ""),
      ...colours(resolve([".lx-week__nav button"]).get("background") ?? ""),
      ...colours(resolve([".lx-check__box"]).get("background") ?? ""),
      token("--lx-bg"), token("--lx-bg-deep"), token("--lx-panel"), token("--lx-surface-row"),
    ];
    expect(fills.length).toBeGreaterThanOrEqual(10);
    for (const fill of fills) expect(contrast(ring, fill), fill).toBeGreaterThanOrEqual(3);
  });

  it("the primary ring is ≥ 3:1 on the page and on its dark halo, and field borders are ≥ 3:1 on their fills", () => {
    const deep = token("--lx-bg-deep");
    expect(contrast(ring, token("--lx-bg"))).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, deep)).toBeGreaterThanOrEqual(3);
    const line = token("--lx-line-control");
    for (const fill of ["#060a22", "#070b22", token("--lx-bg"), token("--lx-panel"), token("--lx-bg-deep")]) {
      expect(contrast(line, fill), fill).toBeGreaterThanOrEqual(3);
    }
  });
});
