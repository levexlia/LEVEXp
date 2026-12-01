// P3 «Строгий вид в коде» (scene19): fonts, glow and layout rules of theme/levex-pro.css, self-hosted Inter with its licence.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "../../public");
const raw = readFileSync(join(here, "levex-pro.css"), "utf8");
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");

/** [selector list, declarations] of every rule (media blocks flattened). */
function rules(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const flat = text.replace(/@media[^{]*\{/g, "");
  for (const match of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push([match[1]!.trim(), match[2]!]);
  return out;
}
/** All `@media (query) { … }` blocks with this query, joined. */
function mediaBlock(query: string): string {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const start = css.indexOf(`@media (${query})`, from);
    if (start < 0) break;
    let depth = 0;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) {
        parts.push(css.slice(start, i + 1));
        from = i + 1;
        break;
      }
    }
  }
  expect(parts.length, query).toBeGreaterThan(0);
  return parts.join("\n");
}

describe("scene19 fonts", () => {
  it("Inter is self-hosted (woff2 subset) with the SIL OFL text and a licence note; no Google Fonts anywhere in the CSS", () => {
    expect(raw).toMatch(/@font-face \{ font-family: "Inter"; src: url\("\/art\/scene19\/fonts\/Inter-Variable\.woff2"\)/);
    expect(existsSync(join(pub, "art/scene19/fonts/Inter-Variable.woff2"))).toBe(true);
    expect(readFileSync(join(pub, "art/scene19/fonts/OFL-Inter.txt"), "utf8")).toContain("SIL Open Font License, Version 1.1");
    expect(readFileSync(join(pub, "art/scene19/LICENSES.md"), "utf8")).toMatch(/Inter[\s\S]*OFL-Inter\.txt/);
    const all = readdirSync(here).concat(readdirSync(join(here, ".."))).filter((name) => name.endsWith(".css"));
    for (const name of all) {
      const file = existsSync(join(here, name)) ? join(here, name) : join(here, "..", name);
      expect(readFileSync(file, "utf8"), name).not.toMatch(/fonts\.(googleapis|gstatic)\.com|Fredoka/);
    }
  });

  it("Inter for all text; Tektur only for the logo, the screen title and the level digit (and the level digit of screen C)", () => {
    expect(css).toMatch(/\*, \*::before, \*::after \{ font-family: var\(--lx-font-text\) !important;/);
    expect(css).toMatch(/--lx-font-text: "Inter",/);
    const display = rules(css)
      .filter(([, body]) => /var\(--lx-font-display\)/.test(body))
      .flatMap(([selector]) => selector.split(",").map((part) => part.trim()));
    const allowed = new Set([".brand strong", ".top-brand strong", ".screen-title", ".lvl-hex b", ".lxC-num", ".dock .brand strong"]);
    for (const selector of display) expect(allowed.has(selector), selector).toBe(true);
    expect(display).toEqual(expect.arrayContaining([".brand strong", ".screen-title", ".lvl-hex b"]));
  });

  it("caps only for short labels; nothing below 12px in the scene19 rules", () => {
    expect(css).toMatch(/text-transform: none !important/);
    const upper = rules(css).filter(([, body]) => /text-transform: uppercase/.test(body)).map(([selector]) => selector);
    expect(upper).toEqual([".lx-field > span, .field-label, .ps-label, .ps-label *, .activity .ps-meta"]);
    for (const [selector, body] of rules(css)) {
      for (const size of body.matchAll(/(?:font(?:-size)?:[^;]*?)\b(\d+(?:\.\d+)?)px/g)) {
        expect(Number(size[1]), `${selector}: ${body.trim().slice(0, 60)}`).toBeGreaterThanOrEqual(12);
      }
    }
  });
});

describe("scene19 glow", () => {
  it("tokens: no glow on secondary buttons, avatar, level digit or XP; focus is a ring", () => {
    for (const token of ["--lx-glow-btn-2", "--lx-glow-avatar", "--lx-text-glow", "--lx-glow-xp"]) expect(css).toContain(`${token}: none;`);
    expect(css).toContain("--lx-focus: 0 0 0 2px var(--lx-cyan-soft);");
  });

  it("the button glow is used only by .lx-btn--primary, the place glow only by the current dome; text shadows are off", () => {
    const users = (token: string) => rules(css).filter(([, body]) => body.includes(`var(${token})`)).map(([selector]) => selector);
    expect(users("--lx-glow-btn")).toEqual([".lx-btn--primary"]);
    expect(users("--lx-glow-btn-pressed")).toEqual([".lx-btn--primary:active, .lx-btn--primary.is-pressed"]);
    expect(users("--lx-glow-place-current")).toEqual([".dome.is-current"]);
    expect(css).toMatch(/\.lx-btn \{ filter: none; \}/);
    expect(css).toMatch(/\* \{ text-shadow: none !important; \}/);
    // Placeholders are calm: no shimmer animation.
    for (const [selector, body] of rules(css)) if (/skel/.test(selector)) expect(body, selector).not.toMatch(/animation/);
  });
});

describe("assistant hint text is never cut", () => {
  // jsdom has no layout, so scrollHeight/clientHeight cannot be measured here. This checks the clamp/size/width
  // config; the real measurement (all hint texts, 390 and 1280, scrollHeight ≤ clientHeight) is the headless
  // Chrome check in /workspace/levex_out/pro_p3/shots.cjs (hint step).
  it("Inter 13px, room for 3 lines, own_cap bubble 256px; the longest text fits that capacity", async () => {
    const { HINT_TEXT, HINT_WIDTH } = await import("../assistant/hints");
    const hint = rules(css).filter(([selector]) => selector === ".lx-hint__txt").map(([, body]) => body).join(";");
    const size = Number(/font-size: ([\d.]+)px/.exec(hint)?.[1]);
    expect(size).toBeGreaterThanOrEqual(12.5);
    expect(size).toBeLessThanOrEqual(13);
    expect(Number(/-webkit-line-clamp: (\d+)/.exec(hint)?.[1])).toBeGreaterThanOrEqual(3);
    expect(HINT_WIDTH.own_cap).toBeGreaterThanOrEqual(256);
    // Capacity: text width = bubble − 2×12px padding − 2px frame; Inter averages ≤ 0.56em per Cyrillic char.
    // Every text must need at most 2 of the 3 lines, so a wider fallback font still has a spare line.
    const perLine = (width: number) => Math.floor((width - 26) / (size * 0.56));
    expect(HINT_TEXT.ownCap.length).toBeLessThanOrEqual(2 * perLine(HINT_WIDTH.own_cap));
    expect(Math.max(HINT_TEXT.emptyDayNew.length, HINT_TEXT.emptyDayRepeat.length)).toBeLessThanOrEqual(2 * perLine(HINT_WIDTH.empty_day));
  });
});

describe("scene19 layout", () => {
  it("≥ 1024px: left navigation 224px, header in one row, map 392px + «Сегодня», two columns on Миссии and Профиль", () => {
    expect(css).toContain("--lx-nav-w: 224px;");
    const desk = mediaBlock("min-width: 1024px");
    expect(desk).toMatch(/\.app \{[^}]*padding: 0 0 2rem var\(--lx-nav-w\);/);
    expect(desk).toMatch(/\.dock \{[^}]*left: 0; top: 0; bottom: 0;[^}]*width: var\(--lx-nav-w\);[^}]*flex-direction: column;/);
    expect(desk).toMatch(/\.map-wrap \{ display: grid; grid-template-columns: 392px minmax\(0, 1fr\);/);
    expect(desk).toMatch(/\.missions-view \{[^}]*grid-template-columns: minmax\(0, 1fr\) 340px;/);
    expect(desk).toMatch(/\.profile \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
    expect(desk).toMatch(/\.profile-avatar \{ width: 140px; height: 146px; \}/);
  });

  it("phone: tab bar at the bottom, map 284px wide, the place filter in one scrolling row, portrait 96px", () => {
    const phone = mediaBlock("max-width: 1023px");
    expect(phone).toMatch(/\.map-frame \{ width: 284px;/);
    expect(phone).toMatch(/\.place-filter \{ flex-wrap: nowrap; overflow-x: auto;/);
    expect(css).toMatch(/\.profile-avatar \{ position: relative; flex: none; width: 96px; height: 100px; \}/);
  });

  it("map robot 64×96 via the scene19 tokens; tap zones stay ≥ 44px", () => {
    expect(css).toContain("--lx-robot-map-size: 64px;");
    expect(css).toContain("--lx-robot-map-h: 96px;");
    expect(css).toMatch(/\.map-robot img \{[^}]*width: var\(--lx-robot-map-size\); height: var\(--lx-robot-map-h\);/);
    expect(css).toMatch(/\.map-robot \{ width: 44px; height: 80px; \}/);
    expect(css).toMatch(/--lx-btn-h: 44px;/);
    expect(css).toMatch(/\.filter-chip[^{]*\{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.lx-week__nav button \{ width: 44px; min-width: 44px; height: 44px;/);
  });

  it("960–1023px: the tab bar stays at the bottom, the logo and the screen title are back in the header", () => {
    expect(css).toMatch(/\.top-brand \{ display: none; \}/);
    const mid = mediaBlock("min-width: 960px) and (max-width: 1023px");
    expect(mid).toMatch(/\.top-brand \{ display: flex;/);
    expect(mid).toMatch(/\.top \.screen-title, \.top \.screen-title\.is-map \{ position: static; width: auto; height: auto; overflow: visible; clip: auto;/);
  });

  it("≥ 1024px: the chat is a centred dialog with room under the input, not a bottom sheet", () => {
    const desk = mediaBlock("min-width: 1024px");
    expect(desk).toMatch(/\.lx-chat \{[^}]*top: 50%; bottom: auto;[^}]*transform: translate\(-50%, -50%\);/);
    expect(desk).toMatch(/\.lx-chat > \.lx-chat__in \{ padding: 18px 22px 24px;/);
    expect(desk).toMatch(/\.lx-chat__grab \{ display: none; \}/);
    expect(mediaBlock("prefers-reduced-motion: reduce")).toMatch(/\.lx-chat \{ animation: none; \}/);
  });

  it("loaded last, after styles.css and the scene14–18 themes", () => {
    const main = readFileSync(join(here, "../main.tsx"), "utf8");
    const imports = [...main.matchAll(/^import "([^"]+\.css)";/gm)].map((match) => match[1]);
    expect(imports.at(-1)).toBe("./theme/levex-pro.css");
  });
});

describe("P7 «Главное сегодня» styles", () => {
  const decl = (selector: string) => rules(css).find(([sel]) => sel === selector)?.[1] ?? "";
  it("the star toggle keeps a 44×44 tap zone and a visible focus; no glow on it", () => {
    const pin = decl(".mission__pin");
    expect(pin).toMatch(/width:\s*44px/);
    expect(pin).toMatch(/height:\s*44px/);
    expect(decl(".mission__pin:focus-visible")).toMatch(/outline:\s*2px solid var\(--lx-cyan-soft\)/);
    for (const [sel, body] of rules(css)) {
      if (sel.includes("mission__pin") || sel.includes("today-pinned") || sel.includes("activity__confirm")) expect(body, sel).not.toMatch(/drop-shadow|box-shadow:\s*0 0/);
    }
  });
  it("the «Записать N мин?» field is 44px tall with the focus ring token", () => {
    expect(decl(".activity__minutes input")).toMatch(/min-height:\s*44px/);
    expect(decl(".activity__minutes input:focus-visible")).toMatch(/box-shadow:\s*var\(--lx-focus\)/);
  });
});

describe("P8: the star of scene19_pro/star and the bottom toast (≤ 959px)", () => {
  const decl = (selector: string) => rules(css).find(([sel]) => sel === selector)?.[1] ?? "";
  it("the star tokens come from star.css with --lx-glow-pin: none; the glow rule only uses the token", () => {
    expect(css).toMatch(/--lx-glow-pin:\s*none;/);
    expect(css).toMatch(/--lx-pin-pop:\s*240ms;/);
    expect(decl(".mission__pin.is-on .lx-star")).toMatch(/filter:\s*var\(--lx-glow-pin\)/);
    expect(decl(".lx-star__shape")).toMatch(/stroke:\s*var\(--lx-pin-off\)/);
    expect(decl(".mission__pin.is-on .lx-star__shape")).toMatch(/fill:\s*var\(--lx-pin-on\)/);
  });
  it("the one-time «click» is tied to .is-just-on, and reduced motion shows a static frame", () => {
    expect(decl(".mission__pin.is-on.is-just-on .lx-star")).toMatch(/animation:\s*lx-star-pop var\(--lx-pin-pop\)/);
    expect(css).toMatch(/@keyframes lx-star-pop/);
    const reduce = mediaBlock("prefers-reduced-motion: reduce");
    expect(reduce).toMatch(/\.mission__pin\.is-on\.is-just-on \.lx-star\s*\{\s*animation:\s*none;/);
    expect(reduce).toMatch(/\.toast\s*\{\s*animation:\s*none;/);
  });
  it("up to 959px the toast sits above the tab bar, respects the safe area and lets taps through", () => {
    const block = mediaBlock("max-width: 959px");
    const live = block.match(/\.toast-live\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(live).toMatch(/top:\s*auto/);
    expect(live).toMatch(/bottom:\s*calc\(68px \+ 12px \+ env\(safe-area-inset-bottom\)\)/);
    expect(live).toMatch(/pointer-events:\s*none/);
    expect(block).toMatch(/\.toast\s*\{[^}]*text-align:\s*left/);
  });
});
