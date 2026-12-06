import { REFLECTION_FEELINGS, REFLECTION_NOTE_MAX, type ReflectionFeeling } from "@levex/domain";
import { useEffect, useState } from "react";
import type { Goal } from "../api";
import { catalogFor, fill, getLocale, useI18n } from "../i18n";

/** Notes are not filtered; for finance the hint just does not invite writing amounts. */
export function notePlaceholder(sphere: string | undefined): string {
  const t = catalogFor(getLocale()).cycle.after;
  return sphere === "finance" ? t.noteFinance : t.notePlain;
}

export interface AfterMissionInfo {
  goal: Goal;
  awarded: boolean;
  /** XP added by this completion (0 without XP). */
  gained: number;
  /** Daily-rules text when recorded without XP. */
  message?: string;
  /** False when a copy can't be made (place locked, or one is already open for tomorrow). */
  canRepeat: boolean;
}

/**
 * Short sheet after a completed mission: «Повторить завтра?» (spec №1) and «Как прошло?» (spec №3).
 * Both are optional; «Пропустить» closes it and changes nothing. The reflection never changes XP.
 */
export function AfterMission({
  info,
  busy,
  onRepeat,
  onUndoRepeat,
  onReflect,
  onClose,
}: {
  info: AfterMissionInfo;
  busy: boolean;
  /** Returns the id of tomorrow's copy, or null when it failed. */
  onRepeat: (goalId: string) => Promise<string | null>;
  /** «Отменить»: removes tomorrow's copy again. */
  onUndoRepeat: (copyId: string) => Promise<boolean>;
  onReflect: (goalId: string, felt: ReflectionFeeling, note: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const c = t.cycle.after;
  const [repeat, setRepeat] = useState<"ask" | "yes" | "no">(info.canRepeat ? "ask" : "no");
  const [copyId, setCopyId] = useState<string | null>(null);
  const [felt, setFelt] = useState<ReflectionFeeling | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-back" role="presentation" onClick={onClose}>
      <section className="lx-sheet sheet after" role="dialog" aria-modal="true" aria-labelledby="after-title" onClick={(event) => event.stopPropagation()}>
        <div className="lx-sheet__in">
          <div className="grab" aria-hidden="true" />
          {/* The name is one text node. A child around only the title makes the accessible name insert spaces. */}
          <h2 id="after-title">
            <span className="sr-only">{fill(c.done, { title: info.goal.title }, locale)}</span>
            <span aria-hidden="true">«<span className="lx-plain" dir="auto">{info.goal.title}</span>» {c.done.replace("«{title}»", "").trim()}</span>
          </h2>
          {info.awarded ? (
            <p className="after__result"><bdi dir="ltr">+{info.gained} XP</bdi></p>
          ) : info.message ? (
            <p className="after__result is-calm" role="status">{info.message}</p>
          ) : null}

          {repeat === "ask" ? (
            <div className="after__block" data-after="repeat">
              <p className="ps-label">{c.repeat}</p>
              <div className="activity__row">
                <button
                  type="button"
                  className="lx-btn lx-btn--sm"
                  disabled={busy}
                  onClick={async () => {
                    const id = await onRepeat(info.goal.id);
                    if (id) {
                      setCopyId(id);
                      setRepeat("yes");
                    }
                  }}
                >
                  <span className="lx-btn__in">{c.yes}</span>
                </button>
                <button type="button" className="lx-btn lx-btn--secondary lx-btn--sm" onClick={() => setRepeat("no")}>
                  <span className="lx-btn__in">{c.later}</span>
                </button>
              </div>
            </div>
          ) : repeat === "yes" ? (
            <div className="after__block after__ok">
              <p role="status">{c.scheduled}</p>
              <button
                type="button"
                className="quiet"
                disabled={busy || !copyId}
                onClick={async () => {
                  if (copyId && (await onUndoRepeat(copyId))) {
                    setCopyId(null);
                    setRepeat("ask");
                  }
                }}
              >
                {c.undo}
              </button>
            </div>
          ) : null}

          <form
            className="after__block"
            data-after="reflection"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!felt) return;
              if (await onReflect(info.goal.id, felt, note)) onClose();
            }}
          >
            <p className="ps-label" id="felt-label">{c.how}</p>
            <div className="activity__row" role="group" aria-labelledby="felt-label">
              {REFLECTION_FEELINGS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="lx-chip filter-chip"
                  aria-pressed={felt === value}
                  onClick={() => setFelt(value)}
                >
                  <span className="lx-chip__in">{c[value]}</span>
                </button>
              ))}
            </div>
            <label className="lx-field">
              <span>{c.note}</span>
              <textarea className="lx-plain" dir="auto" value={note} rows={2} maxLength={REFLECTION_NOTE_MAX} placeholder={notePlaceholder(info.goal.sphere)} onChange={(event) => setNote(event.target.value)} />
            </label>
            <p className="field-hint">{fill(c.hint, { n: note.length, max: REFLECTION_NOTE_MAX }, locale)}</p>
            <div className="ps-actions">
              <button type="button" className="lx-btn lx-btn--secondary ps-later" onClick={onClose}>
                <span className="lx-btn__in">{c.skip}</span>
              </button>
              <button type="submit" className="lx-btn lx-btn--primary ps-primary" disabled={busy || !felt}>
                <span className="lx-btn__in">{c.save}</span>
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
