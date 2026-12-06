/**
 * Review mark for each top-level section of the Hebrew catalog.
 * A `reviewed` mark counts only while its sha256 still matches that section's text.
 * Nothing on screen reads this.
 */
import { createHash } from "node:crypto";
import { he } from "./he";
import type { Catalog } from "./ru";

export type HeMark = "draft" | { reviewed: string };

export const HE_STATUS = {
  locale: "draft",
  units: "draft",
  header: "draft",
  nav: "draft",
  map: "draft",
  places: "draft",
  spheres: "draft",
  sheet: "draft",
  proof: "draft",
  today: "draft",
  mission: "draft",
  journal: "draft",
  limits: "draft",
  hints: "draft",
  toast: "draft",
  templates: "draft",
  workshop: "draft",
  cycle: "draft",
  player: "draft",
  week: "draft",
} as const satisfies Record<keyof Catalog, HeMark>;

export function sectionSha256(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "";
  const record = value as Record<string, unknown>;
  return Object.keys(record).sort().map((key) => `${key}:${stable(record[key])}`).join("\n");
}

function holds(mark: HeMark, body: unknown): boolean {
  return typeof mark === "object" && mark.reviewed === sectionSha256(body);
}

export function unreviewedSections(
  status: Record<string, HeMark> = HE_STATUS,
  bodies: Record<string, unknown> = he as unknown as Record<string, unknown>,
): string[] {
  return Object.entries(status).filter(([section, mark]) => !holds(mark, bodies[section])).map(([section]) => section);
}

/** 1 when a release build still has a section that is not reviewed at the current text. */
export function heReleaseExitCode(
  env: { LEVEX_RELEASE?: string } = process.env,
  status: Record<string, HeMark> = HE_STATUS,
  bodies?: Record<string, unknown>,
): number {
  const pending = bodies ? unreviewedSections(status, bodies) : unreviewedSections(status);
  return env.LEVEX_RELEASE === "1" && pending.length > 0 ? 1 : 0;
}
