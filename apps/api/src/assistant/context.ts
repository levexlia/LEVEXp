import {
  LIFE_SPHERES,
  XP_PER_LEVEL,
  mapNodeStates,
  markWindow,
  playerDay,
  playerDayOf,
  redactMissionTitle,
  type Goal,
} from "@levex/domain";
import { currentTime, getPlayer, listGoals } from "../store.js";

/**
 * What the assistant may know about the player. Built on the server only; the client never sends it.
 * Nickname, title, avatar URL and player id are not fields here: they must not reach the model.
 */
export interface PlayerContext {
  level: number;
  xpIntoLevel: number;
  xpPerLevel: number;
  /** Days with at least one mark among the last 7 player days, including today. Not a stored counter. */
  markedDays: number;
  /** Open missions (titles are player text, trimmed and capped). */
  openMissions: Array<{ title: string; sphere: string | null }>;
  doneToday: number;
  places: Array<{ name: string; state: "done" | "current" | "available" | "locked"; unlockLevel: number }>;
}

const MAX_MISSIONS = 8;
const MAX_TITLE = 80;

/** Read-only snapshot of the store. Never writes. */
export function readPlayerContext(): PlayerContext {
  const player = getPlayer();
  const goals = listGoals();
  const now = currentTime();
  const today = playerDay(now);
  const doneSpheres = goals.filter((goal) => goal.status === "done" && goal.sphere).map((goal) => goal.sphere as string);
  return {
    level: player.progress.level,
    xpIntoLevel: player.progress.xp % XP_PER_LEVEL,
    xpPerLevel: XP_PER_LEVEL,
    markedDays: markWindow(goals.map((goal) => goal.completedAt), now).count,
    openMissions: goals
      .filter((goal) => goal.status === "open")
      .slice(0, MAX_MISSIONS)
      .map((goal) => ({ title: clean(goal.title, MAX_TITLE), sphere: sphereName(goal) })),
    doneToday: goals.filter((goal) => playerDayOf(goal.completedAt) === today).length,
    places: mapNodeStates({ level: player.progress.level, doneSpheres }).map((node) => ({
      name: node.name,
      state: node.state,
      unlockLevel: node.unlockLevel,
    })),
  };
}

function sphereName(goal: Goal): string | null {
  if (!goal.sphere) return null;
  return LIFE_SPHERES.find((sphere) => sphere.id === goal.sphere)?.name ?? null;
}

/** One line, no quotes or brackets that could fake prompt structure, capped. Phones and other PII are removed first. */
function clean(text: string, max: number): string {
  const flat = redactMissionTitle(text).replace(/[\r\n\t]+/g, " ").replace(/["«»<>`]/g, "'").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
