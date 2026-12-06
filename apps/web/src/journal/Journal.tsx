import { playerDay, shiftDay } from "@levex/domain";
import { useLayoutEffect, useRef, useState } from "react";
import type { Goal } from "../api";
import { RU_BLOCK, displayTitle, fill, journalDayNumber, journalWeekday, sphereName, whereLine } from "../i18n";
import { useI18n } from "../i18n/useI18n";
import { SPHERE_ICON, kitIconUrl } from "../map/KitIcon";
import { COPY_DONE, COPY_FAILED, copyText } from "./copyText";
import { weekSummary } from "./weekSummary";
import { capitalize, dayEntries, dayShort, focusLabel, journalWeek, todayEntries, weekdayLabel, type JournalEntry } from "./journal";

const UNDO_ICON = "/art/scene18/ic_undo.svg";
const UNDO_ICON_OFF = "/art/scene18/ic_undo_disabled.svg";

function SphereHex({ sphere, name, size }: { sphere: string | null; name?: string; size?: number }) {
  const icon = sphere ? SPHERE_ICON[sphere] : undefined;
  return (
    <span className="lx-sp" title={name} style={size ? { ["--s" as string]: `${size}px` } : undefined}>
      <img src={icon ? kitIconUrl(icon) : "/art/scene14/badges/mission_open.svg"} alt={name ?? ""} />
    </span>
  );
}

function Entry({ item, past, pending, busy, onUndo, onRedo }: { item: JournalEntry; past?: boolean; pending?: boolean; busy?: boolean; onUndo?: () => void; onRedo?: () => void }) {
  const { locale, t } = useI18n();
  const title = displayTitle({ title: item.title, sphere: item.sphere ?? undefined }, t);
  const where = whereLine(item, t);
  const sphere = sphereName(item.sphere, t);
  const classes = ["lx-entry"];
  if (item.undone) classes.push("is-undone");
  if (past) classes.push("is-past");
  return (
    <li className={classes.join(" ")} data-entry={item.id} style={{ ["--place" as string]: item.place ? `var(--lx-place-${item.place})` : "var(--lx-cyan)" }}>
      <SphereHex sphere={item.sphere} />
      <div>
        <div className="lx-entry__ttl lx-plain" dir="auto">{title}</div>
        <div className="lx-entry__meta">
          {item.undone ? `${sphere || where} · ${t.journal.undone}` : pending ? `${where} · ${t.journal.saving}` : where}
        </div>
      </div>
      {past ? null : item.undone ? (
        <button type="button" className="lx-undo-hit" disabled={busy} onClick={onRedo} aria-label={fill(t.journal.redoAria, { title }, locale)}>
          <span className="lx-undo"><span className="lx-undo__in"><img className="lx-flip-rtl" src={pending ? UNDO_ICON_OFF : UNDO_ICON} alt="" />{t.journal.redo}</span></span>
        </button>
      ) : item.undoHint ? (
        <button type="button" className="lx-undo-hit" disabled title={item.undoHint} aria-label={item.undoHint}>
          <span className="lx-undo"><span className="lx-undo__in"><img className="lx-flip-rtl" src={UNDO_ICON_OFF} alt="" />{t.journal.undo}</span></span>
        </button>
      ) : item.undoable ? (
        <button type="button" className="lx-undo-hit" disabled={busy} onClick={onUndo} aria-label={fill(t.journal.undoAria, { title }, locale)}>
          <span className="lx-undo"><span className="lx-undo__in"><img className="lx-flip-rtl" src={pending ? UNDO_ICON_OFF : UNDO_ICON} alt="" />{t.journal.undo}</span></span>
        </button>
      ) : null}
    </li>
  );
}

/*
 * «Отменить» / «Вернуть»: the real <button> (.lx-undo-hit) is a transparent ≥44×44 zone; inside it the
 * 28 px scene18 button (.lx-undo) is only drawn. Its clip-path would clip a bigger hit area, hence the wrapper.
 */

/**
 * «Сегодня · ВТ 24»: today's records with «Отменить» (no confirm dialog; «Вернуть» right in the row),
 * then yesterday as it is. «Отменить» takes back the XP of that record; «Вернуть» is a new completion.
 */
export function TodayRecords({
  goals,
  now,
  busy,
  pendingId,
  onUndo,
  onRedo,
  projects = [],
}: {
  goals: readonly Goal[];
  now: Date;
  busy: boolean;
  pendingId: string | null;
  onUndo: (goal: Goal) => void;
  onRedo: (goal: Goal) => void;
  projects?: readonly { id: string; status: string }[];
}) {
  const { locale, t } = useI18n();
  const today = playerDay(now);
  const yesterday = shiftDay(today, -1);
  const entries = todayEntries(goals, now, projects);
  const past = dayEntries(goals, yesterday, now);
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  return (
    <section className="journal-today" aria-labelledby="journal-today-title">
      <h3 id="journal-today-title">{fill(t.journal.heading, { weekday: journalWeekday(today, locale, weekdayLabel(today)), day: journalDayNumber(today, locale) }, locale)}</h3>
      <p className="journal-note">{t.journal.note}</p>
      <p className="journal-label">{t.journal.records}</p>
      {entries.length > 0 ? (
        <ul className="journal-list">
          {entries.map((item) => (
            <Entry
              key={item.id}
              item={item}
              busy={busy}
              pending={pendingId === item.id}
              onUndo={() => onUndo(byId.get(item.id)!)}
              onRedo={() => onRedo(byId.get(item.id)!)}
            />
          ))}
        </ul>
      ) : (
        <p className="empty" data-empty="journal-today">{t.journal.empty}</p>
      )}
      {past.length > 0 ? (
        <>
          <p className="journal-label">{fill(t.journal.yesterday, { weekday: journalWeekday(yesterday, locale, weekdayLabel(yesterday)), day: journalDayNumber(yesterday, locale) }, locale)}</p>
          <ul className="journal-list">
            {past.map((item) => <Entry key={item.id} item={item} past />)}
          </ul>
          <p className="journal-note">{t.journal.past}</p>
        </>
      ) : null}
    </section>
  );
}

/** «Журнал недели» (scene18 mock_week_journal, without bars): days with sphere marks, a per-sphere count, paging. */
/**
 * P8 «Итог недели»: plain text of the shown week, built on the device and copied only on «Скопировать».
 * The confirmation goes through the app's one live region (`onNotice` → toast), not a region of its own.
 */
function WeekSummary({ goals, offset, now, onNotice }: { goals: readonly Goal[]; offset: number; now: Date; onNotice?: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  // Notes after missions are private: off every time the summary is opened (not remembered).
  const [withNotes, setWithNotes] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const text = open ? weekSummary(goals, offset, now, { notes: withNotes }) : "";
  // P4 fix: long lines wrap (most at phone width), so `rows` alone can fall short and clip the last lines.
  // Grow the field to its content after layout (and on resize); the 390px CSS adds one more row on top.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const fit = () => {
      el.style.minHeight = "";
      if (el.scrollHeight > el.clientHeight) el.style.minHeight = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text]);
  async function copy() {
    const ok = await copyText(text, field.current);
    onNotice?.(ok ? COPY_DONE : COPY_FAILED);
  }
  return (
    <div className="lx-week__summary">
      <button type="button" className="lx-btn lx-btn--secondary lx-week__summary-btn" aria-expanded={open} aria-controls="week-summary" onClick={() => {
          setOpen((value) => !value);
          setWithNotes(false);
        }}>
        <span className="lx-btn__in">Итог недели</span>
      </button>
      {open ? (
        <div id="week-summary" className="lx-week__summary-box">
          <label className="lx-week__notes lx-check">
            <input type="checkbox" checked={withNotes} onChange={(event) => setWithNotes(event.target.checked)} aria-describedby="week-summary-note" />
            <span className="lx-check__box" aria-hidden="true" />
            <span>Включить заметки</span>
          </label>
          <label className="journal-label" htmlFor="week-summary-text">Текст итога</label>
          <textarea id="week-summary-text" ref={field} className="lx-week__summary-text" readOnly value={text} rows={Math.min(30, text.split("\n").length + 1)} />
          <p className="journal-note" id="week-summary-note">Текст собирается на этом устройстве и никуда не отправляется. Скопировать — только по кнопке. Заметки после миссий попадают в текст, только если отмечено «Включить заметки».</p>
          <button type="button" className="lx-btn lx-btn--primary lx-week__copy" onClick={() => void copy()}>
            <span className="lx-btn__in">Скопировать</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function WeekJournal({ goals, now, onNotice }: { goals: readonly Goal[]; now: Date; onNotice?: (text: string) => void }) {
  const [offset, setOffset] = useState(0);
  const week = journalWeek(goals, offset, now);
  return (
    <section className="lx-week" aria-labelledby="week-title" {...RU_BLOCK}>
      <h3 id="week-title">Журнал недели</h3>
      <nav className="lx-week__nav" aria-label="Недели">
        <button type="button" aria-label="Прошлая неделя" disabled={!week.canPrev} onClick={() => setOffset((value) => value - 1)}><i className="lx-flip-rtl">‹</i></button>
        <span data-week={week.start}>{week.label}</span>
        <button type="button" aria-label="Следующая неделя" disabled={!week.canNext} onClick={() => setOffset((value) => Math.min(0, value + 1))}><i className="lx-flip-rtl">›</i></button>
      </nav>
      <ul className="lx-week__days">
        {week.days.map((day) => (
          <li key={day.day} className={`lx-day${day.today ? " is-today" : ""}${day.marks.length === 0 ? " is-empty" : ""}`} data-day={day.day}>
            <div className="lx-day__d">
              <b>{day.today ? "Сегодня" : capitalize(day.weekday)}</b>
              <small>{day.today ? `${day.weekday} ${Number(day.day.slice(8, 10))}` : dayShort(day.day)}</small>
            </div>
            {day.marks.length > 0 ? (
              <div className="lx-day__marks">
                {day.marks.map((mark) => (
                  <span key={mark.sphere} className="lx-day__mark" data-sphere={mark.sphere}>
                    <SphereHex sphere={mark.sphere} name={mark.name} />
                    {mark.count > 1 ? <span className="lx-sp__n">×{mark.count}</span> : null}
                  </span>
                ))}
              </div>
            ) : (
              <div className="lx-day__rest"><img src="/art/scene18/day_empty.svg" width={18} height={18} alt="" />Без отметок</div>
            )}
            {day.focusMinutes > 0 ? <span className="lx-day__focus" data-focus={day.focusMinutes}>Фокус: <bdi dir="ltr">{focusLabel(day.focusMinutes)}</bdi></span> : null}
          </li>
        ))}
      </ul>
      <p className="journal-label">Отметки по сферам за неделю</p>
      {week.sum.length > 0 ? (
        <div className="lx-week__sum">
          {week.sum.map((item) => (
            <div key={item.sphere} data-sphere={item.sphere}>
              <SphereHex sphere={item.sphere} />
              {item.name}
              <em>{item.count}</em>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty" data-empty="week">За эту неделю отметок нет.</p>
      )}
      {/* P6: only when there is something; no line, goal or comparison for a week without focus minutes. */}
      {week.focusMinutes > 0 ? <p className="lx-week__focus" data-focus-week={week.focusMinutes}>Фокус за неделю: <bdi dir="ltr">{focusLabel(week.focusMinutes)}</bdi></p> : null}
      <WeekSummary goals={goals} offset={offset} now={now} onNotice={onNotice} />
    </section>
  );
}
