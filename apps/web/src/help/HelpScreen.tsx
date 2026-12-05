import { HELP_COPY, helpLinesFor, type HelpLine, type HelpTextPart } from "@levex/domain";

const HIT = { minHeight: 44, minWidth: 44 } as const;

/**
 * «עזרה». Six bundled lines, no game header and no tab bar.
 * Links open in the system handler (`tel:`) or an external browser.
 * Taps are not logged and not counted. Nothing here is fetched.
 */
export function HelpScreen({
  onBack,
  now = new Date(),
  russian = false,
}: {
  onBack: () => void;
  now?: Date;
  /** When the surrounding UI is Russian, סה"ר gets one Russian note. */
  russian?: boolean;
}) {
  const lines = helpLinesFor(now);
  const nowLines = lines.filter((line) => line.group === "now");
  const other = lines.filter((line) => line.group !== "now");
  return (
    <div className="help-app" dir="rtl" lang="he" data-help-screen="" data-remote-updates="off">
      <div className="help-page">
        <div className="help-head">
          <button type="button" className="help-back" style={HIT} onClick={onBack} aria-label={HELP_COPY.back}>
            <span aria-hidden="true">→</span>
            <span>{HELP_COPY.back}</span>
          </button>
          <h1 className="help-title">{HELP_COPY.title}</h1>
          <span className="help-tag">{HELP_COPY.tag}</span>
        </div>
        <p className="help-kicker">{HELP_COPY.kicker}</p>
        <div className="help-list">
          <section className="help-block help-block--now" aria-label={HELP_COPY.now}>
            <h2 className="help-block__title">{HELP_COPY.now}</h2>
            {nowLines.map((line) => <HelpCard key={line.id} line={line} russian={false} />)}
          </section>
          <section className="help-block" aria-label={HELP_COPY.other}>
            {other.map((line) => <HelpCard key={line.id} line={line} russian={russian} />)}
          </section>
        </div>
      </div>
    </div>
  );
}

function HelpCard({ line, russian }: { line: HelpLine; russian: boolean }) {
  return (
    <article className={line.tone === "calm" ? "help-card help-card--calm" : "help-card"} data-service={line.id} data-tone={line.tone}>
      <h3 className="help-card__name">
        {line.num ? <><bdi className="num" dir="ltr">{line.num}</bdi>{" · "}</> : null}
        {line.name}
        {line.chip ? <span className="help-chip">{line.chip}</span> : null}
      </h3>
      <p className="help-card__why"><Parts parts={line.why} /></p>
      <div className="help-card__btns">
        {line.buttons.map((button) => (
          <a
            key={button.href}
            className={button.quiet ? "help-tel help-tel--quiet" : "help-tel"}
            style={HIT}
            href={button.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>{button.action}</span>
            {button.number ? <> <bdi className="num" dir="ltr">{button.number}</bdi></> : null}
          </a>
        ))}
      </div>
      {line.extra.length > 0 ? <p className="help-card__note"><Parts parts={line.extra} /></p> : null}
      {russian && line.id === "sahar" ? <p className="help-card__ru" lang="ru" dir="ltr">{HELP_COPY.saharRu}</p> : null}
    </article>
  );
}

function Parts({ parts }: { parts: readonly HelpTextPart[] }) {
  return parts.map((part, index) => (
    part.kind === "ltr" ? <bdi key={index} className="num" dir="ltr">{part.text}</bdi> : <span key={index}>{part.text}</span>
  ));
}
