import { ACTIVE_OWN_MISSIONS_MAX, MAP_NODES, XP_REWARD_STANDARD, dailyLedger, activeOwnCount, activeOwnLimitMessage, type DailyLedger, type LifeSphereId, type MapNodeId, type MapNodeState } from "@levex/domain";
import { useEffect, useState, type FormEvent } from "react";
import type { Goal, TodayAwards } from "./api";
import { MixedLine, RU_BLOCK, RussianBlock, chipTitle, dailyCap, displayTitle, fill, minutesMeta, sphereName, useBlockLocale, whereLine, xpDone, xpPromise } from "./i18n";
import { useI18n } from "./i18n/useI18n";
import { PlaceWords } from "./HomeMap";
import { ANYWHERE, REPEAT_NOTE, missionBoard, ownBoard, placelessBoard, todayBoard, type MissionFilter, type MissionRow, type PlanChip } from "./map/missions";
import { KitIcon, SPHERE_ICON, kitIconUrl } from "./map/KitIcon";
import { uiIconUrl } from "./theme/uiArt";

const CHECK_URL = "/art/scene14/ui/ic_check.svg";
export const MISSION_TITLE_MAX = 120;

export interface MissionActions {
  busy: boolean;
  /** Mark an open mission done (POST /goals/:id/complete). */
  onDone: (goalId: string) => void;
  /** Open the Proof sheet for a Workshop mission. */
  onProof: (goal: Goal) => void;
  /** «Начать»: the activity screen with an optional timer / page counter (spec №2). */
  onStart?: (goal: Goal) => void;
  /** R-XP-8: the place of this row is locked, so Proof / «Выполнить» would be refused. */
  lockedText?: (row: MissionRow) => string | null;
  /** «Удалить» an open mission (Missions tab only). */
  onDelete?: (goal: Goal) => void;
  /** P7 «Главное сегодня»: pin (`true`) or unpin an open mission for today. No XP either way. */
  onPin?: (goal: Goal, pin: boolean) => void;
}

/** P8: the mission just pinned by a tap — its star plays the one-time «click» (.is-just-on), even if its row remounts. */
const justPinned: { id: string | null } = { id: null };
const STAR_SHAPE = "M12.00 2.80 L14.53 9.12 L21.32 9.57 L16.09 13.93 L17.76 20.53 L12.00 16.90 L6.24 20.53 L7.91 13.93 L2.68 9.57 L9.47 9.12 Z";
const STAR_FACET = "M12 12.6 L12.00 2.80 L14.53 9.12 L21.32 9.57 L16.09 13.93 L17.76 20.53 L12.00 16.90 Z";

/**
 * P7 «Главное сегодня»: a star toggle (44×44 zone, 32×32 plate like the trash) with `aria-pressed`.
 * At 3 pins a 4th tap is not blocked silently: the app explains calmly (PIN_LIMIT_MESSAGE).
 * P8: the star of scene19_pro/star (Художник). `.is-just-on` only right after pinning by a tap: removed on
 * `animationend` (or after 1 s, e.g. with reduced motion, where the CSS shows a static frame), so the star
 * does not jump on every load or list redraw; unpinning has no animation.
 */
function PinToggle({ row, goal, actions }: { row: MissionRow; goal: Goal; actions: MissionActions }) {
  const page = useI18n();
  const block = useBlockLocale();
  const title = displayTitle(goal, block.t);
  const [just, setJust] = useState(() => justPinned.id === goal.id);
  useEffect(() => {
    // The 1 s fallback starts once the pin is on screen (the request may take a moment).
    if (!just || !row.pinned) return;
    const timer = window.setTimeout(() => {
      setJust(false);
      if (justPinned.id === goal.id) justPinned.id = null;
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [just, row.pinned, goal.id]);
  const label = fill(row.pinned ? page.t.mission.pinOffAria : page.t.mission.pinOnAria, { title }, page.locale);
  const classes = ["mission__pin"];
  if (row.pinned) classes.push("is-on");
  if (row.pinned && just) classes.push("is-just-on");
  return (
    <button
      type="button"
      className={classes.join(" ")}
      aria-pressed={row.pinned}
      aria-label={label}
      title={row.pinned ? page.t.mission.pinOffTitle : page.t.mission.pinOnTitle}
      disabled={actions.busy}
      onClick={() => {
        if (!row.pinned) {
          justPinned.id = goal.id;
          setJust(true);
        }
        actions.onPin!(goal, !row.pinned);
      }}
      onAnimationEnd={() => {
        setJust(false);
        if (justPinned.id === goal.id) justPinned.id = null;
      }}
    >
      <span className="mission__pin-in">
        <svg className="lx-star" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path className="lx-star__shape" d={STAR_SHAPE} />
          <path className="lx-star__facet" d={STAR_FACET} />
        </svg>
      </span>
    </button>
  );
}

const TRASH_URL = "/art/scene17/ic_trash.svg";

/**
 * «Удалить» (scene17): a trash button (44×44 zone, 32×32 plate) and, after a tap, a calm confirm in the
 * row: «Удалить миссию?» · «Да, удалить» (purple, not red) · «Отмена». Nothing is sent before «Да, удалить».
 */
function DeleteMission({ row, goal, actions, confirming, setConfirming }: { row: MissionRow; goal: Goal; actions: MissionActions; confirming: boolean; setConfirming: (value: boolean) => void }) {
  if (confirming) {
    return (
      <div className="mission__confirm" role="group" aria-label={`Удалить «${row.title}»?`}>
        <span className="mission__ask">Удалить миссию?</span>
        <button type="button" className="mission__del is-confirm" disabled={actions.busy} onClick={() => { setConfirming(false); actions.onDelete!(goal); }}>
          Да, удалить
        </button>
        <button type="button" className="mission__del" onClick={() => setConfirming(false)}>
          Отмена
        </button>
      </div>
    );
  }
  return (
    <button type="button" className="mission__trash" disabled={actions.busy} onClick={() => setConfirming(true)} aria-label={`Удалить: ${row.title}`}>
      <span className="mission__trash-in"><img src={TRASH_URL} width={18} height={18} alt="" /></span>
    </button>
  );
}

/**
 * One mission in the scene18 B2 layout: sphere icon on the left, the title and the action in the first
 * line, «Сфера · место · ДОСТУПНА · +10 XP» (or «Сфера · где угодно · …») under the title.
 * `variant="own"` is a row of «Свои миссии» (scene17): place hex or ✓, trash on the right, no «Выполнить».
 */
export function MissionItem({
  row,
  goal,
  actions,
  reducedMotion,
  variant = "list",
  alsoIn,
}: {
  row: MissionRow;
  goal: Goal;
  actions: MissionActions;
  reducedMotion: boolean;
  variant?: "list" | "own";
  /** P1 (S-4): the same mission is also listed in this block above («Доступны» / «Завтра»). */
  alsoIn?: string;
}) {
  const page = useI18n();
  // Meta and built-in titles follow the Russian island. A player's own title is
  // returned unchanged. Button labels stay the page language: the cards share them with «Сегодня».
  const { locale, t } = useBlockLocale();
  const title = displayTitle(goal, t);
  void reducedMotion;
  // cycle2 P-C3: an open copy for a later day («Повторить завтра») cannot be done before its day.
  const waiting = !row.done && row.from !== null;
  const statusKey = row.done ? "done" : waiting ? "later" : "open";
  const status = t.mission.status[statusKey].toLocaleLowerCase(locale);
  const locked = row.done ? null : actions.lockedText?.(row) ?? null;
  // P6 (T-4): every open mission can be started, own ones too; without a timer in the title «Начать» offers
  // an optional stopwatch whose minutes go to the journal.
  const startable = !row.done && !row.proof && !locked && actions.onStart;
  // P7: «Главное» on an open mission for today (not a later copy, not a locked place), list rows only.
  const pinnable = variant === "list" && !row.done && !waiting && !locked && !!actions.onPin;
  const [confirming, setConfirming] = useState(false);
  const own = variant === "own";
  // scene17/18: missions are deleted in «Свои миссии» only; the B2 list cards carry just their action.
  const deletable = own && !row.done && !!actions.onDelete;
  const sphereIcon = row.sphere ? SPHERE_ICON[row.sphere] : undefined;
  const classes = ["mission", "is-b2"];
  if (row.done) classes.push("is-done");
  if (!row.place && !own) classes.push("is-anywhere-b");
  if (own) classes.push("is-own");
  if (deletable) classes.push("has-del");
  if (confirming) classes.push("is-confirming");
  if (row.pinned && variant === "list") classes.push("is-pinned");
  return (
    <li
      className={classes.join(" ")}
      data-mission={row.id}
      data-status={row.done ? "done" : "open"}
      data-anywhere={row.place ? undefined : "true"}
      style={{ ["--place" as string]: row.place ? `var(--lx-place-${row.place})` : "var(--lx-cyan)" }}
    >
      {row.done ? (
        <img className="mission__icon mission__check" src={CHECK_URL} width={own ? 20 : 24} height={own ? 20 : 24} alt="" />
      ) : own ? (
        <span className="mission__hex" aria-hidden="true" />
      ) : (
        <span className="lx-sp mission__icon">
          <img src={sphereIcon ? kitIconUrl(sphereIcon) : "/art/scene14/badges/mission_open.svg"} alt="" />
        </span>
      )}
      <div className="mission__body">
        {goal.benchLabel ? <span className="mission__bench">{goal.benchLabel}</span> : null}
        <span className="mission__ttl lx-plain" dir="auto">{title}</span>
        <span className="mission__meta">
          {own ? (row.place ? <PlaceWords id={row.place} /> : (sphereName(row.sphere, t) || t.places.none)) : whereLine(row, t)}{own && row.repeat ? t.mission.repeat : null} · <b className="mission__st">{status}</b>
          {row.doneOn && !own ? ` · ${row.doneOn}` : null}
          {/* cycle2 P-C3: a copy for a later day promises no XP today; its day is shown instead (list rows: on the right). */}
          {waiting ? (own ? ` · с ${row.from}` : null) : (
            <>
              {" · "}
              <MixedLine className={row.noXpToday ? "mission__xp is-quiet" : "mission__xp"} text={row.done ? xpDone(row.noXp ? 0 : row.xp, locale, t) : xpPromise(row.noXpToday, row.xp, locale, t)} />
            </>
          )}
        </span>
        {own && alsoIn ? <span className="mission__also" data-also={alsoIn}>также в «{alsoIn}»</span> : null}
        {row.reflection && !own ? <span className="mission__refl lx-plain" dir="auto">{row.reflection}</span> : null}
        {locked && !own ? <span className="mission__refl">{locked}</span> : null}
        {deletable && confirming ? <DeleteMission row={row} goal={goal} actions={actions} confirming setConfirming={setConfirming} /> : null}
      </div>
      {own ? (
        deletable && !confirming ? (
          <div className="mission__act"><DeleteMission row={row} goal={goal} actions={actions} confirming={false} setConfirming={setConfirming} /></div>
        ) : null
      ) : (
        <div className="mission__act">
          {row.done ? null : waiting ? (
            <span className="mission__from" data-from={row.from} aria-label={fill(page.t.mission.fromAria, { from: row.from ?? "", title }, page.locale)}>
              <bdi dir="ltr">{fill(t.mission.from, { from: row.from ?? "" }, locale)}</bdi>
            </span>
          ) : locked ? (
            <button type="button" className="lx-btn lx-btn--sm" disabled aria-label={fill(page.t.mission.closedAria, { text: locked, title }, page.locale)}>
              <span className="lx-btn__in"><img src="/art/scene14/ui/ic_lock.svg" width={14} height={14} alt="" />{page.t.mission.closed}</span>
            </button>
          ) : row.proof ? (
            <span className="mission__btns">
              {pinnable ? <PinToggle row={row} goal={goal} actions={actions} /> : null}
              <button type="button" className="lx-btn lx-btn--sm" disabled={actions.busy} onClick={() => actions.onProof(goal)} aria-label={fill(page.t.mission.proofAria, { title }, page.locale)}>
                <span className="lx-btn__in"><img src={uiIconUrl("camera")} width={16} height={16} alt="" /><bdi dir="ltr">{page.t.mission.proof}</bdi></span>
              </button>
            </span>
          ) : (
            <span className="mission__btns">
              {pinnable ? <PinToggle row={row} goal={goal} actions={actions} /> : null}
              {startable ? (
                <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" disabled={actions.busy} onClick={() => actions.onStart!(goal)} aria-label={fill(page.t.mission.startAria, { title }, page.locale)}>
                  <span className="lx-btn__in">{page.t.mission.start}</span>
                </button>
              ) : null}
              <button type="button" className="lx-btn lx-btn--sm" disabled={actions.busy} onClick={() => actions.onDone(row.id)} aria-label={fill(page.t.mission.doneAria, { title }, page.locale)}>
                <span className="lx-btn__in">{page.t.mission.done}</span>
              </button>
            </span>
          )}
        </div>
      )}
    </li>
  );
}

function List({ rows, goals, actions, reducedMotion, variant = "list", alsoIn }: { rows: MissionRow[]; goals: readonly Goal[]; actions: MissionActions; reducedMotion: boolean; variant?: "list" | "own"; alsoIn?: ReadonlyMap<string, string> }) {
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  return (
    <ul className={variant === "own" ? "missions own-missions__list" : "missions"}>
      {rows.map((row) => (
        <MissionItem key={row.id} row={row} goal={byId.get(row.id)!} actions={actions} reducedMotion={reducedMotion} variant={variant} alsoIn={alsoIn?.get(row.id)} />
      ))}
    </ul>
  );
}

/** Вкладка «Миссии»: filter by place, open missions with their action, done ones, and a form for a new one. */
export function MissionsView({
  goals,
  states,
  place,
  onPlace,
  onCreate,
  onTemplate,
  actions,
  reducedMotion,
  ledger,
}: {
  goals: readonly Goal[];
  states: ReadonlyMap<MapNodeId, MapNodeState>;
  place: MissionFilter;
  onPlace: (place: MissionFilter) => void;
  onCreate: (title: string, sphere: LifeSphereId) => Promise<boolean>;
  /** Add a placeless sphere template (Карьера, Финансы, Отношения) for today. */
  onTemplate?: (templateId: string) => void;
  actions: MissionActions;
  reducedMotion: boolean;
  /** Awards ledger. Deleted goals still count, the same way the bench does. */
  ledger?: DailyLedger;
}) {
  const cap = ledger ?? dailyLedger(goals, new Date());
  const board = missionBoard(goals, place, new Date(), cap);
  const placeLabel = place === ANYWHERE ? "Где угодно" : MAP_NODES.find((node) => node.id === place)?.name;
  const own = ownBoard(goals, new Date(), cap);
  return (
    <RussianBlock>
    <section className="panel missions-view" aria-labelledby="missions-title" {...RU_BLOCK}>
      <h2 id="missions-title" className="sr-only">Миссии</h2>
      {/* scene19: ≥ 1024px two columns — the board here, «Свои миссии / Новая миссия / Выполнены» on the right. */}
      <div className="missions-main">
      <p className="missions-sum" role="status">
        Доступно: <b>{board.total.open}</b> · Выполнено: <b>{board.total.done}</b>
      </p>
      <div className="place-filter" role="group" aria-label="Место">
        <button type="button" className="lx-chip filter-chip" aria-pressed={place === null} onClick={() => onPlace(null)}>
          <span className="lx-chip__in">Все</span>
        </button>
        {MAP_NODES.map((node) => (
          <button
            key={node.id}
            type="button"
            className={(states.get(node.id) ?? "locked") === "locked" ? "lx-chip filter-chip is-locked" : "lx-chip filter-chip"}
            style={{ ["--place" as string]: `var(--lx-place-${node.id})` }}
            aria-pressed={place === node.id}
            onClick={() => onPlace(node.id)}
          >
            <span className="lx-chip__in">{node.name}</span>
          </button>
        ))}
        {/* scene18 B2: missions without a map place; the globe lives only in this chip. */}
        <button
          type="button"
          className="lx-chip filter-chip is-anywhere-chip"
          aria-pressed={place === ANYWHERE}
          onClick={() => onPlace(ANYWHERE)}
        >
          <span className="lx-chip__in"><img src={ANYWHERE_GLYPH} width={13} height={13} alt="" />Где угодно</span>
        </button>
      </div>

      <h3>Доступны</h3>
      {board.open.length > 0 ? (
        <List rows={board.open} goals={goals} actions={actions} reducedMotion={reducedMotion} />
      ) : (
        <p className="empty" data-empty="open">
          {place === ANYWHERE
            ? board.done.length > 0
              ? "Все миссии без места выполнены. Новую можно взять ниже."
              : "Миссий без места пока нет. Их можно взять ниже, в «Без места на карте»."
            : board.done.length > 0
              ? `Все миссии${placeLabel ? ` места «${placeLabel}»` : ""} выполнены. Добавь новую ниже.`
              : `${placeLabel ? `В месте «${placeLabel}» миссий` : "Миссий"} пока нет. Добавь первую ниже.`}
        </p>
      )}

      {board.later.length > 0 ? (
        <>
          <h3>Завтра</h3>
          <List rows={board.later} goals={goals} actions={actions} reducedMotion={reducedMotion} />
        </>
      ) : null}

      {(place === null || place === ANYWHERE) && onTemplate ? <Placeless goals={goals} busy={actions.busy} onTemplate={onTemplate} ledger={cap} /> : null}
      </div>

      <div className="missions-aside">

      <OwnMissions
        rows={own.rows}
        count={own.count}
        repeats={own.repeats}
        alsoIn={new Map([...board.open.map((row) => [row.id, "Доступны"] as const), ...board.later.map((row) => [row.id, "Завтра"] as const)])}
        goals={goals}
        actions={actions}
        reducedMotion={reducedMotion}
      />

      <NewMission key={`new-${place ?? "all"}`} states={states} place={place === ANYWHERE ? null : place} busy={actions.busy} onCreate={onCreate} full={activeOwnCount(goals) >= ACTIVE_OWN_MISSIONS_MAX} />

      {board.done.length > 0 ? (
        <DoneHistory key={`done-${place ?? "all"}`} rows={board.done} recent={board.doneRecent} goals={goals} actions={actions} reducedMotion={reducedMotion} />
      ) : null}
      </div>
    </section>
    </RussianBlock>
  );
}

const ANYWHERE_GLYPH = "/art/scene18/ic_anywhere_a_glyph.svg";

/** «Показать более ранние (N)» in «Выполнены» adds this many older records (cycle2 P-C2); N = still hidden. */
export const DONE_MORE_STEP = 20;

/**
 * «Выполнены» (cycle2 P-C2), under «Свои миссии» and the form: today's and yesterday's records, older ones
 * behind «Показать более ранние (N)». Nothing is deleted; the full history stays in the data and the week journal.
 */
function DoneHistory({ rows, recent, goals, actions, reducedMotion }: { rows: MissionRow[]; recent: number; goals: readonly Goal[]; actions: MissionActions; reducedMotion: boolean }) {
  const [shown, setShown] = useState(recent);
  const visible = rows.slice(0, Math.max(shown, 0));
  const rest = rows.length - visible.length;
  return (
    <section className="done-history" aria-labelledby="done-title" data-done-total={rows.length}>
      <h3 id="done-title">Выполнены</h3>
      <p className="missions-note">{shown <= recent ? "Сегодня и вчера." : "Сегодня, вчера и раньше."} {REPEAT_NOTE}</p>
      {visible.length > 0 ? (
        <List rows={visible} goals={goals} actions={actions} reducedMotion={reducedMotion} />
      ) : (
        <p className="empty" data-empty="done-recent">За сегодня и вчера записей нет.</p>
      )}
      {rest > 0 ? (
        <button type="button" className="quiet done-more" onClick={() => setShown(visible.length + DONE_MORE_STEP)}>
          Показать более ранние ({rest})
        </button>
      ) : null}
    </section>
  );
}

/** Calm empty state (scene17 .lx-empty): art and one line. Static art under reduced motion. */
export function EmptyState({ kind, art, line, reducedMotion }: { kind?: string; art: "empty_day" | "empty_own" | "empty_resources"; line: string; reducedMotion: boolean }) {
  return (
    <div className="lx-empty" data-empty={kind} data-art={art}>
      <img className="lx-empty__art" src={reducedMotion ? `/art/scene17/static/${art}_static.svg` : `/art/scene17/${art}.svg`} alt="" width={168} height={126} />
      <p className="lx-empty__line" title={line}>{line}</p>
    </div>
  );
}

/**
 * «Свои миссии» (scene17), above the form: open own missions and today's finished ones, with the
 * «N из 20» counter (open ones, the same count as the 20 limit; never red) and «Удалить» on open rows.
 */
function OwnMissions({ rows, count, repeats, alsoIn, goals, actions, reducedMotion }: { rows: MissionRow[]; count: number; repeats: number; alsoIn: ReadonlyMap<string, string>; goals: readonly Goal[]; actions: MissionActions; reducedMotion: boolean }) {
  return (
    <section className="own-missions" aria-labelledby="own-missions-title">
      <div className="own-missions__head">
        <h3 id="own-missions-title">Свои миссии</h3>
        <span className="own-missions__count" data-own-count={count}>Новых: <bdi dir="ltr">{count} из {ACTIVE_OWN_MISSIONS_MAX}</bdi></span>
      </div>
      {repeats > 0 ? <p className="own-missions__note" data-own-repeats={repeats}>Повторы на завтра в лимит не входят.</p> : null}
      {rows.length > 0 ? (
        <List rows={rows} goals={goals} actions={actions} reducedMotion={reducedMotion} variant="own" alsoIn={alsoIn} />
      ) : (
        <EmptyState kind="own" art="empty_own" line="Своих миссий пока нет." reducedMotion={reducedMotion} />
      )}
    </section>
  );
}

/**
 * «Без места на карте»: Карьера, Финансы, Отношения have no map place yet, so their missions are added
 * here, from level 1. Each gives +10 XP under the same daily rules (one award per template a day).
 */
function Placeless({ goals, busy, onTemplate, ledger }: { goals: readonly Goal[]; busy: boolean; onTemplate: (templateId: string) => void; ledger: DailyLedger }) {
  const { locale, t } = useBlockLocale();
  const groups = placelessBoard(goals, new Date(), ledger);
  const capped = ledger.awarded >= ledger.awardCap;
  return (
    <section className="placeless" aria-labelledby="placeless-title">
      <h3 id="placeless-title">Без места на карте</h3>
      <p className="missions-note" data-capped={capped || undefined}>
        {capped
          ? "Короткие дела на 5–25 минут, доступны с первого уровня. Сегодня лимит XP уже набран: дела запишутся без XP."
          : <>Короткие дела на 5–25 минут, доступны с первого уровня. <bdi dir="ltr">+{XP_REWARD_STANDARD} XP</bdi>, один раз в день за каждое.</>}
      </p>
      <div className="placeless__groups">
      {groups.map((group) => (
        <div key={group.sphere} className="placeless__group" data-sphere={group.sphere}>
          <h4 className="placeless__name">
            {SPHERE_ICON[group.sphere] ? <KitIcon name={SPHERE_ICON[group.sphere]!} size={18} /> : null}
            {group.name}
          </h4>
          <ul className="placeless__list">
            {group.rows.map(({ template, state }) => (
              <li key={template.id}>
                <button
                  type="button"
                  className="placeless__add"
                  disabled={busy || state === "open"}
                  onClick={() => onTemplate(template.id)}
                  data-template={template.id}
                  aria-label={state === "open" ? `${template.title}: уже в списке` : `Добавить: ${template.title}`}
                >
                  <span className="placeless__ttl">{state === "open" ? "✓" : "+"} {template.title}</span>
                  <span className="placeless__meta">
                    <MixedLine text={minutesMeta(template.minutes, state === "open" ? "уже в списке" : xpPromise(state === "noXp", XP_REWARD_STANDARD, locale, t), locale, t)} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      </div>
    </section>
  );
}

function NewMission({
  states,
  place,
  busy,
  onCreate,
  full = false,
}: {
  states: ReadonlyMap<MapNodeId, MapNodeState>;
  place: MapNodeId | null;
  busy: boolean;
  onCreate: (title: string, sphere: LifeSphereId) => Promise<boolean>;
  /** {@link ACTIVE_OWN_MISSIONS_MAX} open own missions already: the server would refuse (409). */
  full?: boolean;
}) {
  const open = MAP_NODES.filter((node) => (states.get(node.id) ?? "locked") !== "locked");
  const preferred = open.find((node) => node.id === place) ?? open[0] ?? MAP_NODES[0]!;
  const [title, setTitle] = useState("");
  const [nodeId, setNodeId] = useState<MapNodeId>(preferred.id);
  const chosen = open.find((node) => node.id === nodeId) ?? preferred;
  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean || full) return;
    if (await onCreate(clean, chosen.sphere)) setTitle("");
  }
  return (
    <form className="new-mission" onSubmit={submit} aria-labelledby="new-mission-title">
      <h3 id="new-mission-title">Новая миссия</h3>
      <label className="lx-field">
        <span>Что сделать</span>
        <input
          value={title}
          maxLength={MISSION_TITLE_MAX}
          placeholder="Например: Зарядка 10 мин"
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="lx-field">
        <span>Место</span>
        <select value={chosen.id} onChange={(event) => setNodeId(event.target.value as MapNodeId)}>
          {open.map((node) => (
            <option key={node.id} value={node.id}>{node.name}</option>
          ))}
        </select>
      </label>
      {full ? <p className="field-hint" role="status" data-own-full="true">{activeOwnLimitMessage()}</p> : null}
      <button type="submit" className="lx-btn lx-btn--primary lx-btn--wide" disabled={busy || full || title.trim().length === 0}>
        <span className="lx-btn__in">Добавить миссию</span>
      </button>
    </form>
  );
}

/**
 * «Сегодня» beside / under the map: the same goals as the Missions tab, for today's player day.
 * An empty day shows a plan («Можно снова: …») instead of only pointing to the form (spec №1).
 */
/** Consecutive chips of the same kind form one block, so the plan keeps its order (repeats · new · repeats без XP). */
export function planBlocks(plan: readonly PlanChip[]): Array<{ kind: PlanChip["kind"]; chips: PlanChip[] }> {
  const blocks: Array<{ kind: PlanChip["kind"]; chips: PlanChip[] }> = [];
  for (const chip of plan) {
    const last = blocks.at(-1);
    if (last && last.kind === chip.kind) last.chips.push(chip);
    else blocks.push({ kind: chip.kind, chips: [chip] });
  }
  return blocks;
}

/** The plan chips («Можно снова:» / «Можно взять:»), in their blocks. */
function PlanBlocks({ plan, busy, onPlan }: { plan: readonly PlanChip[]; busy: boolean; onPlan: (chip: PlanChip) => void }) {
  const { locale, t } = useI18n();
  return (
    <>
      {planBlocks(plan).map(({ kind, chips }, index) => {
        const label = kind === "repeat" ? t.today.again : t.today.take;
        return (
          <div key={`${kind}-${index}`} className="today-plan__block" data-plan-block={kind}>
            <p className="today-plan__label">{label}</p>
            <div className="place-filter" role="group" aria-label={label}>
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="lx-chip filter-chip plan-chip"
                  style={{ ["--place" as string]: chip.place ? `var(--lx-place-${chip.place})` : "var(--lx-cyan)" }}
                  disabled={busy}
                  onClick={() => onPlan(chip)}
                  data-plan={chip.key}
                >
                  <span className="lx-chip__in"><span className="lx-plain" dir="auto">+ {chipTitle(chip, t)}{chip.noXpToday ? <small className="plan-chip__noxp"> · <MixedLine text={xpPromise(true, 0, locale, t)} /></small> : null}</span></span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** «Сегодня записано: N» with the plan folded under «Ещё идеи» (cycle2 P-C5). Folded on every mount. */
function TodayDone({ count, plan, busy, onPlan }: { count: number; plan: readonly PlanChip[]; busy: boolean; onPlan?: (chip: PlanChip) => void }) {
  const { locale, t } = useI18n();
  const [ideasOpen, setIdeasOpen] = useState(false);
  return (
    <div className="today-done" data-empty="today-done">
      <p className="today-done__line" role="status">{fill(t.today.recorded, { n: count }, locale)}</p>
      {plan.length > 0 && onPlan ? (
        <>
          <button type="button" className="quiet today-ideas" aria-expanded={ideasOpen} aria-controls="today-ideas" onClick={() => setIdeasOpen((value) => !value)}>
            {t.today.ideas}
          </button>
          {ideasOpen ? (
            <div className="today-plan" id="today-ideas">
              <PlanBlocks plan={plan} busy={busy} onPlan={onPlan} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function TodayPanel({
  goals,
  now,
  actions,
  reducedMotion,
  onAll,
  plan = [],
  today: awards,
  ledger,
  onPlan,
}: {
  goals: readonly Goal[];
  now: Date;
  actions: MissionActions;
  reducedMotion: boolean;
  onAll: () => void;
  /** Chips for an empty day (map/missions.ts planChips). */
  plan?: readonly PlanChip[];
  /** Today's XP count from the server, for the calm cap hint. */
  today?: TodayAwards;
  /** Awards ledger shared with the bench, so a deleted goal still counts. */
  ledger?: DailyLedger;
  onPlan?: (chip: PlanChip) => void;
}) {
  const { locale, t } = useI18n();
  const today = todayBoard(goals, now, 3, ledger);
  const capped = awards ? awards.awarded >= awards.awardCap : false;
  return (
    <aside className="stage-side" aria-labelledby="today-title">
      <h2 id="today-title">{t.today.title}</h2>
      <p className="today-sum">
        {t.today.done} <b>{today.doneToday}</b> · {t.today.open} <b>{today.openTotal}</b>
        {awards ? <> · {t.today.awards} <bdi dir="ltr">{awards.awarded}/{awards.awardCap}</bdi></> : null}
      </p>
      {capped && awards ? <p className="today-cap" role="status">{dailyCap(awards.awardCap, locale, t)}</p> : null}
      {today.open.length > 0 ? (
        <>
          {today.pinned > 0 ? (
            // P7 «Главное сегодня»: the player's own picks first. No counters, nothing about other days.
            <section className="today-pinned" aria-labelledby="today-pinned-title">
              <h3 id="today-pinned-title" className="today-pinned__title">{t.today.pinned}</h3>
              <List rows={today.open.slice(0, today.pinned)} goals={goals} actions={actions} reducedMotion={reducedMotion} />
            </section>
          ) : null}
          {today.open.length > today.pinned ? (
            today.pinned > 0 ? (
              // Polish 2: with pins, the other rows get their own heading, so «Главное» visibly covers only the pinned ones.
              <section className="today-rest" aria-labelledby="today-rest-title">
                <h3 id="today-rest-title" className="today-pinned__title">{t.today.rest}</h3>
                <List rows={today.open.slice(today.pinned)} goals={goals} actions={actions} reducedMotion={reducedMotion} />
              </section>
            ) : (
              <List rows={today.open.slice(today.pinned)} goals={goals} actions={actions} reducedMotion={reducedMotion} />
            )
          ) : null}
          {today.openTotal > today.open.length ? (
            <p className="today-more" data-today-more={today.openTotal - today.open.length}>
              {fill(t.today.more, { n: today.openTotal - today.open.length }, locale)}
            </p>
          ) : null}
        </>
      ) : today.doneToday > 0 ? (
        // cycle2 P-C5: everything for today is done — acknowledge it; more ideas only on request.
        // Own state, remounted per record count: «Ещё идеи» starts folded every time this state is reached
        // (e.g. ideas opened → a plan chip taken → done again), not left open from an earlier visit.
        <TodayDone key={`done-${today.doneToday}`} count={today.doneToday} plan={plan} busy={actions.busy} onPlan={onPlan} />
      ) : plan.length > 0 && onPlan ? (
        <div className="today-plan" data-empty="today">
          <EmptyState art="empty_day" line={t.today.free} reducedMotion={reducedMotion} />
          <PlanBlocks plan={plan} busy={actions.busy} onPlan={onPlan} />
          <p className="field-hint">{t.today.restOk}</p>
        </div>
      ) : (
        <p className="empty" data-empty="today">
          {goals.length === 0 ? t.today.noMissions : t.today.allDone}
        </p>
      )}
      {today.later.length > 0 ? (
        <p className="today-later">{t.today.tomorrow} {today.later.map((row) => {
          const goal = goals.find((item) => item.id === row.id);
          return `«${goal ? displayTitle(goal, t) : row.title}»`;
        }).join(", ")}</p>
      ) : null}
      <button type="button" className="quiet today-all" onClick={onAll}>{t.today.all}<span className="lx-flip-rtl" aria-hidden="true">→</span></button>
    </aside>
  );
}
