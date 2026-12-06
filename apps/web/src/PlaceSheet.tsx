import { XP_PER_LEVEL, type DailyLedger, type MapNodeId, type MapNodeState } from "@levex/domain";
import { useEffect } from "react";
import type { Goal } from "./api";
import { PlaceWords } from "./HomeMap";
import { MixedLine, displayTitle, earnedMissions, fill, lockedCondition, paceLine, sheetMore, xpDone, xpPromise } from "./i18n";
import { useI18n } from "./i18n/useI18n";
import { placeIconUrl } from "./map/placeIcons";
import { placeSheet, segments, type SheetAction } from "./map/placeSheet";
import { artSrc } from "./theme/motion";
import { MISSION_OPEN_URL, REWARD_ICON_URL, hexFrameUrl } from "./theme/uiArt";

const UI = "/art/scene14/ui";
const ACTION_ICON: Partial<Record<SheetAction, string>> = {
  start: `${UI}/ic_play.svg`,
  enter: `${UI}/ic_play.svg`,
  repeat: `${UI}/ic_missions.svg`,
};

export function PlaceSheet({
  id,
  state,
  goals,
  level,
  xp,
  busy,
  reducedMotion,
  hint,
  ledger,
  onClose,
  onEnter,
  onMissions,
  onDone,
  onProof,
}: {
  id: MapNodeId;
  state: MapNodeState;
  goals: Goal[];
  level: number;
  xp: number;
  busy: boolean;
  reducedMotion: boolean;
  /** Locked places: a calm pointer to where XP comes from now (map/missions.ts xpHint). */
  hint?: { text: string; place: MapNodeId };
  /** Awards ledger. Deleted goals still count toward «без XP сегодня». */
  ledger?: DailyLedger;
  onClose: () => void;
  onEnter: (id: MapNodeId) => void;
  /** Opens the Missions tab filtered to a place. */
  onMissions?: (id: MapNodeId) => void;
  onDone: (goalId: string) => void;
  /** Мастерская: missions are finished with a photo (Proof sheet). */
  onProof?: (goalId: string) => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const { locale, t } = useI18n();
  const sheet = placeSheet({ id, state, goals, level, xp, ledger });
  const locked = state === "locked";
  const meta = fill(t.sheet.meta, { n: sheet.meta.replace(/\D/g, "") }, locale);
  const titleId = `sheet-title-${id}`;
  return (
    <div className="sheet-back" role="presentation" onClick={onClose}>
      <section
        className={`lx-sheet place-sheet is-${state}`}
        style={{ ["--place" as string]: `var(--lx-place-${id})` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-sheet-state={state}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="lx-sheet__in">
          <div className="grab" aria-hidden="true" />
          <header className="ps-head">
            <div className="ps-hex" aria-hidden="true">
              <img className="ps-hex__frame" src={hexFrameUrl(id, locked)} width={96} height={96} alt="" />
              <img className="ps-hex__icon" src={artSrc(placeIconUrl(id, locked), reducedMotion)} width={58} height={58} alt="" />
              {state === "done" ? <img className="ps-stamp" src="/art/scene14/badges/done.svg" width={34} height={34} alt="" /> : null}
              {locked ? <img className="ps-stamp" src="/art/scene14/badges/locked.svg" width={34} height={34} alt="" /> : null}
            </div>
            <div>
              <p className="ps-meta">{meta}</p>
              <h2 id={titleId} className={t.places[id].length > 11 ? "ps-title long" : "ps-title"}><PlaceWords id={id} /></h2>
              <span className="ps-status">
                <i aria-hidden="true" />
                {t.sheet.status[state]}
              </span>
              {sheet.doneOn ? <span className="ps-date">{sheet.doneOn}</span> : null}
            </div>
          </header>

          {sheet.condition ? (
            <div className="ps-cond">
              <p className="ps-label">{t.sheet.openCondition}</p>
              <p className="ps-cond__text" role="status">{lockedCondition(id, { level, xp }, locale, t)}</p>
              <p className="ps-row"><span>{t.sheet.level}</span><bdi dir="ltr">{sheet.condition.level} / {sheet.condition.needLevel}</bdi></p>
              <Segments lit={segments(sheet.condition.level, sheet.condition.needLevel)} tone="locked" />
              <p className="ps-pace">{paceLine(Math.max(0, (sheet.condition.needLevel - 1) * XP_PER_LEVEL - xp), locale, t)}</p>
              {hint ? (
                <p className="ps-hint">
                  <span>{fill(t.sheet.hint, { name: t.places[hint.place] }, locale)}</span>
                  {onMissions ? (
                    <button type="button" className="quiet" onClick={() => onMissions(hint.place)}>{t.sheet.toMissions}</button>
                  ) : null}
                </p>
              ) : null}
            </div>
          ) : (
            <>
              <p className="ps-row ps-gap"><span>{t.sheet.progress}</span><bdi dir="ltr">{sheet.progress.done} / {sheet.progress.total}</bdi></p>
              <Segments lit={segments(sheet.progress.done, sheet.progress.total)} tone="place" />
            </>
          )}

          {sheet.earnedXp !== null ? (
            <div className="ps-reward">
              <img src={REWARD_ICON_URL} width={40} height={40} alt="" />
              <div>
                <p className="ps-label">{t.sheet.earned}</p>
                <p className="ps-reward__v"><bdi dir="ltr">+{sheet.earnedXp} XP</bdi> · {earnedMissions(sheet.progress.done, locale, t)}</p>
              </div>
            </div>
          ) : null}

          <p className="ps-row ps-gap">
            <span>{state === "done" && sheet.progress.done === sheet.progress.total ? t.sheet.missionsAll : t.sheet.missions}</span>
            {sheet.missionsHidden ? <span>{t.sheet.hiddenUntil}</span> : null}
          </p>
          {sheet.missions.length === 0 ? <p className="empty">{t.sheet.none}</p> : null}
          {state === "done" ? <p className="ps-note">{t.sheet.repeatNote}</p> : null}
          <ul className="ps-missions">
            {sheet.missions.map((mission) => {
              const goal = goals.find((item) => item.id === mission.id);
              const title = goal ? displayTitle(goal, t) : mission.title;
              return sheet.missionsHidden ? (
                <li key={mission.id} className="is-hidden">
                  <img src={`${UI}/ic_lock.svg`} width={20} height={20} alt="" />
                  <span className="mask" aria-label={t.sheet.hidden} />
                  <bdi dir="ltr" className="xpv">{t.sheet.xpHidden}</bdi>
                </li>
              ) : (
                <li key={mission.id} className={mission.done ? "is-done" : undefined}>
                  <img
                    src={mission.done ? `${UI}/ic_check.svg` : MISSION_OPEN_URL}
                    width={20}
                    height={20}
                    alt={mission.done ? t.sheet.done : ""}
                  />
                  <span className="ttl lx-plain" dir="auto">{title}</span>
                  {mission.from && !mission.done ? null : (
                    <MixedLine className={mission.noXpToday ? "xpv is-quiet" : "xpv"} text={mission.done ? xpDone(mission.xp, locale, t) : xpPromise(mission.noXpToday, mission.xp, locale, t)} />
                  )}
                  {!mission.done && mission.from ? (
                    <span className="mission__from ps-from" data-from={mission.from} aria-label={fill(t.sheet.fromAria, { from: mission.from, title }, locale)}>
                      <bdi dir="ltr">{fill(t.sheet.from, { from: mission.from }, locale)}</bdi>
                    </span>
                  ) : !mission.done && id === "workshop" && onProof ? (
                    <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" disabled={busy} onClick={() => onProof(mission.id)} aria-label={fill(t.mission.proofAria, { title }, locale)}>
                      <span className="lx-btn__in"><bdi dir="ltr">{t.mission.proof}</bdi></span>
                    </button>
                  ) : !mission.done ? (
                    <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" disabled={busy} onClick={() => onDone(mission.id)} aria-label={fill(t.mission.doneAria, { title }, locale)}>
                      <span className="lx-btn__in">{t.mission.done}</span>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {!sheet.missionsHidden && sheet.moreDone > 0 ? (
            <p className="ps-more" data-more-done={sheet.moreDone}>
              {sheetMore(sheet.moreDone, locale, t)}
              {onMissions ? <> <button type="button" className="quiet" onClick={() => onMissions(id)}>{t.sheet.openMissions}</button></> : null}
            </p>
          ) : null}

          <div className="ps-actions">
            {sheet.actions.map((action, index) => {
              const primary = index === sheet.actions.length - 1;
              const disabled = primary && sheet.primaryDisabled;
              const icon = disabled ? `${UI}/ic_lock.svg` : ACTION_ICON[action];
              return (
                <button
                  key={action}
                  type="button"
                  className={primary ? "lx-btn lx-btn--primary ps-primary" : "lx-btn lx-btn--secondary ps-later"}
                  disabled={disabled}
                  onClick={action === "later" ? onClose : action === "repeat" && onMissions ? () => onMissions(id) : () => onEnter(id)}
                >
                  <span className="lx-btn__in">
                    {icon ? <img src={icon} width={18} height={18} alt="" /> : null}
                    {t.sheet.actions[action]}
                  </span>
                </button>
              );
            })}
          </div>
          {sheet.disabledWhy ? <p className="ps-why" data-why="locked">{fill(t.sheet.whyLocked, { level: sheet.condition?.needLevel ?? 0 }, locale)}</p> : null}
        </div>
      </section>
    </div>
  );
}

function Segments({ lit, tone }: { lit: boolean[]; tone: "place" | "locked" }) {
  return (
    <div className={`ps-seg ${tone}`} aria-hidden="true">
      {lit.map((on, index) => (
        <i key={index} className={on ? "on" : undefined} />
      ))}
    </div>
  );
}

