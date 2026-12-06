// Twelve first-evening shots at 390×844, ru and he. Headless Chrome.
// A violation is an element with scrollWidth > clientWidth, aside from svg and
// overflow hidden/scroll/clip. The map robot is the one exception: its art is
// larger than the 44px tap target on purpose, and the shot fails if that art
// leaves the viewport or the page itself scrolls.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const out = process.env.SHOTS_DIR ?? "/opt/cursor/artifacts/i18n-a1";
mkdirSync(out, { recursive: true });
const player = {
  id: "p1", nickname: "Игрок",
  progress: { xp: 90, level: 1, xpBySphere: { creativity: 90 } },
  today: { day: "2026-12-06", awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
};
const goal = { id: "g1", title: "Lamp", sphere: "creativity", xpReward: 10, status: "open", projectId: "pr1", stepId: "s1" };
const project = {
  id: "pr1", title: "Lamp", sphere: "creativity", status: "active", stage: 0, createdAt: "2026-12-06T07:00:00.000Z",
  steps: [{ id: "s1", title: "Fold", status: "doing", goalId: "g1" }],
};

const origin = process.env.SHOTS_URL ?? "http://127.0.0.1:4179/";
const browser = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true });
const shots = [
  ["map", "ru"], ["map", "he"],
  ["bench", "ru"], ["bench", "he"],
  ["activity", "ru"], ["activity", "he"],
  ["after", "ru"], ["after", "he"],
  ["milestone", "ru"], ["milestone", "he"],
  ["shelf", "ru"], ["shelf", "he"],
];
const report = [];

for (const [name, locale] of shots) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript((value) => {
    localStorage.setItem("levex.locale", value);
    window.__dirLog = [];
    const arm = () => {
      const root = document.documentElement;
      if (!root || window.__dirArmed) return;
      window.__dirArmed = true;
      const mark = () => window.__dirLog.push({ dir: root.getAttribute("dir") || "", body: !!document.body });
      new MutationObserver(mark).observe(root, { attributes: true, attributeFilter: ["dir"] });
      mark();
    };
    new MutationObserver(arm).observe(document, { childList: true, subtree: true });
    arm();
  }, locale);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/player") return json(player);
    if (url.pathname === "/goals") return json([goal]);
    if (url.pathname === "/room") return json({ placements: [] });
    if (url.pathname === "/projects") return json([project]);
    if (url.pathname.endsWith("/complete")) {
      const up = name === "milestone";
      return json({
        goal: { ...goal, status: "done", title: "Lamp" },
        progress: { xp: up ? 100 : 95, level: up ? 2 : 1 },
        awarded: true,
      });
    }
    return route.continue();
  });
  await page.goto(origin, { waitUntil: "networkidle" });
  if (name !== "map") {
    await page.locator('.map-node[data-node="workshop"]').click();
    const enter = page.getByRole("button", { name: locale === "he" ? "להיכנס" : "Войти" });
    if (await enter.count()) await enter.click();
    else await page.getByRole("button", { name: locale === "he" ? "להתחיל" : "Начать" }).click();
  }
  if (name === "activity") await page.getByRole("button", { name: locale === "he" ? "להתחיל" : "Начать" }).last().click();
  if (name === "after" || name === "milestone") {
    await page.getByRole("button", { name: locale === "he" ? "לסמן סיום" : "Готово — отметить" }).click();
    const ready = name === "after"
      ? page.getByText(locale === "he" ? "איך היה?" : "Как прошло?")
      : page.getByRole("dialog", { name: locale === "he" ? "רמה חדשה" : "Новый уровень" });
    await ready.waitFor();
  }
  if (name === "shelf") await page.getByRole("button", { name: locale === "he" ? "מדף" : "Полка" }).click();
  await page.waitForTimeout(300);
  const measured = await page.evaluate(() => {
    const hits = [];
    let robot = null;
    const doc = document.documentElement;
    const pageScrolls = doc.scrollWidth > doc.clientWidth + 1;
    for (const el of document.querySelectorAll("body *")) {
      if (!(el instanceof HTMLElement) || el.closest("svg") || el.clientWidth === 0) continue;
      const style = getComputedStyle(el);
      if (style.overflowX === "hidden" || style.overflowX === "scroll" || style.overflowX === "clip") continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      if (el.classList.contains("map-robot")) {
        const img = el.querySelector("img");
        const box = img ? img.getBoundingClientRect() : el.getBoundingClientRect();
        robot = { left: Math.round(box.left), right: Math.round(box.right), inside: box.left >= -1 && box.right <= innerWidth + 1 };
        continue;
      }
      hits.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollWidth}/${el.clientWidth}`);
    }
    return { hits, robot, pageScrolls, dir: doc.dir, lang: doc.lang, dirs: window.__dirLog ?? [] };
  });
  const robotOut = measured.robot && !measured.robot.inside;
  const violations = measured.hits.length + (measured.pageScrolls ? 1 : 0) + (robotOut ? 1 : 0);
  await page.screenshot({ path: `${out}/${name}-${locale}.png` });
  report.push({
    name, locale, violations,
    hits: measured.hits,
    robot: measured.robot,
    pageScrolls: measured.pageScrolls,
    dir: measured.dir,
    lang: measured.lang,
    dirBeforeBody: measured.dirs.filter((row) => !row.body).map((row) => row.dir),
  });
  await page.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
if (report.some((row) => row.violations > 0)) process.exitCode = 1;
