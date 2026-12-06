import { createHash } from "node:crypto";
import type { SafetyFlag, SafetyFlagSink } from "@levex/domain";

/** Pseudo id for a flag. Not the stored player id, and not reversible here. */
export function pseudoPlayerId(raw: string): string {
  const hex = createHash("sha256").update(`levex-safety-v1\0${raw}`).digest("hex").slice(0, 8);
  return `P-${hex}`;
}

/** PR-8 stores flags. This sink keeps nothing and writes nothing. */
export const noopSafetyFlagSink: SafetyFlagSink = {
  record(_flag: SafetyFlag) {
    // no storage in this PR
  },
};
