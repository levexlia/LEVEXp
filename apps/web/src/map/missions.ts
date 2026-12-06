import {
  MAP_NODES,
  PLACELESS_SPHERES,
  SPHERE_TEMPLATES,
  builtInTemplate,
  type PlacelessSphere,
  type SphereTemplate,
  REFLECTION_LABEL,
  SEED_TEMPLATES,
  OWN_TEMPLATE_PREFIX,
  dailyLedger,
  noXpTodayReason,
  templateNoXpReason,
  type DailyLedger,
  lockedPlaceFor,
  isPinnedOn,
  PINS_PER_DAY,
  playerDay,
  playerDayOf,
  playerDdMm,
  shiftDay,
  templateKeyOf,
  type MapNodeId,
  type MapNodeState,
} from "@levex/domain";
import { sphereLabel } from "./spheres";
import type { Goal } from "../api";

/**
 * What the Missions tab and the «Сегодня» panel show. Pure: it only reads goals the API sent.
 * XP numbers are the stored `goal.xpReward`; nothing here decides how much XP a mission gives.
 */
export interface MissionRow {
  id: string;
  title: string;
  /** Map place of the goal's sphere, or null for spheres that have no place on the map. */
  place: MapNodeId | null;
  /** Place name, or the sphere name for placeless missions (Карьера, Финансы, Отношения). */
  placeName: string;
  /** Life sphere id of the goal (for the sphere icon, scene18 B2). */
  sphere: string | null;
  /** Sphere name for the B2 meta line «Сфера · место · ДОСТУПНА» (scene18). */
  sphereName: string;
  xp: number;
  done: boolean;
  /** DD.MM of the completion, done missions only. */
  doneOn: string | null;
  /** Workshop (creativity) missions are finished with a photo: their action is Proof. */
  proof: boolean;
  /** Done, but recorded without XP by the daily rules. */
  noXp: boolean;
  /** Open copy for a later day («Повторить завтра»): `DD.MM` it shows in «Сегодня», else null. */
  from: string | null;
  /** «Легко · note» after a saved micro-reflection. */
  reflection: string | null;
  /** A «Повторить завтра» copy of another goal (P1: «повтор» in «Свои миссии»). */
  repeat: boolean;
  /** Open, but completing it today would give no XP (daily cap, own cap, same template): «без XP сегодня». */
  noXpToday: boolean;
  /** P7 «Главное сегодня»: pinned for today (open goals only; yesterday's pin is just gone). */
  pinned: boolean;
}

/** Honest note under finished missions (Missions tab «Выполнены» and the place sheet, cycle2 P-C2). */
export const REPEAT_NOTE = "Повторить дело можно кнопкой «Повторить завтра» после выполнения.";

export const MISSION_STATUS = { open: "Доступна", done: "Выполнена", later: "Запланирована" } as const;

export function placeForSphere(sphere: string | undefined): MapNodeId | null {
  return MAP_NODES.find((node) => node.sphere === sphere)?.id ?? null;
}

export function placeName(id: MapNodeId | null): string {
  return MAP_NODES.find((node) => node.id === id)?.name ?? "Без места";
}

/** DD.MM in the player's zone (Asia/Jerusalem, R-XP-5). */
const ddmm = playerDdMm;

/** Whether an open goal belongs to «Сегодня» on `today` (a «Повторить завтра» copy waits for its day). */
export function availableOn(goal: Goal, today: string): boolean {
  return !goal.availableFrom || goal.availableFrom <= today;
}

export function missionRow(goal: Goal, today = playerDay(new Date()), ledger?: DailyLedger): MissionRow {
  const place = placeForSphere(goal.sphere);
  return {
    id: goal.id,
    title: goal.title,
    place,
    placeName: place ? placeName(place) : sphereLabel(goal.sphere) || placeName(null),
    sphere: goal.sphere ?? null,
    sphereName: sphereLabel(goal.sphere),
    xp: goal.xpReward,
    done: goal.status === "done",
    doneOn: goal.status === "done" ? ddmm(goal.completedAt) : null,
    proof: goal.sphere === "creativity",
    noXp: goal.status === "done" && goal.xpGranted === 0,
    from: goal.status === "open" && goal.availableFrom && !availableOn(goal, today)
      ? `${goal.availableFrom.slice(8, 10)}.${goal.availableFrom.slice(5, 7)}`
      : null,
    reflection: goal.reflection
      ? `${REFLECTION_LABEL[goal.reflection.felt]}${goal.reflection.note ? ` · ${goal.reflection.note}` : ""}`
      : null,
    repeat: Boolean(goal.repeatOf),
    // A copy for a later day is judged on its own day, not today.
    pinned: isPinnedOn(goal, today),
    noXpToday: ledger && !(goal.availableFrom && !availableOn(goal, today)) ? noXpTodayReason(goal, ledger) !== null : false,
  };
}

export interface MissionBoard {
  /** Open missions for today. */
  open: MissionRow[];
  /** Open copies waiting for a later day («Повторить завтра»): the «Завтра» group. */
  later: MissionRow[];
  done: MissionRow[];
  /** How many of `done` (newest first) were finished today or yesterday: the folded «Выполнены» (cycle2 P-C2). */
  doneRecent: number;
  /** Counts over all goals, ignoring the place filter. */
  total: { open: number; done: number };
}

/** Filter of the Missions tab: all, one map place, or «Где угодно» (missions without a map place, scene18 B2). */
export type MissionFilter = MapNodeId | typeof ANYWHERE | null;
export const ANYWHERE = "anywhere" as const;

/** Meta of a row in the scene18 B2 layout: «Сфера · место» or «Сфера · где угодно». */
export function rowWhere(row: Pick<MissionRow, "place" | "placeName" | "sphereName">): string {
  const where = row.place ? row.placeName : "где угодно";
  return row.sphereName ? `${row.sphereName} · ${where}` : where;
}

/** Open missions first (in API order), then done ones, newest first. `place` filters by map place or «Где угодно». */
export function missionBoard(goals: readonly Goal[], place: MissionFilter = null, now = new Date(), cap?: DailyLedger): MissionBoard {
  const today = playerDay(now);
  // Same rules as the server (domain daily.ts). `cap` is the awards ledger, so a deleted goal still counts.
  const ledger = cap ?? dailyLedger(goals, now);
  const rows = goals.map((goal) => missionRow(goal, today, ledger));
  const shown = place === ANYWHERE ? rows.filter((row) => row.place === null) : place ? rows.filter((row) => row.place === place) : rows;
  const completedAt = new Map(goals.map((goal) => [goal.id, goal.completedAt ?? ""]));
  const done = shown
    .filter((row) => row.done)
    .sort((a, b) => (completedAt.get(b.id) ?? "").localeCompare(completedAt.get(a.id) ?? ""));
  const yesterday = shiftDay(today, -1);
  return {
    open: shown.filter((row) => !row.done && row.from === null),
    later: shown.filter((row) => !row.done && row.from !== null),
    done,
    doneRecent: done.filter((row) => (playerDayOf(completedAt.get(row.id)) ?? "") >= yesterday).length,
    total: { open: rows.filter((row) => !row.done).length, done: rows.filter((row) => row.done).length },
  };
}

/**
 * Order of «Сегодня» (cycle2 P-C1): 0 — copies the player planned with «Повторить завтра» whose day has come
 * (the latest planned day first, then the newest copy), 1 — other built-in templates and copies, 2 — own missions, newest first.
 * Goals carry no creation date, so «newest» is the reverse of the API order (the store keeps insertion order).
 * Only the order changes: nothing is hidden, the Missions tab keeps the API order.
 */
function todayRank(goal: Goal): number {
  if (goal.availableFrom) return 0;
  return templateKeyOf(goal) !== null ? 1 : 2;
}

function todayOrder(rows: readonly MissionRow[], goals: readonly Goal[]): MissionRow[] {
  const byId = new Map(goals.map((goal, index) => [goal.id, { goal, index }]));
  return [...rows].sort((a, b) => {
    const ga = byId.get(a.id)!;
    const gb = byId.get(b.id)!;
    const ra = todayRank(ga.goal);
    const rb = todayRank(gb.goal);
    if (ra !== rb) return ra - rb;
    // Planned copies: the latest planned day first, then the newest; own missions: newest first.
    if (ra === 0) return (gb.goal.availableFrom ?? "").localeCompare(ga.goal.availableFrom ?? "") || gb.index - ga.index;
    if (ra === 2) return gb.index - ga.index;
    return ga.index - gb.index;
  });
}

/**
 * «Сегодня»: the first open missions for today (see {@link todayOrder}; P7: today's pinned «Главное» first,
 * `pinned` of them, then the rest up to `limit` — or all pins if there are more pins than `limit`), how many were finished today and
 * the copies waiting for tomorrow. The day is the player's day in Asia/Jerusalem (R-XP-5), the same as the server's.
 */
export function todayBoard(
  goals: readonly Goal[],
  now: Date,
  limit = 3,
  cap?: DailyLedger,
): { open: MissionRow[]; pinned: number; openTotal: number; doneToday: number; later: MissionRow[] } {
  const today = playerDay(now);
  const board = missionBoard(goals, null, now, cap);
  const doneToday = goals.filter((goal) => goal.status === "done" && playerDayOf(goal.completedAt) === today).length;
  // P7: today's «Главное» first (in the usual order among themselves), then the rest; the 3 rows stay 3.
  const ordered = todayOrder(board.open, goals);
  const pinned = ordered.filter((row) => row.pinned).slice(0, PINS_PER_DAY);
  const rest = ordered.filter((row) => !row.pinned).slice(0, Math.max(0, limit - pinned.length));
  return { open: [...pinned, ...rest], pinned: pinned.length, openTotal: board.open.length, doneToday, later: board.later };
}

/** P7: how many open missions are pinned for today (Asia/Jerusalem day). */
export function pinnedToday(goals: readonly Goal[], now: Date): number {
  const today = playerDay(now);
  return goals.filter((goal) => isPinnedOn(goal, today)).length;
}

/**
 * A mission the player created: no built-in template (a «Повторить завтра» copy of an own mission keeps
 * `own:<id>`), and not a copy of a catalog / seed mission by title + sphere (such a goal can only come from
 * the API, e.g. a preview seed, never from the «Новая миссия» form).
 */
export function isOwnMission(goal: Goal): boolean {
  if (goal.templateId && !goal.templateId.startsWith(OWN_TEMPLATE_PREFIX)) return false;
  if (!goal.templateId && templateKeyOf(goal) !== null) return false;
  return ![...SEED_TEMPLATES, ...SPHERE_TEMPLATES].some((template) => template.title === goal.title && template.sphere === goal.sphere);
}

/**
 * «Свои миссии» (scene17): only missions the player created — open ones and those finished today.
 * `count` is the «Новых: N из 20» counter: open own missions without a template, as the server's 20 limit
 * counts them. `repeats`: open «Повторить завтра» copies of own missions, shown in the list but not in the
 * limit (P1, S-3: the line under the counter explains why the counter can be 0 next to a row).
 */
export function ownBoard(goals: readonly Goal[], now = new Date(), cap?: DailyLedger): { rows: MissionRow[]; count: number; repeats: number } {
  const today = playerDay(now);
  const ledger = cap ?? dailyLedger(goals, now);
  const own = goals.filter(isOwnMission);
  const open = own.filter((goal) => goal.status === "open");
  const doneToday = own.filter((goal) => goal.status === "done" && playerDayOf(goal.completedAt) === today);
  const count = open.filter((goal) => templateKeyOf(goal) === null).length;
  return { rows: [...open, ...doneToday].map((goal) => missionRow(goal, today, ledger)), count, repeats: open.length - count };
}

/** A chip of the empty-day plan: «Можно снова:» (done before) or «Можно взять:» (new). */
export interface PlanChip {
  key: string;
  title: string;
  place: MapNodeId | null;
  /** «repeat»: the player has done this template before; «new»: never done yet. */
  kind: "repeat" | "new";
  /** Finishing it now would give no XP (template given today, or the daily cap 5/5): «без XP сегодня». */
  noXpToday?: boolean;
  /** Copy this goal (a seed or a repeated own mission done before)… */
  repeatOf?: string;
  /** …or start the seed / placeless template. */
  templateId?: string;
  /** Life sphere of the chip (icon; «new» chips are ordered by its XP). */
  sphere?: string;
}

/** At most this many plan buttons in total (Игрок, 24.11): repeats first, then new ones. */
export const PLAN_MAX = 3;

/** A placeless template in the Миссии tab: already open today, no XP if done now (cap / given today), or free to add. */
export interface SphereTemplateRow {
  template: SphereTemplate;
  state: "add" | "open" | "noXp";
}

/** «Без места на карте» in the Миссии tab: the 3 placeless spheres with their 3 templates each. */
export function placelessBoard(goals: readonly Goal[], now = new Date(), cap?: DailyLedger): Array<{ sphere: PlacelessSphere; name: string; rows: SphereTemplateRow[] }> {
  const today = playerDay(now);
  const ledger = cap ?? dailyLedger(goals, now);
  const open = new Set(goals.filter((goal) => goal.status === "open" && availableOn(goal, today)).map(templateKeyOf).filter(Boolean) as string[]);
  return PLACELESS_SPHERES.map((sphere) => ({
    sphere,
    name: sphereLabel(sphere) || sphere,
    rows: SPHERE_TEMPLATES.filter((template) => template.sphere === sphere).map((template) => ({
      template,
      state: open.has(template.id) ? "open" : templateNoXpReason(template.id, ledger) ? "noXp" : "add",
    })),
  }));
}

/**
 * Plan for an empty day: at most {@link PLAN_MAX} buttons.
 * 1. «Можно снова:» templates the player has finished before (seeds, placeless, repeated own) that
 *    can still give XP today, newest first.
 * 2. «Можно взять:» templates never done yet (seeds and placeless), one per sphere, from the spheres
 *    with the least XP (`xpBySphere`); ties keep the domain order.
 * 3. Repeats whose template already gave XP today, marked «без XP сегодня».
 * Skips templates already open and places that are still locked (R-XP-8).
 */
/** Index of the work template the plan starts with on `day` (`YYYY-MM-DD`): day number since 1970 modulo `count`. */
export function workRotation(day: string, count: number): number {
  if (count <= 0) return 0;
  const [y, m, d] = day.split("-").map(Number);
  const index = Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
  return ((index % count) + count) % count;
}

export function planChips(
  goals: readonly Goal[],
  level: number,
  now = new Date(),
  xpBySphere: Partial<Record<string, number>> = {},
  max = PLAN_MAX,
  cap?: DailyLedger,
): PlanChip[] {
  const openKeys = new Set(goals.filter((goal) => goal.status === "open").map(templateKeyOf).filter(Boolean) as string[]);
  const ledger = cap ?? dailyLedger(goals, now);
  // Newest done goal per template: the «done before» source.
  const lastDone = new Map<string, Goal>();
  for (const goal of goals) {
    const key = templateKeyOf(goal);
    if (!key || goal.status !== "done") continue;
    const seen = lastDone.get(key);
    if (!seen || (goal.completedAt ?? "") > (seen.completedAt ?? "")) lastDone.set(key, goal);
  }
  const usable = (key: string, sphere: string | undefined) => !openKeys.has(key) && !lockedPlaceFor(sphere, level);

  const repeats: Array<PlanChip & { at: string; rewarded: boolean }> = [];
  for (const [key, source] of lastDone) {
    if (!usable(key, source.sphere)) continue;
    const builtIn = builtInTemplate(key);
    const isSeed = SEED_TEMPLATES.some((seed) => seed.id === key);
    repeats.push({
      key,
      title: builtIn?.title ?? source.title,
      place: placeForSphere(source.sphere),
      kind: "repeat",
      sphere: source.sphere,
      ...(builtIn && !isSeed ? { templateId: key } : { repeatOf: source.id }),
      at: source.completedAt ?? "",
      rewarded: ledger.templates.has(key),
    });
  }
  // At the daily cap nothing gives XP: plain recency, no «with XP / without XP» split (Игрок, 24.11).
  const capped = ledger.awarded >= ledger.awardCap;
  repeats.sort((a, b) => (capped ? 0 : Number(a.rewarded) - Number(b.rewarded)) || b.at.localeCompare(a.at));

  // Never-done templates, grouped by sphere; spheres with the least XP first, one chip per sphere per round.
  const candidates: Array<{ id: string; title: string; sphere: string }> = [...SEED_TEMPLATES, ...SPHERE_TEMPLATES]
    .filter((template) => !lastDone.has(template.id) && usable(template.id, template.sphere));
  // P6 extra: the work templates take turns by player day (deterministic, no randomness), so the newer
  // P5 ones are suggested too and not only «25 минут над важной задачей» until it is done.
  const work = candidates.filter((template) => template.sphere === "career");
  if (work.length > 1) {
    const shift = workRotation(playerDay(now), work.length);
    const rotated = [...work.slice(shift), ...work.slice(0, shift)];
    let next = 0;
    for (let i = 0; i < candidates.length; i += 1) if (candidates[i]!.sphere === "career") candidates[i] = rotated[next++]!;
  }
  const spheres = [...new Set(candidates.map((template) => template.sphere))]
    .map((sphere, order) => ({ sphere, order, xp: xpBySphere[sphere] ?? 0 }))
    .sort((a, b) => a.xp - b.xp || a.order - b.order);
  const news: PlanChip[] = [];
  for (let round = 0; news.length < candidates.length; round += 1) {
    let added = false;
    for (const { sphere } of spheres) {
      const template = candidates.filter((item) => item.sphere === sphere)[round];
      if (!template) continue;
      added = true;
      news.push({
        key: template.id, title: template.title, place: placeForSphere(template.sphere), kind: "new", templateId: template.id, sphere: template.sphere,
        ...(templateNoXpReason(template.id, ledger) ? { noXpToday: true } : {}),
      });
    }
    if (!added) break;
  }

  const strip = ({ at: _at, rewarded: _rewarded, ...chip }: PlanChip & { at: string; rewarded: boolean }): PlanChip =>
    templateNoXpReason(chip.key, ledger) ? { ...chip, noXpToday: true } : chip;
  if (capped) return [...repeats.map(strip), ...news].slice(0, max);
  // Repeats that can still give XP, then new ones, then repeats already rewarded today (Игрок, 24.11).
  const fresh = repeats.filter((chip) => !chip.rewarded).map(strip);
  const stale = repeats.filter((chip) => chip.rewarded).map(strip);
  return [...fresh, ...news, ...stale].slice(0, max);
}

/**
 * The calm hint under a locked place: where XP can come from right now. Prefers an unlocked
 * place that still has an open mission, then the first unlocked place (Дом).
 */
export function xpHint(states: ReadonlyMap<MapNodeId, MapNodeState>, goals: readonly Goal[]): { text: string; place: MapNodeId } {
  const unlocked = MAP_NODES.filter((node) => (states.get(node.id) ?? "locked") !== "locked");
  const withOpen = unlocked.find((node) => goals.some((goal) => goal.status === "open" && goal.sphere === node.sphere));
  const node = withOpen ?? unlocked[0] ?? MAP_NODES[0]!;
  return { text: `Опыт дают миссии. Например, выполни миссию в месте «${node.name}».`, place: node.id };
}
