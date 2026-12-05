import type { ReactNode } from "react";

/**
 * Keeps a number run and the label «XP» in left-to-right order inside Hebrew.
 * «50/100 XP» and «+10 XP» stay readable; the surrounding words follow the page.
 */
export function Ltr({ children }: { children: ReactNode }) {
  return <bdi dir="ltr">{children}</bdi>;
}
