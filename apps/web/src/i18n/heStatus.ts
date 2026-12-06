/**
 * Review mark for each top-level section of the Hebrew catalog.
 * Nothing on screen reads this. `check:he-release` prints every section
 * that is still `draft` and, when LEVEX_RELEASE=1, exits 1 until they are `reviewed`.
 */
import type { Catalog } from "./ru";

export type HeReview = "draft" | "reviewed";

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
} as const satisfies Record<keyof Catalog, HeReview>;

export function unreviewedSections(status: Record<string, HeReview> = HE_STATUS): string[] {
  return Object.entries(status).filter(([, mark]) => mark !== "reviewed").map(([section]) => section);
}

/** 1 when a release build still has a draft section. Otherwise 0. */
export function heReleaseExitCode(env: { LEVEX_RELEASE?: string } = process.env, status: Record<string, HeReview> = HE_STATUS): number {
  return env.LEVEX_RELEASE === "1" && unreviewedSections(status).length > 0 ? 1 : 0;
}
