import { dailyLedger, type DailyLedger } from "@levex/domain";
import type { Goal } from "./api";

/**
 * Cap the screen may show. Counts already stored on the server are kept even when the goals
 * that earned them were deleted. Goal rows can only add a count, never lower the server's.
 * A server day that is not this player day is ignored, so yesterday's cap does not linger.
 */
export function mergeCapLedger(
  goals: readonly Goal[],
  now: Date,
  today?: {
    day?: string;
    awarded: number;
    awardCap: number;
    ownAwarded: number;
    ownAwardCap: number;
    templates?: readonly string[];
    goalIds?: readonly string[];
  } | null,
): DailyLedger {
  const fromGoals = dailyLedger(goals, now);
  if (!today || (today.day !== undefined && today.day !== fromGoals.day)) return fromGoals;
  const templates = new Set(fromGoals.templates);
  for (const key of today.templates ?? []) templates.add(key);
  const goalIds = new Set(fromGoals.goalIds);
  for (const id of today.goalIds ?? []) goalIds.add(id);
  return {
    day: fromGoals.day,
    awarded: Math.max(fromGoals.awarded, today.awarded),
    ownAwarded: Math.max(fromGoals.ownAwarded, today.ownAwarded),
    awardCap: today.awardCap || fromGoals.awardCap,
    ownAwardCap: today.ownAwardCap || fromGoals.ownAwardCap,
    templates,
    goalIds,
  };
}
