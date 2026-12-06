import {
  DEFAULT_AVATAR_CONFIG,
  MAP_NODES,
  NICKNAME_MAX_LENGTH,
  PIN_LIMIT_MESSAGE,
  PINS_PER_DAY,
  isLengthLimitMessage,
  XP_PER_LEVEL,
  MARK_WINDOW_DAYS,
  markWindow,
  lockedPlaceFor,
  playerDay,
  shiftDay,
  templateKeyOf,
  type AvatarConfig,
  type LifeSphereId,
  type MapNodeId,
  type NoXpReason,
  type ReflectionFeeling,
} from "@levex/domain";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  askAssistant,
  completeGoal,
  createArtifact,
  createGoal,
  deleteGoal,
  errorMessage,
  generateAvatar,
  isServerDown,
  goalFromTemplate,
  loadRoom,
  mergePlayer,
  pinGoal,
  unpinGoal,
  repeatGoal,
  saveAvatar,
  saveReflection,
  undoGoal,
  updateNickname,
  uploadImage,
  type Goal,
  type Placement,
  type Player,
  type Project,
} from "./api";
import { Portrait } from "./avatar/Portrait";
import { ScreenFallback } from "./ScreenFallback";
import { ASSISTANT_ROBOT_SIZE, ROBOT_STATES, happyRobotSrc, robotSrc, type RobotState } from "./assistant/art";
import { JoyMap, type MapJoy } from "./assistant/JoyMap";
import { Milestone } from "./assistant/Milestone";
import "./assistant/levex-joy.css";
import { JOY_MAP_MS, JOY_MAP_STATIC_MS, mapRobotLook, milestoneLive, milestoneStore, pendingPraise, placeProgress, praiseFor, takeMilestone, type Praise } from "./assistant/joy";
import { rememberChatOpened, shouldShowTapMarker, tapMarkerSrc } from "./assistant/tapMarker";
import { emptyDayActive, useAssistantHint } from "./assistant/hints";
import { HintBubble, hintRobotSrc } from "./assistant/HintBubble";
import { Check, PhotoPick, Toast } from "./Controls";
import { HomeMap, mapStates } from "./HomeMap";
import { WorkshopScreen } from "./workshop/WorkshopScreen";
import { mergeCapLedger } from "./capLedger";
import { EmptyState, MissionsView, TodayPanel, type MissionActions } from "./Missions";
import { AfterMission, type AfterMissionInfo } from "./daily/AfterMission";
import { availableOn, planChips, placeForSphere, pinnedToday, todayBoard, xpHint, type MissionFilter, type PlanChip } from "./map/missions";
import { segments } from "./map/placeSheet";
import { sphereRows } from "./map/resources";
import { HEX_LEVEL_URL, tabIconUrl, uiIconUrl, type HeaderIcon, type TabIcon } from "./theme/uiArt";
import { useReducedMotion } from "./theme/useReducedMotion";
import { KitIcon, SPHERE_ICON } from "./map/KitIcon";
import { Logo } from "./Logo";
import { HelpScreen } from "./help/HelpScreen";
import { ServerDown } from "./ServerDown";
import { RU_BLOCK, displayTitle, fill, formatNumber, marksLine, noXpText, pinLimit, placeLabel, placeLocked } from "./i18n";
import { Ltr } from "./i18n/Mixed";
import { LocaleSwitch } from "./i18n/LocaleSwitch";
import { useI18n } from "./i18n/useI18n";

/** Heavy screens stay out of the first load. The map, «Сегодня» and the tab bar do not wait for them. */
const AvatarBuilder = lazy(() => import("./AvatarBuilder").then((m) => ({ default: m.AvatarBuilder })));
const AssistantChat = lazy(() => import("./assistant/AssistantChat").then((m) => ({ default: m.AssistantChat })));
const ActivityScreen = lazy(() => import("./daily/ActivityScreen").then((m) => ({ default: m.ActivityScreen })));
const PlaceSheet = lazy(() => import("./PlaceSheet").then((m) => ({ default: m.PlaceSheet })));
const TodayRecords = lazy(() => import("./journal/Journal").then((m) => ({ default: m.TodayRecords })));
const WeekJournal = lazy(() => import("./journal/Journal").then((m) => ({ default: m.WeekJournal })));

type Tab = "map" | "missions" | "resources" | "profile";

/** Proof sheet: for a Workshop mission (goal) or, from the map button, a new Workshop mission. */
interface ProofTarget {
  goal: Goal | null;
}

export function App() {
  const { locale, t } = useI18n();
  const tabTitle: Record<Tab, string> = { map: t.nav.map, missions: t.nav.missions, resources: t.nav.resources, profile: t.nav.profile };
  const [player, setPlayer] = useState<Player | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsNote, setProjectsNote] = useState<string | null>(null);
  const [bench, setBench] = useState(false);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [tab, setTab] = useState<Tab>("map");
  const [missionPlace, setMissionPlace] = useState<MissionFilter>(null);
  const [building, setBuilding] = useState(false);
  const [draft, setDraft] = useState<AvatarConfig>(DEFAULT_AVATAR_CONFIG);
  const [nodeId, setNodeId] = useState<MapNodeId | null>(null);
  const [proof, setProof] = useState<ProofTarget | null>(null);
  /** «Начать»: the mission on the activity screen (spec №2). */
  const [activity, setActivity] = useState<Goal | null>(null);
  /** After a completion: «Повторить завтра?» + «Как прошло?» (spec №1, №3). */
  const [after, setAfter] = useState<AfterMissionInfo | null>(null);
  const closeActivity = useCallback(() => setActivity(null), []);
  const closeAfter = useCallback(() => setAfter(null), []);
  const [cheer, setCheer] = useState(false);
  const [chat, setChat] = useState(false);
  const [robotState, setRobotState] = useState<RobotState>("idle");
  const robotRef = useRef<HTMLButtonElement>(null);
  const [tapMarker, setTapMarker] = useState(shouldShowTapMarker);
  const openChat = useCallback(() => {
    setChat(true);
    rememberChatOpened();
    setTapMarker(false);
  }, []);
  const closeChat = useCallback(() => {
    setChat(false);
    setRobotState("idle");
  }, []);
  // scene16 joy: A on the map, B in the chat, C for new places. Visual only; nothing here changes XP or the API.
  const [mapJoy, setMapJoy] = useState<MapJoy | null>(null);
  const [robotHappy, setRobotHappy] = useState(false);
  const joyTimers = useRef<number[]>([]);
  const [lastPraise, setLastPraise] = useState<Praise | null>(null);
  const praised = useRef(new Set<string>());
  const [, setPraisedTick] = useState(0);
  const onPraised = useCallback((key: string) => {
    praised.current.add(key);
    setPraisedTick((n) => n + 1);
  }, []);
  const [milestone, setMilestone] = useState<number | null>(null);
  const [milestoneText, setMilestoneText] = useState("");
  const closeMilestone = useCallback(() => {
    setMilestone(null);
    setMilestoneText("");
  }, []);
  useEffect(() => () => joyTimers.current.forEach((timer) => window.clearTimeout(timer)), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  // Polish 1: in demo mode the header (with «Демо-данные») stays on screen while scrolling.
  const demo = isDemoMode();
  const [topEl, setTopEl] = useState<HTMLElement | null>(null);
  useStickyTop(topEl, demo);
  const compactTop = useCompactTop(demo);

  // Only the newest reload is applied: an older one that finishes later must not bring back old XP/level.
  const refreshSeq = useRef(0);
  async function refresh(): Promise<{ player: Player; goals: Goal[] }> {
    const seq = ++refreshSeq.current;
    const data = await loadRoom();
    if (seq !== refreshSeq.current) return data;
    setPlayer(data.player);
    setGoals(data.goals);
    setPlacements(data.placements);
    setProjects(data.projects);
    setProjectsNote(data.projectsNote ?? null);
    if (data.player.avatarConfig) setDraft(data.player.avatarConfig);
    return data;
  }

  /** Level, XP bar and profile follow a mark / «Отменить» answer at once, before the reload finishes. */
  function applyAnswer(goal: Goal, progress: Player["progress"]) {
    setPlayer((current) => (current ? { ...current, progress } : current));
    setGoals((list) => list.map((item) => (item.id === goal.id ? goal : item)));
  }

  // P1 (S-1): the first load failed because the server is down → an honest screen, not zero XP.
  // P3 review: any other first-load failure (4xx, broken JSON) gets the same screen with «Обновить», not endless placeholders.
  const [serverDown, setServerDown] = useState<{ busy: boolean; failedAgain: boolean; kind: "down" | "failed" } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  function firstLoad(retry: boolean) {
    if (retry) setServerDown((current) => ({ busy: true, failedAgain: false, kind: current?.kind ?? "down" }));
    refresh()
      .then(() => setServerDown(null))
      .catch((err: unknown) => {
        setServerDown({ busy: false, failedAgain: retry, kind: isServerDown(err) ? "down" : "failed" });
      });
  }
  useEffect(() => {
    firstLoad(false);
  }, []);

  const level = player?.progress.level ?? 1;
  /** Teen default: the server omits this or sends false, and the photo controls stay hidden. */
  const photosOn = player?.photos === true;
  const xp = player?.progress.xp ?? 0;
  const into = xp % XP_PER_LEVEL;
  const config = player?.avatarConfig ?? DEFAULT_AVATAR_CONFIG;
  const reducedMotion = useReducedMotion();
  const states = mapStates(level, goals);
  const shownGoals = goals.map((goal) => {
    const title = projects.find((project) => project.id === goal.projectId)?.title;
    return title ? { ...goal, benchLabel: `Верстак: ${title}` } : goal;
  });
  const now = new Date();
  const ledger = mergeCapLedger(goals, now, player?.today);
  const plan = planChips(goals, level, now, player?.progress.xpBySphere ?? {}, undefined, ledger);
  const todayNow = todayBoard(goals, now, 3, ledger);
  // Assistant hints (scene17): only once the room is loaded, so an empty first render does not count.
  const { hint, dismiss: dismissHint } = useAssistantHint(
    {
      own_cap: player !== null && ledger.ownAwarded >= ledger.ownAwardCap,
      empty_day: emptyDayActive({ loaded: player !== null, planCount: plan.length, openToday: todayNow.open.length, doneToday: todayNow.doneToday }),
    },
    now,
  );
  const hintText = hint === "own_cap" ? t.hints.ownCap : plan.some((chip) => chip.kind === "repeat") ? t.hints.emptyDayRepeat : t.hints.emptyDayNew;
  // The bubble belongs to the map robot: not while the chat is open.
  const mapHint = hint && !chat ? hint : null;
  // scene16 A: calm joy for a moment after a mark, then the usual art (hint pose or idle).
  const robotLook = mapRobotLook({ hint: mapHint !== null, chat, joyUntil: robotHappy ? Number.POSITIVE_INFINITY : null, now: 0 });
  // scene16 A: segments the last mark added glow gold (only with XP, never with reduced motion).
  const goldFrom = mapJoy && mapJoy.gainedXp > 0 && !reducedMotion
    ? Math.floor(xp / XP_PER_LEVEL) !== Math.floor((xp - mapJoy.gainedXp) / XP_PER_LEVEL)
      ? 0
      : Math.round((((xp - mapJoy.gainedXp) % XP_PER_LEVEL) / XP_PER_LEVEL) * 20)
    : Number.POSITIVE_INFINITY;

  // Preload the robot states so switching does not flash (scene15 INTEGRATION.md).
  useEffect(() => {
    for (const state of ROBOT_STATES) new Image().src = robotSrc(state, reducedMotion);
  }, [reducedMotion]);

  function say(text: string) {
    setToast({ id: Date.now(), text });
  }

  /** Dock: switching sections leaves the builder and clears an old error. */
  function pick(next: Tab) {
    setBuilding(false);
    setError(null);
    if (next === "missions") setMissionPlace(null);
    setTab(next);
    window.scrollTo?.(0, 0);
  }

  /** Mission list of one place (the place sheet's «Миссии места», the locked hint). */
  function openMissions(id: MapNodeId | null) {
    setNodeId(null);
    setBuilding(false);
    setMissionPlace(id);
    setTab("missions");
    window.scrollTo?.(0, 0);
  }

  /**
   * «Начать» / «Войти»: Мастерская opens the bench. Other places open the activity screen for
   * their first open mission of today (spec №2), or their missions when there is none.
   */
  function enterPlace(id: MapNodeId) {
    if (id === "workshop") {
      setNodeId(null);
      // Временный гейт до каркаса локализации ru+he.
      // Решение Лии 06.12: иврит — полноценный второй язык с самого начала.
      // Пока каркаса нет, иврит открывает прежний Proof, а скамья не монтируется.
      if (locale === "he") {
        setBench(false);
        setProof({ goal: null });
        return;
      }
      setBench(true);
      return;
    }
    const sphere = MAP_NODES.find((node) => node.id === id)?.sphere;
    const today = playerDay(new Date());
    const next = goals.find((goal) => goal.status === "open" && goal.sphere === sphere && availableOn(goal, today));
    if (next) {
      setNodeId(null);
      setActivity(next);
    } else openMissions(id);
  }

  // Тот же временный гейт, если язык сменили уже на скамье: карта и прежний Proof, не пустой экран.
  useEffect(() => {
    if (locale !== "he" || !bench) return;
    setBench(false);
    setProof({ goal: null });
  }, [locale, bench]);

  /** Can «Повторить завтра» make a copy? Not in a locked place, not when tomorrow already has one. */
  function canRepeat(goal: Goal, list: readonly Goal[], lvl: number): boolean {
    if (lockedPlaceFor(goal.sphere, lvl)) return false;
    const key = templateKeyOf(goal) ?? `own:${goal.id}`;
    const tomorrow = shiftDay(playerDay(new Date()), 1);
    return !list.some((item) => item.status === "open" && item.availableFrom === tomorrow && (templateKeyOf(item) ?? "") === key);
  }

  function burst() {
    setCheer(true);
    window.setTimeout(() => setCheer(false), 1600);
  }

  /**
   * scene16: joy after a successful mark (button, Proof, «Вернуть»). Never after «Отменить».
   * A: robot calm joy 2.5 s (2 s static with reduced motion); B: one praise for this record; C: only when
   * a place level (2, 4) is crossed for the first time for this player (flag written before the show).
   */
  function joy(beforeXp: number, beforeLevel: number, done: Awaited<ReturnType<typeof completeGoal>>, list: readonly Goal[], playerId: string | undefined) {
    const gainedXp = Math.max(0, done.progress.xp - beforeXp);
    const place = placeProgress(done.goal, list);
    joyTimers.current.forEach((timer) => window.clearTimeout(timer));
    setMapJoy({ id: Date.now(), gainedXp, place: place ? { id: place.id, done: place.done, total: place.total } : null });
    setRobotHappy(true);
    joyTimers.current = [
      window.setTimeout(() => setRobotHappy(false), reducedMotion ? JOY_MAP_STATIC_MS : JOY_MAP_MS),
      window.setTimeout(() => setMapJoy(null), reducedMotion ? JOY_MAP_STATIC_MS : JOY_MAP_MS + 500),
    ];
    setLastPraise(praiseFor(done.goal, gainedXp, list));
    const level = takeMilestone(beforeLevel, done.progress.level, playerId, milestoneStore());
    if (level !== null) {
      setMilestone(level);
      setMilestoneText(milestoneLive(level));
    }
  }

  function gained(before: number, after: number, goal: Goal, message?: string, reason?: NoXpReason) {
    const title = displayTitle(goal, t);
    if (after > before) say(fill(t.toast.gained, { xp: after - before, title }, locale));
    else if (locale === "ru") say(message ?? `«${title}» выполнена`);
    else if (reason) say(noXpText(reason, { title, awardCap: player?.today?.awardCap }, locale, t));
    else say(fill(t.toast.recorded, { title }, locale));
    if (after > before) burst();
  }

  /** After a first completion: toast, then the short «Повторить завтра? / Как прошло?» sheet. */
  async function completed(before: number, done: Awaited<ReturnType<typeof completeGoal>>, wasOpen: boolean, beforeLevel = level) {
    const data = await refresh();
    gained(before, done.progress.xp, done.goal, done.message, done.reason);
    if (wasOpen) joy(before, beforeLevel, done, data.goals, data.player.id);
    if (!wasOpen) return;
    setAfter({
      goal: done.goal,
      awarded: done.awarded,
      gained: Math.max(0, done.progress.xp - before),
      message: done.message,
      canRepeat: canRepeat(done.goal, data.goals, data.player.progress.level),
    });
  }

  async function finish(goalId: string, focusMinutes?: number) {
    setBusy(true);
    setError(null);
    try {
      const before = player?.progress.xp ?? 0;
      const wasOpen = goals.find((goal) => goal.id === goalId)?.status !== "done";
      const beforeLevel = level;
      const done = await completeGoal(goalId, focusMinutes);
      setActivity(null);
      applyAnswer(done.goal, done.progress);
      await completed(before, done, wasOpen, beforeLevel);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /**
   * «Отменить» today's record (scene18): the server takes back exactly the XP it granted and frees its
   * cap slot / template mark. No confirm dialog.
   */
  const [pendingUndo, setPendingUndo] = useState<string | null>(null);
  async function undoRecord(goal: Goal) {
    setBusy(true);
    setPendingUndo(goal.id);
    setError(null);
    try {
      const answer = await undoGoal(goal.id);
      applyAnswer(answer.goal, answer.progress);
      await refresh();
      const title = displayTitle(goal, t);
      say(answer.removedXp > 0 ? fill(t.journal.undoToastXp, { title, xp: answer.removedXp }, locale) : fill(t.journal.undoToast, { title }, locale));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPendingUndo(null);
      setBusy(false);
    }
  }

  /** «Вернуть»: a new completion under the usual daily rules (may be recorded without XP). */
  async function redoRecord(goal: Goal) {
    setBusy(true);
    setPendingUndo(goal.id);
    setError(null);
    try {
      const before = player?.progress.xp ?? 0;
      const beforeLevel = level;
      const done = await completeGoal(goal.id);
      applyAnswer(done.goal, done.progress);
      const data = await refresh();
      gained(before, done.progress.xp, done.goal, done.message, done.reason);
      joy(before, beforeLevel, done, data.goals, data.player.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPendingUndo(null);
      setBusy(false);
    }
  }

  async function addMission(title: string, sphere: LifeSphereId): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const goal = await createGoal(title, sphere);
      await refresh();
      say(`Миссия «${goal.title}» добавлена`);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendProof(target: ProofTarget, caption: string, file: File | null) {
    setBusy(true);
    setError(null);
    try {
      const before = player?.progress.xp ?? 0;
      const beforeLevel = level;
      const title = caption || target.goal?.title || "Фото";
      // A Workshop mission gets the photo linked; the map button makes a new Workshop mission, as before.
      const goal = target.goal ?? (await createGoal(title, "creativity"));
      // LEVEX_PHOTOS off: text proof only. No upload, no artifact, no photo bonus.
      if (file && player?.photos === true) {
        const url = await uploadImage(file);
        await createArtifact({ title, imageUrl: url, goalId: goal.id });
      }
      const done = await completeGoal(goal.id);
      setProof(null);
      applyAnswer(done.goal, done.progress);
      await completed(before, done, goal.status !== "done", beforeLevel);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** «Да, на завтра»: a copy of the goal for the next player day (R-XP-9). */
  async function repeatTomorrow(goalId: string): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const copy = await repeatGoal(goalId, true);
      await refresh();
      return copy.id;
    } catch (err) {
      setError(errorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  /** «Удалить» an open mission, or «Отменить» tomorrow's copy. XP does not change. */
  async function removeGoal(goalId: string, note?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await deleteGoal(goalId);
      await refresh();
      if (note) say(note);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /**
   * P7 «Главное сегодня»: pin / unpin. At 3 pins the 4th tap gets the calm explanation as a toast (checked here
   * first, and by the server's 409 pin_limit). Pins never touch XP.
   */
  async function togglePin(goal: Goal, pin: boolean) {
    if (pin && pinnedToday(goals, new Date()) >= PINS_PER_DAY) {
      say(pinLimit(PINS_PER_DAY, locale, t));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (pin) await pinGoal(goal.id);
      else await unpinGoal(goal.id);
      await refresh();
      say(pin ? fill(t.toast.pinned, { title: displayTitle(goal, t) }, locale) : t.toast.unpinned);
    } catch (err) {
      const text = errorMessage(err);
      if (text === PIN_LIMIT_MESSAGE) say(pinLimit(PINS_PER_DAY, locale, t));
      else setError(text);
    } finally {
      setBusy(false);
    }
  }

  async function reflect(goalId: string, felt: ReflectionFeeling, note: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await saveReflection(goalId, felt, note);
      await refresh();
      say("Сохранено. На XP это не влияет.");
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Empty-day plan chip: a copy of a template for today. */
  async function addFromPlan(chip: PlanChip) {
    setBusy(true);
    setError(null);
    try {
      const goal = chip.repeatOf ? await repeatGoal(chip.repeatOf, false) : await goalFromTemplate(chip.templateId!);
      await refresh();
      say(`Миссия «${goal.title}» на сегодня`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const workshopLocked = states.get("workshop") === "locked";
  const actions: MissionActions = {
    busy,
    onDone: finish,
    onProof: (goal) => setProof({ goal }),
    onStart: (goal) => setActivity(goal),
    onPin: (goal, pin) => void togglePin(goal, pin),
    lockedText: (row) => {
      const node = row.place ? MAP_NODES.find((item) => item.id === row.place) : undefined;
      return node && states.get(node.id) === "locked" ? placeLocked(node.id, node.unlockLevel, locale, t) : null;
    },
  };

  /** Until the first /player answer: the header shows placeholders (scene19 / P3). */
  const loading = player === null;
  const showBench = bench && locale !== "he";
  const marks = player ? markWindow([...goals.map((goal) => goal.completedAt), ...(player.keptMarks ?? [])], now) : null;

  if (helpOpen) {
    return <HelpScreen onBack={() => setHelpOpen(false)} russian={locale === "ru"} />;
  }

  if (serverDown && !player) {
    return <ServerDown kind={serverDown.kind} busy={serverDown.busy} failedAgain={serverDown.failedAgain} onRetry={() => firstLoad(true)} onHelp={() => setHelpOpen(true)} />;
  }

  return (
    <div className="app">
      {/* P9: days with marks out of 7, XP n/100, level. Until /player answers: placeholders, never made-up numbers. */}
      <header ref={setTopEl} className={["top", loading ? "is-loading" : "", demo ? "top--sticky" : "", compactTop ? "top--compact" : ""].filter(Boolean).join(" ")} aria-busy={loading || undefined}>
        {/* 960–1023px only: the tab bar is at the bottom, so the logo stays in the header (CSS hides it elsewhere). */}
        <div className="top-brand">
          <Logo size={28} />
          <strong>LEVEX</strong>
        </div>
        <h1 className={tab === "map" ? "screen-title is-map" : "screen-title"}>{tabTitle[tab]}</h1>
        {demo ? <DemoBadge /> : null}
        <button type="button" className="help-open" onClick={() => setHelpOpen(true)}>עזרה</button>
        <LocaleSwitch />
        <div className="meters">
          <div className="marks">
            <span className="marks__days" aria-hidden="true">
              {(marks?.days ?? Array.from({ length: MARK_WINDOW_DAYS }, () => false)).map((on, index) => (
                <i key={index} className={marks ? (on ? "on" : undefined) : "is-wait"} data-mark={marks ? (on ? "yes" : "no") : undefined} />
              ))}
            </span>
            {marks ? <span className="marks__label">{marksLine(marks.count, MARK_WINDOW_DAYS, locale, t)}</span> : <i className="skel" aria-hidden="true" />}
          </div>
          <span className="lvl">{t.header.level}<span className="lvl-hex"><img src={HEX_LEVEL_URL} width={40} height={40} alt="" />{loading ? <i className="skel" aria-hidden="true" /> : <b>{pad2(level)}</b>}</span></span>
        </div>
        <div className="xp-line">
          <em><Ltr>XP</Ltr></em>
          {loading ? (
            <div className="xp-seg" role="progressbar" aria-label={t.header.xpProgress} aria-busy="true" aria-valuetext={t.header.loading}>
              {segments(0, XP_PER_LEVEL, 20).map((_, index) => <i key={index} />)}
            </div>
          ) : (
            <div className="xp-seg" role="progressbar" aria-label={t.header.xpProgress} aria-valuenow={into} aria-valuemin={0} aria-valuemax={XP_PER_LEVEL}>
              {segments(into, XP_PER_LEVEL, 20).map((on, index) => <i key={index} className={on ? (index >= goldFrom ? "on lxadd" : "on") : undefined} />)}
            </div>
          )}
          {loading ? <em className="num"><i className="skel" aria-hidden="true" /></em> : <em className="num"><Ltr>{formatNumber(into, locale)}/{formatNumber(XP_PER_LEVEL, locale)}</Ltr></em>}
        </div>
        {loading ? <span className="sr-only" role="status">{t.header.loadingProgress}</span> : null}
      </header>

      <nav className="dock" aria-label={t.nav.label}>
        {/* ≥ 1024px the tab bar is the left column (224px) and the logo moves into it. In the DOM it comes before
            <main>, so Tab reaches the navigation before the content (no positive tabindex). */}
        <div className="brand">
          <Logo />
          <strong>LEVEX</strong>
        </div>
        <Dock id="map" tab={tab} label={t.nav.map} icon="map" onPick={pick} />
        <Dock id="missions" tab={tab} label={t.nav.missions} icon="missions" onPick={pick} />
        <Dock id="resources" tab={tab} label={t.nav.resources} icon="resources" onPick={pick} />
        <Dock id="profile" tab={tab} label={t.nav.profile} icon="profile" onPick={pick} />
      </nav>

      <main>
        {error ? (
          <p className={isLengthLimitMessage(error) ? "banner calm" : "banner bad"} role={isLengthLimitMessage(error) ? "status" : "alert"}>
            <span className="lx-plain" dir="auto">{error}</span>
            <button type="button" className="quiet" onClick={() => setError(null)}>Скрыть</button>
          </p>
        ) : null}
        {/* Until /player answers: calm placeholders, not a level-1 map or an empty «Сегодня» with zeros. */}
        {loading ? (
          <div className="main-skel" aria-hidden="true" data-loading="">
            <i className="main-skel__a" />
            <i className="main-skel__b" />
          </div>
        ) : null}
        {!loading && building ? (
          <section className="builder-page" aria-labelledby="builder-head" {...RU_BLOCK}>
            <header className="page-head">
              <button
                type="button"
                className="lx-btn lx-btn--secondary lx-btn--sm"
                onClick={() => { setDraft(config); setBuilding(false); }}
              >
                <span className="lx-btn__in"><span className="lx-flip-rtl">←</span> Назад</span>
              </button>
              <h2 id="builder-head">Собрать персонажа</h2>
            </header>
            <Suspense fallback={<ScreenFallback />}>
            <AvatarBuilder
              value={draft}
              busy={busy}
              onChange={setDraft}
              onDone={async () => {
                setBusy(true);
                setError(null);
                try {
                  const saved = await saveAvatar(draft);
                  setPlayer((previous) => mergePlayer(previous, saved));
                  setBuilding(false);
                  say("Персонаж сохранён");
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
              extra={photosOn ? (
                <PhotoLook
                  busy={busy}
                  onLook={async (file, consent) => {
                    setBusy(true);
                    setError(null);
                    try {
                      const result = await generateAvatar(file, consent, false);
                      const look = result.looks?.[0];
                      if (!look) {
                        setError("Не удалось прочитать черты по фото");
                        return;
                      }
                      setDraft(look);
                    } catch (err) {
                      setError(errorMessage(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              ) : null}
            />
            </Suspense>
          </section>
        ) : null}
        {!loading && !building && tab === "map" && showBench ? (
          <WorkshopScreen
            projects={projects}
            projectsNote={projectsNote}
            slotsOpened={player?.slotsOpened}
            goals={shownGoals}
            level={level}
            now={new Date()}
            busy={busy}
            reducedMotion={reducedMotion}
            sphereName={(id) => t.spheres[id as keyof typeof t.spheres] ?? id}
            onBack={() => setBench(false)}
            onChanged={() => refresh()}
            onActivity={setActivity}
            onComplete={(id) => void finish(id)}
            onQuickProof={() => setProof({ goal: null })}
            capLedger={ledger}
          />
        ) : null}
        {!loading && !building && tab === "map" && !showBench ? (
          <div className="map-wrap">
            <div className="map-column">
              <div className="map-frame">
                <HomeMap states={states} reducedMotion={reducedMotion} onOpen={setNodeId} benchActive={projects.some((project) => project.status === "active")} />
                {/* Only the scene15 assistant stands on the map; the player's avatar lives in Профиль. */}
                <button
                  ref={robotRef}
                  type="button"
                  className="map-robot"
                  onClick={openChat}
                  aria-label={t.map.assistant}
                  aria-haspopup="dialog"
                  aria-expanded={chat}
                >
                  <img
                    src={robotLook === "happysoft" ? happyRobotSrc("soft", reducedMotion) : robotLook === "hint" ? hintRobotSrc(reducedMotion) : robotSrc(robotLook === "chat" ? robotState : "idle", reducedMotion)}
                    alt=""
                    width={ASSISTANT_ROBOT_SIZE.width}
                    height={ASSISTANT_ROBOT_SIZE.height}
                    data-state={robotLook === "chat" ? robotState : robotLook}
                  />
                  {/* scene17: the «нажми» marker hides while the bubble is visible. */}
                  {tapMarker && !mapHint ? (
                    <img
                      className="map-robot__marker"
                      src={tapMarkerSrc(reducedMotion)}
                      alt=""
                      width={34}
                      height={34}
                    />
                  ) : null}
                </button>
                {mapHint ? <HintBubble key={mapHint} id={mapHint} text={hintText} onDismiss={dismissHint} onOpenChat={openChat} /> : null}
                {mapJoy ? <JoyMap key={mapJoy.id} joy={mapJoy} reducedMotion={reducedMotion} robotRef={robotRef} /> : null}
              </div>

              <div className="proof-row">
                <button type="button" className="lx-btn lx-btn--primary proof" onClick={() => setProof({ goal: null })}>
                  <span className="lx-btn__in"><UiIcon name="camera" />{t.map.proof}</span>
                </button>
              </div>
            </div>
            <TodayPanel
              goals={shownGoals}
              now={new Date()}
              actions={actions}
              reducedMotion={reducedMotion}
              onAll={() => openMissions(null)}
              plan={plan}
              today={player?.today}
              ledger={ledger}
              onPlan={addFromPlan}
            />
          </div>
        ) : null}
        {!loading && !building && tab === "missions" ? (
          <MissionsView
            goals={shownGoals}
            states={states}
            place={missionPlace}
            onPlace={setMissionPlace}
            onCreate={addMission}
            onTemplate={(templateId) => void addFromPlan({ key: templateId, title: "", place: null, kind: "new", templateId })}
            actions={{ ...actions, onDelete: (goal) => void removeGoal(goal.id, `Миссия «${goal.title}» удалена`) }}
            reducedMotion={reducedMotion}
            ledger={ledger}
          />
        ) : null}
        {!loading && !building && tab === "resources" ? <Resources player={player} reducedMotion={reducedMotion} /> : null}
        {!loading && !building && tab === "profile" ? (
          <Profile
            player={player}
            config={config}
            cheer={cheer && !reducedMotion}
            placements={placements}
            busy={busy}
            journal={
              <Suspense fallback={<ScreenFallback />}>
                <TodayRecords goals={goals} projects={projects} now={new Date()} busy={busy} pendingId={pendingUndo} onUndo={(goal) => void undoRecord(goal)} onRedo={(goal) => void redoRecord(goal)} />
                <WeekJournal goals={shownGoals} now={new Date()} onNotice={say} />
              </Suspense>
            }
            onEdit={() => { setDraft(config); setBuilding(true); }}
            onRename={async (nickname) => {
              setBusy(true);
              setError(null);
              try {
                const saved = await updateNickname(nickname);
                setPlayer((previous) => mergePlayer(previous, saved));
                say("Ник сохранён");
                return true;
              } catch (err) {
                setError(errorMessage(err));
                return false;
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : null}
      </main>


      <Toast toast={toast} onDone={hideToast} />

      {nodeId ? (
        <Suspense fallback={<ScreenFallback />}>
        <PlaceSheet
          id={nodeId}
          state={states.get(nodeId) ?? "locked"}
          goals={goals}
          level={level}
          xp={xp}
          busy={busy}
          reducedMotion={reducedMotion}
          hint={xpHint(states, goals)}
          ledger={ledger}
          onClose={() => setNodeId(null)}
          onEnter={enterPlace}
          onMissions={openMissions}
          onDone={finish}
          onProof={(goalId) => {
            setNodeId(null);
            setProof({ goal: goals.find((goal) => goal.id === goalId) ?? null });
          }}
        />
        </Suspense>
      ) : null}

      {chat ? (
        <Suspense fallback={<ScreenFallback />}>
        <AssistantChat
          ask={askAssistant}
          onClose={closeChat}
          errorText={errorMessage}
          returnFocus={robotRef}
          onRobotState={setRobotState}
          reducedMotion={reducedMotion}
          praise={pendingPraise(lastPraise, goals, new Date(), praised.current)}
          onPraised={onPraised}
        />
        </Suspense>
      ) : null}

      {milestone !== null ? (
        <Milestone level={milestone} reducedMotion={reducedMotion} onClose={closeMilestone} onMap={() => { closeMilestone(); pick("map"); }} fallbackFocus={robotRef} />
      ) : null}
      {/* scene16 C: the polite announcement; always in the DOM, filled while C is shown, empty after. */}
      <div className="lxC-live" aria-live="polite" data-milestone-live="">{milestoneText}</div>

      {proof ? (
        <Sheet
          title={photosOn ? t.proof.title : `Proof: ${t.proof.titleText}`}
          heading={<ProofTitle title={photosOn ? t.proof.title : `Proof: ${t.proof.titleText}`} />}
          closeLabel={t.proof.close}
          onClose={() => setProof(null)}
        >
          {workshopLocked ? (
            // R-XP-8: no upload while Мастерская is locked; the server would refuse it too.
            <div data-proof-locked="true">
              <p className="proof-what">{t.proof.what}</p>
              <p className="proof-locked" role="status">
                {placeLocked("workshop", MAP_NODES.find((node) => node.id === "workshop")!.unlockLevel, locale, t)}{t.proof.lockedTail}
              </p>
              <button type="button" className="lx-btn lx-btn--secondary lx-btn--wide" onClick={() => { setProof(null); openMissions(null); }}>
                <span className="lx-btn__in">{t.proof.toMissions}</span>
              </button>
            </div>
          ) : (
            <ProofForm photos={photosOn} busy={busy} goal={proof.goal} error={error} onSubmit={(caption, file) => sendProof(proof, caption, file)} />
          )}
        </Sheet>
      ) : null}

      {activity ? (
        <Suspense fallback={<ScreenFallback />}>
          <ActivityScreen goal={activity} busy={busy} reducedMotion={reducedMotion} onDone={finish} onClose={closeActivity} />
        </Suspense>
      ) : null}

      {/* «Как прошло?» waits until the new-level moment (C) is closed: never under its dimmer. */}
      {after && milestone === null ? (
        <AfterMission
          key={after.goal.id}
          info={after}
          busy={busy}
          onRepeat={repeatTomorrow}
          onUndoRepeat={(copyId) => removeGoal(copyId)}
          onReflect={reflect}
          onClose={closeAfter}
        />
      ) : null}
    </div>
  );
}

/** One gender-neutral line on what Proof is (playtest 24.11). */
export const PROOF_WHAT = "Proof — фото того, что сделано своими руками. Оно попадёт в галерею.";

function Dock({ id, tab, label, icon, onPick }: { id: Tab; tab: Tab; label: string; icon: TabIcon; onPick: (id: Tab) => void }) {
  return (
    <button type="button" className={tab === id ? "dock-btn on" : "dock-btn"} aria-current={tab === id ? "page" : undefined} onClick={() => onPick(id)}>
      <img className="ui-icon" src={tabIconUrl(icon, tab === id)} width={26} height={26} alt="" />
      <span>{label}</span>
    </button>
  );
}

/** A scene14 header / button icon, drawn in its own colour (see theme/uiArt.ts). */
function UiIcon({ name, size = 20 }: { name: HeaderIcon; size?: number }) {
  return <img className="ui-icon" src={uiIconUrl(name)} width={size} height={size} alt="" />;
}

function pad2(value: number): string {
  return String(Math.max(0, value)).padStart(2, "0");
}

function Resources({ player, reducedMotion }: { player: Player | null; reducedMotion: boolean }) {
  const rows = sphereRows(player?.progress.xpBySphere ?? {}, player?.progress.level ?? 1);
  const empty = rows.every((row) => row.zero);
  return (
    <section className="panel" aria-labelledby="resources-title" {...RU_BLOCK}>
      <h2 id="resources-title" className="sr-only">Ресурсы</h2>
      {empty ? <EmptyState kind="resources" art="empty_resources" line="Сферы заполнятся после первой миссии." reducedMotion={reducedMotion} /> : null}
      <p className="empty">XP по сферам: за каждую выполненную миссию с начислением.</p>
      <ul className="bars">
        {rows.map((row) => (
          <li key={row.id} className={row.zero ? "is-zero" : undefined} data-sphere={row.id}>
            <span className="sphere-name">
              {SPHERE_ICON[row.id] ? <KitIcon name={SPHERE_ICON[row.id]!} size={18} /> : null}
              {row.name}
            </span>
            <i><b style={{ width: `${Math.min(100, row.xp)}%` }} /></i>
            <strong>{row.xp}</strong>
            {row.hint ? <small className="bars__hint">{row.hint}</small> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Profile({
  player,
  config,
  cheer,
  placements,
  busy,
  journal,
  onEdit,
  onRename,
}: {
  player: Player | null;
  config: AvatarConfig;
  cheer: boolean;
  placements: Placement[];
  busy: boolean;
  /** scene18: today's records («Отменить» / «Вернуть») and «Журнал недели». */
  journal?: ReactNode;
  onEdit: () => void;
  onRename: (nickname: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="panel profile" aria-labelledby="profile-title">
      <h2 id="profile-title" className="sr-only">Профиль</h2>
      <div className="profile-hero" {...RU_BLOCK}>
        {/* Always «Портрет» (Игрок, 01.12): shoulders up, hex frame, two tones. No view switcher. */}
        <Portrait config={config} cheer={cheer} title="Мой персонаж" />
        <div className="profile-id">
          {editing ? (
            <NicknameForm
              value={player?.nickname ?? ""}
              busy={busy}
              onCancel={() => setEditing(false)}
              onSave={async (nickname) => {
                if (await onRename(nickname)) setEditing(false);
              }}
            />
          ) : (
            <>
              <strong className="lx-plain" dir="auto">{player?.nickname ?? "Игрок"}</strong>
              <button type="button" className="quiet rename" onClick={() => setEditing(true)}>Сменить ник</button>
            </>
          )}
          {player?.title ? <span>{player.title}</span> : null}
          {player ? <span className="profile-level"><span>Уровень {player.progress.level}</span> · <bdi dir="ltr" className="num">{player.progress.xp % XP_PER_LEVEL}/{XP_PER_LEVEL} XP</bdi></span> : null}
          <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" onClick={onEdit}><span className="lx-btn__in">Собрать персонажа</span></button>
        </div>
      </div>
      {/* ≥ 1024px: hero and gallery on the left, the journal on the right (grid areas in theme/levex-pro.css). */}
      {journal ? <div className="journal">{journal}</div> : null}
      <div className="gallery-block" {...RU_BLOCK}>
      <h3>Галерея</h3>
      {placements.length === 0 ? (
        <div className="empty-state" data-empty="gallery">
          <p>Галерея пока пуста.</p>
          <p className="empty">
            Здесь будут фото из Proof — того, что сделано своими руками. Proof — кнопка на карте.
          </p>
        </div>
      ) : null}
      <ul className="gallery">
        {placements.map((placement) => (
          <li key={placement.artifactId}>
            {placement.artifact.imageUrl ? <img src={placement.artifact.imageUrl} alt={placement.artifact.title} /> : <span className="gallery__none">Без фото</span>}
            <em className="lx-plain" dir="auto" title={placement.artifact.title}>{placement.artifact.title}</em>
          </li>
        ))}
      </ul>
      </div>
    </section>
  );
}

/** Nickname: 1–32 characters after trimming (NICKNAME_MAX_LENGTH), checked here and by PATCH /player. */
/** P4: `npm run demo` starts Vite with `VITE_LEVEX_DEMO=1`. Read at render time (tests stub the env). */
export function isDemoMode(): boolean {
  return import.meta.env.VITE_LEVEX_DEMO === "1";
}

/**
 * Polish 1: while the header is sticky, `--lx-top-h` on <html> follows its real height (it changes with the tab
 * title and the width) and `html.has-sticky-top` turns on `scroll-padding-top`, so anchors and keyboard focus
 * scroll into view below the header, not under it.
 */
export function useStickyTop(header: HTMLElement | null, enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !header) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--lx-top-h", `${Math.ceil(header.getBoundingClientRect().height)}px`);
    root.classList.add("has-sticky-top");
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(header);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      root.classList.remove("has-sticky-top");
      root.style.removeProperty("--lx-top-h");
    };
  }, [header, enabled]);
}

/** Polish 2: the sticky demo header folds its screen-title row only on phones (< 600px). */
export const COMPACT_TOP_QUERY = "(max-width: 599px)";
/** Fold after scrolling past this many px… */
export const COMPACT_TOP_ON = 96;
/** …and unfold only back near the top. The gap (72px) is larger than the folded row, so the page moving up
 *  when the header gets shorter can never flip it back (no jitter). */
export const COMPACT_TOP_OFF = 24;

/** Hysteresis for the folded header: `previous` is the current state, `y` the page scroll. */
export function nextCompactTop(previous: boolean, y: number, narrow: boolean): boolean {
  if (!narrow) return false;
  return previous ? y > COMPACT_TOP_OFF : y > COMPACT_TOP_ON;
}

/**
 * Polish 2: in demo mode on a phone, scrolling down folds the header's screen-title row (the badge and the
 * bars stay). The title stays in the DOM and in the accessibility tree (folded visually, not removed); the
 * header's new height reaches `--lx-top-h` through the ResizeObserver of {@link useStickyTop}.
 */
export function useCompactTop(enabled: boolean): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setCompact(false);
      return;
    }
    const query = window.matchMedia?.(COMPACT_TOP_QUERY);
    let current = false;
    const update = () => {
      const next = nextCompactTop(current, window.scrollY, Boolean(query?.matches));
      if (next !== current) {
        current = next;
        setCompact(next);
      }
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    query?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("scroll", update);
      query?.removeEventListener?.("change", update);
    };
  }, [enabled]);
  return compact;
}

/** P4 «Демо-данные»: always visible in the header in demo mode, so a demo screen is never taken for real data. */
function DemoBadge() {
  const { t } = useI18n();
  return (
    <p className="demo-badge" data-demo-badge="">
      <span aria-hidden="true" className="demo-badge__dot" />
      {t.header.demo}
      <span className="sr-only">{t.header.demoSr}</span>
    </p>
  );
}

export function nicknameError(value: string): string | null {
  const text = value.trim();
  if (text.length === 0) return "Введи ник";
  if (text.length > NICKNAME_MAX_LENGTH) return `Не длиннее ${NICKNAME_MAX_LENGTH} символов`;
  return null;
}

function NicknameForm({ value, busy, onSave, onCancel }: { value: string; busy: boolean; onSave: (nickname: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(value);
  const problem = nicknameError(text);
  return (
    <form
      className="nick-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) onSave(text.trim());
      }}
    >
      <label className="lx-field">
        <span>Ник</span>
        <input
          value={text}
          autoFocus
          maxLength={NICKNAME_MAX_LENGTH + 8}
          aria-invalid={problem ? true : undefined}
          aria-describedby="nick-hint"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <p id="nick-hint" className={problem ? "field-hint bad" : "field-hint"}>{problem ?? `До ${NICKNAME_MAX_LENGTH} символов`}</p>
      <div className="nick-actions">
        <button type="submit" className="lx-btn lx-btn--sm" disabled={busy || problem !== null}><span className="lx-btn__in">Сохранить</span></button>
        <button type="button" className="quiet" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  );
}

/** «Proof» stays an LTR island. The rest of the heading, including the Hebrew, is unchanged. */
function ProofTitle({ title }: { title: string }) {
  if (!title.startsWith("Proof")) return <>{title}</>;
  return <><Ltr>Proof</Ltr>{title.slice("Proof".length)}</>;
}

function Sheet({
  title,
  heading,
  closeLabel,
  onClose,
  children,
}: {
  /** Accessible name. A flat string, so «Proof» in it is the same word the heading isolates. */
  title: string;
  /** Visible heading. Defaults to `title`. When photos are off, «Proof» is an LTR island. */
  heading?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-back" role="presentation" onClick={onClose}>
      <section className="lx-sheet sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="lx-sheet__in">
          <header>
            <h2>{heading ?? title}</h2>
            <button type="button" className="quiet" onClick={onClose}>{closeLabel}</button>
          </header>
          {children}
        </div>
      </section>
    </div>
  );
}

function ProofForm({
  photos,
  busy,
  goal,
  error,
  onSubmit,
}: {
  /** False (the default): caption only. The file picker is the photo-upload control. */
  photos: boolean;
  busy: boolean;
  goal: Goal | null;
  error: string | null;
  onSubmit: (caption: string, file: File | null) => void;
}) {
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (photos && !file) return;
    onSubmit(caption.trim(), photos ? file : null);
  }
  const { locale, t } = useI18n();
  const placeId = placeForSphere(goal?.sphere ?? "creativity");
  const place = placeLabel(placeId, t);
  const title = goal ? displayTitle(goal, t) : "";
  return (
    <form onSubmit={submit}>
      <p className="proof-what">{t.proof.what}</p>
      <p className="proof-for" data-proof-goal={goal?.id ?? "new"}>
        {goal ? (
          <>{t.proof.mission} <b>«{title}»</b> · {place}</>
        ) : (
          <>{fill(t.proof.newMission, { place }, locale)}</>
        )}
      </p>
      {error ? <p className="banner bad" role="alert">{error}</p> : null}
      <label className="lx-field">
        <span>{t.proof.caption}</span>
        <input value={caption} placeholder={goal ? title : t.proof.captionPh} maxLength={200} onChange={(event) => setCaption(event.target.value)} />
      </label>
      {photos ? (
        <>
          <p className="field-label">{t.proof.photo}</p>
          <PhotoPick file={file} onFile={setFile} />
        </>
      ) : null}
      <button type="submit" className="lx-btn lx-btn--primary lx-btn--wide" disabled={busy || (photos && !file)}><span className="lx-btn__in">{t.proof.submit}</span></button>
    </form>
  );
}

function PhotoLook({
  busy,
  onLook,
}: {
  busy: boolean;
  onLook: (file: File, consent: boolean) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  return (
    <form
      id="look-form"
      className="look-form"
      aria-labelledby="look-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (file && consent) onLook(file, true);
      }}
    >
      <h3 id="look-title">Персонаж по фото</h3>
      <Check checked={consent} onChange={setConsent}>На фото реальный человек, и я соглашаюсь создать по нему персонажа.</Check>
      <PhotoPick file={file} onFile={setFile} />
      <button type="submit" className="lx-btn lx-btn--secondary lx-btn--wide" disabled={busy || !file || !consent}><span className="lx-btn__in">Создать по фото</span></button>
    </form>
  );
}
