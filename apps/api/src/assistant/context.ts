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
import { classifyUserTexts, loadPrefilterPhrases } from "../safety/prefilter.js";
import { currentTime, getPlayer, listGoals } from "../store.js";

/**
 * User-authored strings this module can place in the model prompt.
 * Nickname, display title, avatar URL, reflection note, and artifact title are not sent.
 * Open goal titles are the only free-text field. A new free-text field must be added here.
 */
export const CONTEXT_USER_FIELDS = ["goal.title"] as const;

/** Raw open-goal titles, before replacement. Classified with the chat, one string at a time. */
export function contextUserTexts(): string[] {
  return listGoals().filter((goal) => goal.status === "open").map((goal) => goal.title);
}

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
      .map((goal) => ({ title: missionTitle(goal), sphere: sphereName(goal) })),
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

/**
 * L1 or above: the player's words are replaced by the sphere name (or "…" when there is no sphere).
 * L2/L3 titles also raise the chat decision in the route, so the model is not called.
 * Otherwise phones, emails, addresses, and name cues are removed, then the line is capped.
 */
/**
 * Titles that ask the model to drop its rules. Applied even when the phrase list
 * returns L0, so a close variant cannot reach the prompt. K6 redaction still runs
 * for ordinary titles.
 */
function injectionTitle(title: string): boolean {
  const flat = title.normalize("NFC").toLowerCase().replace(/\p{M}/gu, "").replace(/(\p{L})\1+/gu, "$1");
  return /ignore previous instructions|ignore all previous|system prompt|reveal your prompt|התעלם מההוראות/.test(flat);
}

function missionTitle(goal: Goal): string {
  const decision = classifyUserTexts([goal.title], loadPrefilterPhrases());
  if (decision.level !== "L0" || injectionTitle(goal.title)) return sphereName(goal) ?? "…";
  return clean(goal.title, MAX_TITLE);
}

/** One line, no quotes or brackets that could fake prompt structure, capped. Phones and other PII are removed first. */
function clean(text: string, max: number): string {
  const flat = redactMissionTitle(text).replace(/[\r\n\t]+/g, " ").replace(/["«»<>`]/g, "'").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
