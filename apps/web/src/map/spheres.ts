/**
 * P5 «Рабочий день»: how the web client names and orders the life spheres.
 * - «Карьера» is shown as «Работа и карьера». The catalog name in @levex/domain stays «Карьера»: it is
 *   the public API (GET /spheres) and what the assistant context sends.
 * - Lists of spheres show work first; the rest keep the domain order. GET /spheres order is unchanged.
 */
import { LIFE_SPHERES, getLifeSphere, type LifeSphere, type LifeSphereId } from "@levex/domain";

export const WORK_SPHERE_LABEL = "Работа и карьера";

/** Display name of a sphere ("" for an unknown id). */
export function sphereLabel(id: string | null | undefined): string {
  if (id === "career") return WORK_SPHERE_LABEL;
  return getLifeSphere(id ?? "")?.name ?? "";
}

/** The spheres in display order: «Работа и карьера» first, then the domain order. */
export const SPHERES_IN_DISPLAY_ORDER: readonly LifeSphere[] = [
  ...LIFE_SPHERES.filter((sphere) => sphere.id === "career"),
  ...LIFE_SPHERES.filter((sphere) => sphere.id !== "career"),
];

export const SPHERE_IDS_IN_DISPLAY_ORDER: readonly LifeSphereId[] = SPHERES_IN_DISPLAY_ORDER.map((sphere) => sphere.id);
