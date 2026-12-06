import {
  awardDecision,
  dailyLedger,
  displayStage,
  exportThings,
  playerDdMm,
  shelfBoards,
  shelfHeading,
  type ExportGoal,
  type LifeSphereId,
  type Project,
  type ProjectStage,
} from "@levex/domain";
import type { Goal } from "../api";

export const THINGS_FILENAME = "levex-verstak.txt";
export const READY_SEEN_KEY = "levex.workshop.ready";

/** One silhouette. The sphere only changes the tint token. */
export function sphereTint(sphere: string): string {
  switch (sphere) {
    case "health":
      return "var(--lx-place-home)";
    case "mind":
      return "var(--lx-place-study)";
    case "spirit":
      return "var(--lx-place-park)";
    case "community":
      return "var(--lx-place-center)";
    default:
      return "var(--lx-place-workshop)";
  }
}

export function drawnStage(project: Pick<Project, "status" | "stage">): ProjectStage {
  return displayStage(project);
}

/** «+10 XP» while the step would be paid. Otherwise a calm «без XP». */
export function stepXpLabel(
  goal: Pick<Goal, "id" | "title" | "sphere" | "status" | "xpReward" | "xpGranted" | "templateId" | "completedAt"> | undefined,
  goals: readonly Goal[],
  now: Date,
): { text: "+10 XP" | "без XP"; quiet: boolean } {
  if (goal && goal.status === "done") {
    const granted = goal.xpGranted ?? 0;
    return granted > 0 ? { text: "+10 XP", quiet: false } : { text: "без XP", quiet: true };
  }
  const probe = goal ?? {
    id: "preview",
    title: "Шаг",
    sphere: "creativity" as LifeSphereId,
    status: "open" as const,
    xpReward: 10,
  };
  const decision = awardDecision(probe, dailyLedger(goals, now));
  return decision.award ? { text: "+10 XP", quiet: false } : { text: "без XP", quiet: true };
}

export function projectMinutes(project: Project, goals: readonly Goal[]): number {
  const ids = new Set(project.steps.flatMap((step) => [step.id, step.goalId].filter(Boolean) as string[]));
  return goals.reduce((sum, goal) => {
    if (!ids.has(goal.id) && goal.stepId && !ids.has(goal.stepId) && goal.projectId !== project.id) return sum;
    const linked = goal.projectId === project.id || (goal.stepId !== undefined && ids.has(goal.stepId)) || ids.has(goal.id);
    return linked ? sum + (goal.focusMinutes ?? 0) : sum;
  }, 0);
}

export function shelfDate(iso: string | undefined): string {
  return playerDdMm(iso) ?? "";
}

export { shelfBoards, shelfHeading };

export function buildThingsFile(projects: readonly Project[], goals: readonly Goal[]): { filename: string; text: string } {
  const data = exportThings(projects, goals as readonly ExportGoal[]);
  const lines = ["Вещи с верстака", ""];
  data.projects.forEach((project, index) => {
    lines.push(`${index + 1}. ${project.title}`);
    if (project.finishedAt) lines.push(`Готово: ${shelfDate(project.finishedAt)}`);
    else lines.push(`Создано: ${shelfDate(project.createdAt)}`);
    const steps = project.steps.length;
    const minutes = project.minutes ?? 0;
    lines.push(`Шагов ${steps}${minutes > 0 ? `, минут ${minutes}` : ""}`);
    if (project.resultNote) lines.push(`Результат: ${project.resultNote}`);
    if (project.readyWhen) lines.push(`Признаки: ${project.readyWhen.join("; ")}`);
    lines.push("");
  });
  lines.push("---", JSON.stringify(data, null, 2));
  return { filename: THINGS_FILENAME, text: lines.join("\n") };
}

/** True the first time this project is finished on this device. No nickname in the key. */
export function takeReadyMoment(projectId: string, store: Pick<Storage, "getItem" | "setItem"> | null): boolean {
  if (!store) return true;
  let seen: string[] = [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(READY_SEEN_KEY) ?? "[]");
    if (Array.isArray(parsed)) seen = parsed.filter((item): item is string => typeof item === "string");
  } catch {
    seen = [];
  }
  if (seen.includes(projectId)) return false;
  try {
    store.setItem(READY_SEEN_KEY, JSON.stringify([...seen, projectId]));
  } catch {
    return true;
  }
  return true;
}

export function downloadText(file: { filename: string; text: string }): void {
  const blob = new Blob([file.text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  link.click();
  URL.revokeObjectURL(url);
}
