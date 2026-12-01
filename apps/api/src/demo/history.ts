/**
 * P4 «Демо-данные»: a plausible two-week history, played through the real store functions with a moving
 * clock — createGoal / pinGoal / completeGoal / saveReflection — so every mark obeys the same XP rules as in
 * the game (5 awards a day, 3 own missions with XP, 20 open own missions, one award per template a day).
 * Nothing is written to the store directly; the plan below is fixed (no randomness), only its dates follow
 * today in Asia/Jerusalem. Ids are the store's usual UUIDs.
 *
 * The store module opens its file on import: run this only after the demo guard and with `DATA_FILE` set
 * to the demo path (demo/run.ts → prepare.ts), or in tests after `openStore(tempFile | null)`.
 */
import { playerDay, shiftDay, type LifeSphereId, type ReflectionFeeling } from "@levex/domain";
import { completeGoal, createGoal, pinGoal, resetStore, saveReflection, setClockForTests, updatePlayer } from "../store.js";

export const DEMO_NICKNAME = "Демо";

/** Own missions of the demo (a couple, like a real player would add). */
export const DEMO_OWN: Record<string, { title: string; sphere: LifeSphereId }> = {
  stretch: { title: "Растяжка 10 минут", sphere: "health" },
  words: { title: "Выучить пять новых слов", sphere: "mind" },
  breath: { title: "Пять минут тишины", sphere: "spirit" },
};

export interface DemoStep {
  /** A built-in template id (seeds, P5 work templates, finance, relationships) or `own:<key of DEMO_OWN>`. */
  mission: string;
  /** Local time in Israel, `HH:MM`. */
  at: string;
  /** P6 focus minutes recorded with the completion. */
  focus?: number;
  /** P7: pinned as «Главное» that morning (P8: completed while pinned → pinnedWhenDone). */
  pin?: boolean;
  /** Micro-reflection after the mission (neutral words). */
  note?: { felt: ReflectionFeeling; text?: string };
  /** Today only: leave it open (not completed). */
  open?: boolean;
}

/** Days from 13 days ago (index 0) to today (index 13). Empty days are rest days. */
export const DEMO_PLAN: readonly DemoStep[][] = [
  [{ mission: "seed-walk", at: "08:10" }, { mission: "career-focus", at: "10:00", focus: 25, pin: true }],
  [{ mission: "seed-read", at: "08:40" }, { mission: "career-inbox", at: "09:30", focus: 15 }, { mission: "career-meeting", at: "11:00", pin: true }],
  [{ mission: "career-finish", at: "13:30", focus: 40, pin: true }, { mission: "own:stretch", at: "21:30", note: { felt: "easy", text: "Спокойно, перед сном" } }],
  [],
  [{ mission: "rel-write", at: "12:00" }, { mission: "finance-sub", at: "17:00" }],
  [{ mission: "seed-walk", at: "08:00" }, { mission: "career-focus", at: "10:00", focus: 25, pin: true }, { mission: "career-wrapup", at: "18:15" }],
  [{ mission: "career-inbox", at: "09:15", focus: 15, pin: true }, { mission: "own:words", at: "21:30" }],
  [{ mission: "career-finish", at: "14:00", focus: 35, pin: true, note: { felt: "ok", text: "Помогло разбить на шаги" } }, { mission: "rel-call", at: "19:30", focus: 10 }],
  [{ mission: "finance-spend", at: "21:00" }],
  [],
  [{ mission: "seed-walk", at: "07:40" }, { mission: "career-plan", at: "18:00" }],
  [{ mission: "career-meeting", at: "11:00", pin: true, note: { felt: "easy", text: "Вопросы записаны заранее" } }, { mission: "own:breath", at: "22:00" }],
  [{ mission: "career-learn", at: "15:00", focus: 20, pin: true }, { mission: "finance-spend", at: "20:30" }, { mission: "own:stretch", at: "21:00" }],
  [
    { mission: "seed-read", at: "08:30" },
    { mission: "career-inbox", at: "09:30", focus: 15, pin: true },
    { mission: "career-focus", at: "11:00", pin: true, open: true },
    { mission: "finance-save", at: "12:00", open: true },
    { mission: "rel-thanks", at: "13:00", open: true },
  ],
];

/** The instant of `HH:MM` in Israel on player day `day` (DST-safe: the offset is read from Intl). */
export function jerusalemInstant(day: string, at: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const [hh, mm] = at.split(":").map(Number) as [number, number];
  let guess = Date.UTC(y, m - 1, d, hh - 2, mm);
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23", day: "2-digit" }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((part) => part.type === type)!.value);
    const diff = (get("day") - d) * 24 * 60 + (get("hour") - hh) * 60 + (get("minute") - mm);
    if (diff === 0) break;
    guess -= diff * 60_000;
  }
  return new Date(guess);
}

/**
 * Replace the open store with the demo history ending at `now`. Today's steps later than `now` happen
 * a little before it instead; a step that would fall before today's midnight is skipped.
 */
export function generateDemoHistory(now: Date): void {
  const today = playerDay(now);
  const first = shiftDay(today, -(DEMO_PLAN.length - 1));
  let clock = jerusalemInstant(first, "07:00");
  setClockForTests(() => clock);
  try {
    resetStore(false);
    updatePlayer({ nickname: DEMO_NICKNAME });
    const ownLast = new Map<string, string>();
    for (const [index, steps] of DEMO_PLAN.entries()) {
      const day = shiftDay(first, index);
      const isToday = day === today;
      const morning = jerusalemInstant(day, "07:00");
      for (const [n, step] of steps.entries()) {
        let at = jerusalemInstant(day, step.at);
        if (isToday && at.getTime() > now.getTime() - 60_000) at = new Date(now.getTime() - (steps.length - n) * 60_000);
        if (playerDay(at) !== day) continue;
        // The mission is added and (maybe) pinned in the morning, or a minute before when the morning is later.
        clock = new Date(Math.min(morning.getTime(), at.getTime() - 60_000) + n * 1000);
        if (playerDay(clock) !== day) clock = at;
        let id: string;
        if (step.mission.startsWith("own:")) {
          const key = step.mission.slice(4);
          const previous = ownLast.get(key);
          id = (previous ? createGoal({ repeatOf: previous }) : createGoal({ title: DEMO_OWN[key]!.title, sphere: DEMO_OWN[key]!.sphere })).id;
          ownLast.set(key, id);
        } else {
          id = createGoal({ templateId: step.mission }).id;
        }
        if (step.pin) pinGoal(id);
        if (step.open) continue;
        clock = at;
        completeGoal(id, undefined, step.focus);
        if (step.note) {
          clock = new Date(at.getTime() + 2 * 60_000);
          saveReflection(id, { felt: step.note.felt, ...(step.note.text ? { note: step.note.text } : {}) });
        }
      }
    }
  } finally {
    setClockForTests(null);
  }
}
