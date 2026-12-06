import { useState } from "react";
import { LIFE_SPHERES, lockedPlaceFor, slotLimit, type LifeSphereId, type Project } from "@levex/domain";
import {
  addProjectStep,
  createProject,
  deleteProject,
  deleteProjectStep,
  finishProject,
  startProjectStep,
  updateProject,
  type Goal,
} from "../api";
import { BenchArt, ItemArt, useGrow } from "./art";
import { benchError } from "../i18n/workshopError";
import { useI18n } from "../i18n/useI18n";
import { useWorkshop } from "./copy";
import { ReadyMoment, ShowLive } from "./moments";
import {
  buildThingsFile,
  downloadText,
  drawnStage,
  forgetReadyMoment,
  projectMinutes,
  shelfBoards,
  shelfDate,
  shelfHeading,
  sphereTint,
  stepXpLabel,
  takeReadyMoment,
} from "./model";
import type { DailyLedger } from "@levex/domain";

type View = "bench" | "new" | "edit" | "add" | "result" | "shelf" | "parked" | "export";

export function WorkshopScreen({
  projects,
  goals,
  level,
  now,
  busy,
  reducedMotion,
  sphereName,
  onBack,
  onChanged,
  onActivity,
  onComplete,
  onQuickProof,
  capLedger,
  projectsNote,
  slotsOpened,
}: {
  projects: readonly Project[];
  goals: readonly Goal[];
  level: number;
  now: Date;
  busy: boolean;
  reducedMotion: boolean;
  sphereName: (id: string) => string;
  onBack: () => void;
  onChanged: () => Promise<unknown> | void;
  onActivity: (goal: Goal) => void;
  onComplete: (goalId: string) => void;
  onQuickProof: () => void;
  /** Server cap, merged so a deleted goal cannot make the card promise XP again. */
  capLedger?: DailyLedger;
  projectsNote?: string | null;
  slotsOpened?: number;
}) {
  const WS = useWorkshop();
  const { locale, t } = useI18n();
  const [view, setView] = useState<View>("bench");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Project | null>(null);
  const [moment, setMoment] = useState<Project | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const active = projects.filter((project) => project.status === "active");
  const current = active.find((project) => project.id === focusId) ?? active[0] ?? null;
  const done = projects.filter((project) => project.status === "done");
  const parked = projects.filter((project) => project.status === "parked");

  async function run(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (err) {
      setError(benchError(err, t, locale));
    }
  }

  return (
    <section className="workshop" aria-label={WS.bench} data-workshop="" style={{ position: "relative" }}>
      <header className="page-head">
        <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" onClick={view === "bench" ? onBack : () => setView("bench")}>
          <span className="lx-btn__in"><span className="lx-flip-rtl">←</span> {WS.back}</span>
        </button>
        <h2>{view === "shelf" ? WS.shelf : view === "parked" ? WS.aside : view === "export" ? WS.take : WS.bench}</h2>
      </header>
      {projectsNote ? <p role="status" className="ws-step__meta">{projectsNote}</p> : null}
      {error ? <p role="status" className="ws-step__meta">{error}</p> : null}
      {view === "bench" ? (
        current ? (
          <Bench
            project={current}
            projects={active}
            goals={goals}
            now={now}
            busy={busy}
            menu={menu}
            onPick={setFocusId}
            onMenu={setMenu}
            onActivity={onActivity}
            onComplete={onComplete}
            onQuickProof={onQuickProof}
            onShelf={() => setView("shelf")}
            onAdd={() => setView("add")}
            onEdit={() => setView("edit")}
            onPark={() => void run(async () => { await updateProject(current.id, { status: "parked" }); setMenu(false); })}
            onFinish={() => { setMenu(false); setView("result"); }}
            onRemoveStep={(stepId) => void run(async () => { await deleteProjectStep(current.id, stepId); })}
            onError={(err) => setError(benchError(err, t, locale))}
            doneCount={done.length}
            parkedCount={parked.length}
            onParked={() => setView("parked")}
            capLedger={capLedger}
          />
        ) : (
          <Empty onCreate={() => setView("new")} onShelf={() => setView("shelf")} onParked={() => setView("parked")} parkedCount={parked.length} onQuickProof={onQuickProof} doneCount={done.length} />
        )
      ) : null}
      {view === "new" ? (
        <NewProject level={level} sphereName={sphereName} busy={busy} onSubmit={(input) => void run(async () => { await createProject(input); setView("bench"); })} />
      ) : null}
      {view === "edit" && current ? (
        <EditProject project={current} busy={busy} onSubmit={(title) => void run(async () => { await updateProject(current.id, { title }); setView("bench"); })} />
      ) : null}
      {view === "add" && current ? (
        <AddStep busy={busy} onSubmit={(title) => void run(async () => { await addProjectStep(current.id, title); setView("bench"); })} />
      ) : null}
      {view === "result" && current ? (
        <ResultForm
          project={current}
          busy={busy}
          onSubmit={(note, marks) => void run(async () => {
            const saved = await finishProject(current.id, note, marks);
            setView("bench");
            if (takeReadyMoment(saved.id, safeStorage())) setMoment(saved);
          })}
        />
      ) : null}
      {view === "shelf" ? (
        <Shelf
          projects={done}
          goals={goals}
          onShow={setShow}
          onExport={() => setView("export")}
          onParked={() => setView("parked")}
          parkedCount={parked.length}
          confirmId={confirmId}
          onAsk={setConfirmId}
          onDelete={(id) => void run(async () => { await deleteProject(id); forgetReadyMoment(id, safeStorage()); setConfirmId(null); })}
        />
      ) : null}
      {view === "parked" ? (
        <Parked
          projects={parked}
          goals={goals}
          activeCount={active.length}
          slotsOpened={slotsOpened ?? done.length}
          confirmId={confirmId}
          onAsk={setConfirmId}
          onReturn={(id) => void run(async () => { await updateProject(id, { status: "active" }); setView("bench"); setFocusId(id); })}
          onDelete={(id) => void run(async () => { await deleteProject(id); forgetReadyMoment(id, safeStorage()); setConfirmId(null); })}
        />
      ) : null}
      {view === "export" ? <ExportPanel projects={projects} goals={goals} /> : null}
      {show ? (
        <ShowLive project={show} minutes={projectMinutes(show, goals)} onClose={() => setShow(null)} />
      ) : null}
      {moment ? (
        <ReadyMoment title={moment.title} tint={sphereTint(moment.sphere)} reducedMotion={reducedMotion} onClose={() => setMoment(null)} />
      ) : null}
    </section>
  );
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function Empty({ onCreate, onShelf, onParked, parkedCount, onQuickProof, doneCount }: { onCreate: () => void; onShelf: () => void; onParked: () => void; parkedCount: number; onQuickProof: () => void; doneCount: number }) {
  const WS = useWorkshop();
  return (
    <div data-workshop-view="empty">
      <div className="ws-room" style={{ ["--ws-tint" as string]: "var(--lx-place-workshop)" }}>
        <BenchArt stage={0} growing={false} empty />
      </div>
      <h3>{WS.emptyTitle}</h3>
      <button type="button" className="lx-btn lx-btn--primary" onClick={onCreate}>{WS.ownIdea}</button>
      <Footer doneCount={doneCount} parkedCount={parkedCount} onShelf={onShelf} onParked={onParked} onQuickProof={onQuickProof} />
    </div>
  );
}

function Bench({
  project,
  projects,
  goals,
  now,
  busy,
  menu,
  onPick,
  onMenu,
  onActivity,
  onComplete,
  onQuickProof,
  onShelf,
  onAdd,
  onEdit,
  onPark,
  onFinish,
  onRemoveStep,
  onError,
  doneCount,
  parkedCount,
  onParked,
  capLedger,
}: {
  project: Project;
  projects: readonly Project[];
  goals: readonly Goal[];
  now: Date;
  busy: boolean;
  menu: boolean;
  onPick: (id: string) => void;
  onMenu: (open: boolean) => void;
  onActivity: (goal: Goal) => void;
  onComplete: (goalId: string) => void;
  onQuickProof: () => void;
  onShelf: () => void;
  onAdd: () => void;
  onEdit: () => void;
  onPark: () => void;
  onFinish: () => void;
  onRemoveStep: (stepId: string) => void;
  onError: (err: unknown) => void;
  doneCount: number;
  parkedCount: number;
  onParked: () => void;
  capLedger?: DailyLedger;
}) {
  const WS = useWorkshop();
  const stage = drawnStage(project);
  const benchStage = (stage > 3 ? 3 : stage) as 0 | 1 | 2 | 3;
  const growing = useGrow(project.id, benchStage);
  const tint = sphereTint(project.sphere);
  const doing = project.steps.find((step) => step.status === "doing") ?? project.steps.find((step) => step.status === "todo");
  const index = doing ? project.steps.findIndex((step) => step.id === doing.id) + 1 : project.steps.length;
  const goal = doing ? goals.find((item) => item.stepId === doing.id && item.status === "open") : undefined;
  const xp = stepXpLabel(goal, goals, now, capLedger);
  const stepsDone = project.steps.filter((step) => step.status === "done").length;
  const allDone = project.steps.every((step) => step.status === "done");
  const canClose = allDone && stepsDone >= 2;
  const closeHint = canClose ? null : !allDone ? WS.stepsLeft : WS.needTwo;
  const [dropId, setDropId] = useState<string | null>(null);
  const focusAt = doing ? project.steps.findIndex((step) => step.id === doing.id) : 0;
  const windowStart = Math.max(0, Math.min(focusAt, project.steps.length - 4));
  const visible = project.steps.slice(windowStart, windowStart + 4);
  const hiddenBefore = windowStart;

  async function ensureGoal(): Promise<Goal | undefined> {
    if (!doing) return undefined;
    if (goal) return goal;
    if (doing.status !== "todo") return undefined;
    const started = await startProjectStep(project.id, doing.id);
    return started.goal;
  }

  return (
    <div data-workshop-view="bench" data-project={project.id} style={{ ["--ws-tint" as string]: tint }}>
      {projects.length > 1 ? (
        <div className="ws-foot">
          {projects.map((item) => (
            <button key={item.id} type="button" className="lx-btn lx-btn--secondary lx-btn--sm" aria-pressed={item.id === project.id} onClick={() => onPick(item.id)}>{item.title}</button>
          ))}
        </div>
      ) : null}
      <div className="ws-room">
        <div className="ws-plate">
          <b>{project.title}</b>
          <small>{WS.stepOf(index, project.steps.length)}</small>
        </div>
        <BenchArt stage={benchStage} growing={growing} empty={false} />
      </div>
      <ol className="ws-path">
        {([0, 1, 2, 3, 4] as const).map((item) => (
          <li key={item} className={item > benchStage ? "is-ahead" : item === benchStage ? "is-now" : undefined}>
            <ItemArt stage={item === 4 ? 3 : item} suffix={`path-${project.id}-${item}`} label="" />
          </li>
        ))}
      </ol>
      {doing ? (
        <article className="ws-step">
          <p className="ws-step__kicker">{WS.stepKicker}</p>
          <h3 className="ws-step__title">{doing.title}</h3>
          <p className={`ws-step__meta ws-xp${xp.quiet ? " is-quiet" : ""}`} data-xp={xp.quiet ? "none" : "yes"}>{xp.text}</p>
          <div className="ws-step__btns">
            <button type="button" className="lx-btn lx-btn--secondary" disabled={busy} onClick={() => void ensureGoal().then((next) => { if (next) onActivity(next); }).catch((err: unknown) => onError(err))}>{WS.start}</button>
            <button type="button" className="lx-btn lx-btn--primary" disabled={busy} onClick={() => void ensureGoal().then((next) => { if (next) onComplete(next.id); }).catch((err: unknown) => onError(err))}>{WS.done}</button>
          </div>
        </article>
      ) : canClose ? (
        <button type="button" className="lx-btn lx-btn--primary" disabled={busy} onClick={onFinish}>{WS.toShelf}</button>
      ) : (
        <p className="ws-step__meta">{stepsDone < 2 ? WS.needTwo : WS.allDone}</p>
      )}
      {!allDone && doing ? <p className="ws-step__meta">{WS.stepsLeft}</p> : null}
      <ul className="ws-steps">
        {hiddenBefore > 0 ? <li className="ws-steps__more">{WS.moreSteps(hiddenBefore)}</li> : null}
        {visible.map((step) => (
          <li key={step.id} className={step.status === "done" ? "is-done" : step.id === doing?.id ? "is-current" : undefined}>
            <i>{step.status === "done" ? "✓" : step.status === "skipped" ? "·" : project.steps.indexOf(step) + 1}</i>
            {step.title}
            {step.status === "todo" && project.steps.length > 1 ? (
              dropId === step.id ? (
                <div role="group" aria-label={WS.confirmStep} onKeyDown={(event) => { if (event.key === "Escape") setDropId(null); }}>
                  <p>{WS.confirmStep}</p>
                  <button type="button" onClick={() => setDropId(null)}>{WS.keep}</button>
                  <button type="button" onClick={() => { setDropId(null); onRemoveStep(step.id); }}>{WS.yesRemove}</button>
                </div>
              ) : (
                <button type="button" onClick={() => setDropId(step.id)}>{WS.removeStep}</button>
              )
            ) : null}
          </li>
        ))}
        {windowStart + visible.length < project.steps.length ? <li className="ws-steps__more">{WS.moreSteps(project.steps.length - windowStart - visible.length)}</li> : null}
      </ul>
      <div className="ws-foot">
        <button type="button" className="lx-btn lx-btn--secondary" aria-expanded={menu} aria-label={WS.more} onClick={() => onMenu(!menu)}>⋯</button>
        {menu ? (
          <div role="menu" onKeyDown={(event) => { if (event.key === "Escape") onMenu(false); }}>
            <button type="button" role="menuitem" onClick={onAdd}>{WS.addStep}</button>
            <button type="button" role="menuitem" onClick={onEdit}>{WS.edit}</button>
            <button type="button" role="menuitem" onClick={onPark}>{WS.park}</button>
            <button
              type="button"
              role="menuitem"
              aria-disabled={closeHint ? true : undefined}
              aria-describedby={closeHint ? "ws-close-hint" : undefined}
              onClick={() => { if (!closeHint) onFinish(); }}
            >
              {WS.finish}
            </button>
            {closeHint ? <p id="ws-close-hint">{closeHint}</p> : null}
          </div>
        ) : null}
      </div>
      <Footer doneCount={doneCount} parkedCount={parkedCount} onShelf={onShelf} onParked={onParked} onQuickProof={onQuickProof} />
    </div>
  );
}

function Footer({
  doneCount,
  parkedCount,
  onShelf,
  onParked,
  onQuickProof,
}: {
  doneCount: number;
  parkedCount: number;
  onShelf: () => void;
  onParked: () => void;
  onQuickProof: () => void;
}) {
  const WS = useWorkshop();
  return (
    <div className="ws-foot">
      <button type="button" className="ws-shelf-btn" onClick={onShelf}>{WS.shelf}{doneCount > 0 ? ` (${doneCount})` : ""}</button>
      <button type="button" className="ws-link" onClick={onParked}>{WS.aside}{parkedCount > 0 ? ` (${parkedCount})` : ""}</button>
      <button type="button" className="ws-link" onClick={onQuickProof}>{WS.quick}</button>
    </div>
  );
}

function NewProject({
  level,
  sphereName,
  busy,
  onSubmit,
}: {
  level: number;
  sphereName: (id: string) => string;
  busy: boolean;
  onSubmit: (input: { title: string; idea?: string; sphere: LifeSphereId; steps: Array<{ title: string }> }) => void;
}) {
  const WS = useWorkshop();
  const spheres = LIFE_SPHERES.filter((sphere) => !lockedPlaceFor(sphere.id, level));
  const [title, setTitle] = useState("");
  const [idea, setIdea] = useState("");
  const [sphere, setSphere] = useState<LifeSphereId>("creativity");
  const [steps, setSteps] = useState<string[]>([""]);
  return (
    <form className="ws-form" data-workshop-view="new" onSubmit={(event) => {
      event.preventDefault();
      const filled = steps.map((item) => item.trim()).filter(Boolean);
      onSubmit({ title: title.trim(), idea: idea.trim() || undefined, sphere, steps: filled.map((item) => ({ title: item })) });
    }}>
      <p className="ws-step__kicker">{WS.grow}</p>
      <ol className="ws-path">
        {([0, 1, 2, 3, 4] as const).map((stage) => (
          <li key={stage} className={stage === 0 ? "is-now" : "is-ahead"}><ItemArt stage={stage === 4 ? 3 : stage} suffix={`new-${stage}`} /></li>
        ))}
      </ol>
      <p className="ws-step__meta">{WS.firstOnBench}</p>
      <label className="ws-field"><span>{WS.name}</span><input value={title} maxLength={60} required onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="ws-field"><span>{WS.idea}</span><small>{WS.ideaHint}</small><textarea value={idea} maxLength={200} onChange={(event) => setIdea(event.target.value)} /></label>
      <fieldset>
        <legend>{WS.steps}</legend>
        <p className="ws-step__meta">{WS.stepHint}</p>
        {steps.map((step, index) => (
          <input key={index} aria-label={`${WS.steps} ${index + 1}`} value={step} maxLength={80} onChange={(event) => setSteps(steps.map((item, at) => at === index ? event.target.value : item))} />
        ))}
        {steps.length < 12 ? (
          <button type="button" className="lx-btn lx-btn--secondary" onClick={() => setSteps([...steps, ""])}>{WS.addOne}</button>
        ) : null}
      </fieldset>
      <fieldset>
        <legend>{WS.sphere}</legend>
        <div className="ws-ideas">
          {spheres.map((item) => (
            <button key={item.id} type="button" className="ws-idea" aria-pressed={sphere === item.id} onClick={() => setSphere(item.id)}>{sphereName(item.id)}</button>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="lx-btn lx-btn--primary ws-form__submit" disabled={busy}>{WS.begin}</button>
    </form>
  );
}

function EditProject({ project, busy, onSubmit }: { project: Project; busy: boolean; onSubmit: (title: string) => void }) {
  const WS = useWorkshop();
  const [title, setTitle] = useState(project.title);
  return (
    <form data-workshop-view="edit" onSubmit={(event) => { event.preventDefault(); onSubmit(title.trim()); }}>
      <label>{WS.name}<input value={title} maxLength={60} required onChange={(event) => setTitle(event.target.value)} /></label>
      <button type="submit" className="lx-btn lx-btn--primary" disabled={busy}>{WS.save}</button>
    </form>
  );
}

function AddStep({ busy, onSubmit }: { busy: boolean; onSubmit: (title: string) => void }) {
  const WS = useWorkshop();
  const [title, setTitle] = useState("");
  return (
    <form data-workshop-view="add" onSubmit={(event) => { event.preventDefault(); onSubmit(title.trim()); }}>
      <label>{WS.addStep}<input value={title} maxLength={80} required onChange={(event) => setTitle(event.target.value)} /></label>
      <p className="ws-step__meta">{WS.stepHint}</p>
      <button type="submit" className="lx-btn lx-btn--primary" disabled={busy}>{WS.addOne}</button>
    </form>
  );
}

function ResultForm({
  project,
  busy,
  onSubmit,
}: {
  project: Project;
  busy: boolean;
  onSubmit: (note: string, marks?: boolean[]) => void;
}) {
  const WS = useWorkshop();
  const [note, setNote] = useState("");
  const [marks, setMarks] = useState<boolean[]>(() => (project.readyWhen ?? []).map(() => false));
  const stage = drawnStage(project);
  return (
    <form data-workshop-view="result" style={{ ["--ws-tint" as string]: sphereTint(project.sphere) }} onSubmit={(event) => {
      event.preventDefault();
      onSubmit(note.trim(), project.readyWhen && project.readyWhen.length > 0 ? marks : undefined);
    }}>
      <ItemArt stage={stage > 3 ? 3 : stage} suffix="result" label={project.title} />
      <label>{WS.resultTitle}<textarea value={note} maxLength={140} required onChange={(event) => setNote(event.target.value)} /></label>
      {project.readyWhen && project.readyWhen.length > 0 ? (
        <fieldset>
          <legend>{WS.resultHint}</legend>
          {project.readyWhen.map((line, index) => (
            <label key={line}>
              <input type="checkbox" checked={marks[index] ?? false} onChange={(event) => setMarks(marks.map((item, at) => at === index ? event.target.checked : item))} />
              {line}
            </label>
          ))}
        </fieldset>
      ) : <p className="ws-step__meta">{WS.resultPlain}</p>}
      <button type="submit" className="lx-btn lx-btn--primary" disabled={busy}>{WS.toShelf}</button>
    </form>
  );
}

function Shelf({
  projects,
  goals,
  onShow,
  onExport,
  onParked,
  parkedCount,
  confirmId,
  onAsk,
  onDelete,
}: {
  projects: readonly Project[];
  goals: readonly Goal[];
  onShow: (project: Project) => void;
  onExport: () => void;
  onParked: () => void;
  parkedCount: number;
  confirmId: string | null;
  onAsk: (id: string | null) => void;
  onDelete: (id: string) => void;
}) {
  const WS = useWorkshop();
  const boards = shelfBoards(projects);
  const heading = shelfHeading(projects.length);
  return (
    <div data-workshop-view="shelf">
      {projects.length === 0 ? <p className="ws-step__meta" role="status">{WS.shelfEmpty}</p> : null}
      {heading ? <h3>{heading}</h3> : null}
      {boards.map((board, index) => (
        <ul key={index} className="ws-board" data-board={index + 1}>
          {board.map((project) => (
            <li key={project.id} className="ws-thing" style={{ ["--ws-tint" as string]: sphereTint(project.sphere) }}>
              <ItemArt stage={4} suffix={`shelf-${project.id}`} label={project.title} />
              <div>
                <p className="ws-thing__title">{project.title}</p>
                <p className="ws-thing__meta">
                  <bdi className="ws-num">{shelfDate(project.finishedAt)}</bdi>
                  {" · "}{WS.stepsCount(project.steps.filter((step) => step.status === "done").length)}
                  {projectMinutes(project, goals) > 0 ? ` · ${WS.minutes(projectMinutes(project, goals))}` : ""}
                </p>
                {project.resultNote ? <p className="ws-thing__note">{project.resultNote}</p> : null}
                <div className="ws-thing__acts">
                  <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" onClick={() => onShow(project)}>{WS.show}</button>
                  <button type="button" className="ws-icon-btn" aria-label={WS.remove} onClick={() => onAsk(project.id)}>{WS.remove}</button>
                </div>
                {confirmId === project.id ? (
                  <div>
                    <p>{WS.confirm}</p>
                    <button type="button" onClick={() => onAsk(null)}>{WS.keep}</button>
                    <button type="button" onClick={() => onDelete(project.id)}>{WS.yesDelete}</button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ))}
      <button type="button" className="ws-link" onClick={onParked}>{WS.aside}{parkedCount > 0 ? ` (${parkedCount})` : ""}</button>
      <button type="button" className="lx-btn lx-btn--secondary" onClick={onExport}>{WS.take}</button>
    </div>
  );
}

function Parked({
  projects,
  goals,
  activeCount,
  slotsOpened,
  confirmId,
  onAsk,
  onReturn,
  onDelete,
}: {
  projects: readonly Project[];
  goals: readonly Goal[];
  activeCount: number;
  slotsOpened: number;
  confirmId: string | null;
  onAsk: (id: string | null) => void;
  onReturn: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const WS = useWorkshop();
  const free = activeCount < slotLimit(slotsOpened);
  return (
    <ul data-workshop-view="parked">
      {projects.map((project) => {
        const doneSteps = project.steps.filter((step) => step.status === "done").length;
        return (
          <li key={project.id} className="ws-thing" style={{ ["--ws-tint" as string]: sphereTint(project.sphere) }}>
            <ItemArt stage={drawnStage(project)} suffix={`park-${project.id}`} label={project.title} />
            <div>
              <p className="ws-thing__title">{project.title}</p>
              <p className="ws-thing__meta">{WS.doneOf(doneSteps, project.steps.length)}</p>
              <p className="ws-thing__meta">{projectMinutes(project, goals) > 0 ? WS.minutes(projectMinutes(project, goals)) : ""}</p>
              <button type="button" className="lx-btn lx-btn--primary lx-btn--sm" disabled={!free} onClick={() => onReturn(project.id)}>{WS.return}</button>
              {!free ? <p className="ws-step__meta">{WS.noSlot}</p> : null}
              <button type="button" className="ws-icon-btn" aria-label={WS.remove} onClick={() => onAsk(project.id)}>{WS.remove}</button>
              {confirmId === project.id ? (
                <div>
                  <p>{WS.confirm}</p>
                  <button type="button" onClick={() => onAsk(null)}>{WS.keep}</button>
                  <button type="button" onClick={() => onDelete(project.id)}>{WS.yesDelete}</button>
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ExportPanel({ projects, goals }: { projects: readonly Project[]; goals: readonly Goal[] }) {
  const WS = useWorkshop();
  const file = buildThingsFile(projects, goals, WS.exportLabels);
  return (
    <div data-workshop-view="export">
      <p>{WS.exportHas}</p>
      <p>{WS.exportLacks}</p>
      <p className="ws-step__meta">{WS.fileKind}</p>
      <button type="button" className="lx-btn lx-btn--primary" onClick={() => downloadText(file)}>{WS.download}</button>
    </div>
  );
}
