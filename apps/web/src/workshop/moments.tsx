import { useEffect, useRef } from "react";
import type { Project } from "@levex/domain";
import { useWorkshop } from "./copy";
import { ItemArt } from "./art";
import { sphereTint } from "./model";

/** E5b. No requests, no storage, no share, no reward. The fact of showing is not kept. */
export function ShowLive({
  project,
  minutes,
  onClose,
}: {
  project: Project;
  minutes: number;
  onClose: () => void;
}) {
  const WS = useWorkshop();
  return (
    <div className="ws-show" role="dialog" aria-label={WS.show} data-show-live="" style={{ ["--ws-tint" as string]: sphereTint(project.sphere) }}>
      <ItemArt stage={4} suffix={`show-${project.id}`} label={project.title} />
      <h2 className="ws-show__title">{project.title}</h2>
      {project.resultNote ? <p className="ws-show__note">{project.resultNote}</p> : null}
      <ul className="ws-steps">
        {project.steps.filter((step) => step.status === "done").map((step) => (
          <li key={step.id} className="is-done"><i>✓</i>{step.title}</li>
        ))}
      </ul>
      <p className="ws-show__meta"><bdi className="ws-num">{WS.stepsCount(project.steps.filter((step) => step.status === "done").length)}</bdi> · <bdi className="ws-num">{WS.minutes(minutes)}</bdi></p>
      <p>{WS.showNote}</p>
      <button type="button" className="lx-btn lx-btn--secondary" onClick={onClose}>{WS.close}</button>
    </div>
  );
}

/** E4. Closes on a tap or Esc, or after 2 s. Does not trap the page (no aria-modal). */
export function ReadyMoment({
  title,
  tint,
  reducedMotion,
  onClose,
}: {
  title: string;
  tint: string;
  reducedMotion: boolean;
  onClose: () => void;
}) {
  const WS = useWorkshop();
  const close = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const previous = useRef<HTMLElement | null>(typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null));
  useEffect(() => {
    close.current?.focus();
    const finish = () => onCloseRef.current();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish();
    };
    document.addEventListener("keydown", onKey, true);
    const timer = window.setTimeout(finish, 2000);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.clearTimeout(timer);
      const back = previous.current;
      if (back && back.isConnected) back.focus();
    };
  }, []);
  return (
    <div
      className={`ws-moment${reducedMotion ? " is-static" : ""}`}
      role="status"
      data-ready-moment=""
      data-reduced={reducedMotion ? "true" : "false"}
      style={{ ["--ws-tint" as string]: tint }}
      onClick={onClose}
    >
      <ItemArt stage={4} suffix="ready" label={title} />
      <p className="ws-moment__title">{WS.ready}</p>
      <p className="ws-moment__sub">{WS.onShelf(title)}</p>
      <p className="ws-moment__hint">{WS.tapCloses}</p>
      <button type="button" ref={close} className="lx-btn lx-btn--secondary" onClick={(event) => { event.stopPropagation(); onClose(); }}>{WS.close}</button>
    </div>
  );
}
