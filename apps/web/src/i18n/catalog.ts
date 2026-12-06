import {
  DAILY_AWARD_CAP,
  MAP_NODES,
  SEED_TEMPLATES,
  SPHERE_TEMPLATES,
  XP_PER_LEVEL,
  XP_REWARD_STANDARD,
  builtInTemplate,
  templateKeyOf,
  type MapNodeId,
} from "@levex/domain";
import { fill, formatDate, formatNumber, plural } from "./format";
import { he } from "./he";
import type { Locale } from "./locale";
import { ru, type Catalog } from "./ru";
import type { ByLocale } from "./types";

export const CATALOGS = { he, ru } as const satisfies ByLocale<Catalog>;

export type TemplateId = keyof Catalog["templates"];

const TEMPLATE_IDS = new Set<string>([...SEED_TEMPLATES, ...SPHERE_TEMPLATES].map((item) => item.id));

/** Same product as `DAILY_XP_MAX` in map/placeSheet.ts (5 awards × 10 XP). */
const DAILY_XP_MAX = DAILY_AWARD_CAP * XP_REWARD_STANDARD;

export function catalogFor(locale: Locale): Catalog {
  return CATALOGS[locale];
}

export function isTemplateId(id: string | null | undefined): id is TemplateId {
  return typeof id === "string" && TEMPLATE_IDS.has(id);
}

/** Built-in seed and sphere titles. A player's own wording is returned unchanged. */
export function displayTitle(
  goal: { title: string; templateId?: string; repeatOf?: string; sphere?: string },
  catalog: Catalog,
): string {
  const key = templateKeyOf(goal);
  if (isTemplateId(key)) return catalog.templates[key];
  if (goal.templateId && isTemplateId(goal.templateId)) return catalog.templates[goal.templateId];
  const builtIn = goal.templateId ? builtInTemplate(goal.templateId) : undefined;
  if (builtIn && isTemplateId(builtIn.id)) return catalog.templates[builtIn.id];
  return goal.title;
}

export function chipTitle(chip: { key: string; title: string; templateId?: string }, catalog: Catalog): string {
  if (isTemplateId(chip.templateId)) return catalog.templates[chip.templateId];
  if (isTemplateId(chip.key)) return catalog.templates[chip.key];
  return chip.title;
}

export function placeLabel(id: MapNodeId | null | undefined, catalog: Catalog): string {
  if (!id) return catalog.places.none;
  return catalog.places[id];
}

export function sphereName(id: string | null | undefined, catalog: Catalog): string {
  if (!id || !(id in catalog.spheres)) return "";
  return catalog.spheres[id as keyof Catalog["spheres"]];
}

/** «Сфера · место» or «Сфера · где угодно», from ids so the stored Russian name is not shown. */
export function whereLine(row: { place: string | null; sphere: string | null }, catalog: Catalog): string {
  const sphere = sphereName(row.sphere, catalog);
  const where = row.place && row.place in catalog.places ? catalog.places[row.place as MapNodeId] : catalog.places.anywhere;
  return sphere ? `${sphere} · ${where}` : where;
}

export function marksLine(count: number, total: number, locale: Locale, catalog: Catalog): string {
  return plural(catalog.header.marks, count, locale, { of: total });
}

export function xpPromise(noXpToday: boolean, xp: number, locale: Locale, catalog: Catalog): string {
  return noXpToday ? catalog.mission.noXp : fill(catalog.mission.promise, { xp }, locale);
}

/** «~25 мин» / «~25 דק׳». The unit is the catalog, so a Hebrew screen does not keep the Russian word. */
export function approxMinutes(minutes: number, locale: Locale, catalog: Catalog): string {
  return `~${formatNumber(minutes, locale)} ${catalog.units.min}`;
}

/** Duration plus the XP tail: «~25 мин · без XP сегодня», «~25 דק׳ · בלי XP היום». */
export function minutesMeta(minutes: number, tail: string, locale: Locale, catalog: Catalog): string {
  return `${approxMinutes(minutes, locale, catalog)} · ${tail}`;
}

export function xpDone(granted: number, locale: Locale, catalog: Catalog): string {
  return granted > 0 ? fill(catalog.mission.gained, { xp: granted }, locale) : catalog.mission.recorded;
}

export function placeLocked(id: MapNodeId, level: number, locale: Locale, catalog: Catalog): string {
  return fill(catalog.limits.place, { name: catalog.places[id], level }, locale);
}

export function dailyCap(cap: number, locale: Locale, catalog: Catalog): string {
  return fill(catalog.limits.dailyCap, { cap }, locale);
}

export function pinLimit(max: number, locale: Locale, catalog: Catalog): string {
  return fill(catalog.limits.pin, { max }, locale);
}

/** Same numbers as domain `noXpMessage`, mapped by the reason code. The API text is not shown. */
export function noXpText(
  reason: "daily_cap" | "own_cap" | "template_already_awarded",
  input: { title?: string; awardCap?: number; ownAwardCap?: number },
  locale: Locale,
  catalog: Catalog,
): string {
  if (reason === "daily_cap") return fill(catalog.limits.dailyCapReason, { cap: input.awardCap ?? 5 }, locale);
  if (reason === "own_cap") return fill(catalog.limits.ownCapReason, { own: input.ownAwardCap ?? 3 }, locale);
  if (input.title) return fill(catalog.limits.templateReason, { title: input.title }, locale);
  return catalog.limits.templateReasonPlain;
}

export function sheetMore(count: number, locale: Locale, catalog: Catalog): string {
  return plural(catalog.sheet.more, count, locale);
}

export function earnedMissions(count: number, locale: Locale, catalog: Catalog): string {
  return plural(catalog.sheet.earnedMissions, count, locale);
}

/** The pace line under a locked place. Russian matches `unlockPace` in map/placeSheet.ts. */
export function paceLine(needXp: number, locale: Locale, catalog: Catalog): string {
  const days = Math.max(1, Math.ceil(needXp / DAILY_XP_MAX));
  const upper = days + 1;
  if (days === 1) return fill(catalog.sheet.paceOne, { max: DAILY_XP_MAX }, locale);
  const template = upper >= 5 ? catalog.sheet.paceMany : catalog.sheet.paceFew;
  return fill(template, { max: DAILY_XP_MAX, from: days, to: upper }, locale);
}

export function lockedCondition(
  id: MapNodeId,
  progress: { level: number; xp: number },
  locale: Locale,
  catalog: Catalog,
): string {
  const node = MAP_NODES.find((item) => item.id === id);
  if (!node) return catalog.sheet.closed;
  if (progress.level >= node.unlockLevel) return catalog.sheet.already;
  const need = Math.max(0, (node.unlockLevel - 1) * XP_PER_LEVEL - progress.xp);
  return fill(catalog.sheet.opens, { name: catalog.places[id], level: node.unlockLevel, now: progress.level, need }, locale);
}

/** Short weekday for the journal heading. Russian stays the existing «вт» abbreviation. */
export function journalWeekday(day: string, locale: Locale, fallback: string): string {
  if (locale === "ru") return fallback;
  return formatDate(new Date(`${day}T12:00:00.000Z`), locale, { weekday: "short" });
}

export function journalDayNumber(day: string, locale: Locale): string {
  return formatNumber(Number(day.slice(8, 10)), locale);
}
