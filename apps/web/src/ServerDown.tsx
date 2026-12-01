import { useEffect, useRef } from "react";
import { Logo } from "./Logo";

export const SERVER_DOWN_TITLE = "Сервер игры не отвечает";
export const SERVER_DOWN_TEXT = "Твой прогресс хранится на сервере и не пропал. Попробуй обновить страницу через минуту.";

/**
 * P1 (S-1): the first load of the player failed because the server is down. No header with «0/100» and
 * «Уровень 01», no map in its starting state: those would look like lost progress. «Обновить» loads again.
 */
export function ServerDown({ busy, failedAgain, onRetry }: { busy: boolean; failedAgain: boolean; onRetry: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <div className="app server-down-app">
      <header className="top server-down__top">
        <div className="brand">
          <Logo />
          <strong>LEVEX</strong>
        </div>
      </header>
      <main>
        <section className="panel server-down" aria-labelledby="server-down-title" data-server-down="">
          <h1 id="server-down-title" ref={title} tabIndex={-1}>{SERVER_DOWN_TITLE}</h1>
          <p>{SERVER_DOWN_TEXT}</p>
          <button type="button" className="lx-btn lx-btn--primary server-down__retry" onClick={onRetry} disabled={busy} aria-busy={busy}>
            <span className="lx-btn__in">{busy ? "Обновляю…" : "Обновить"}</span>
          </button>
          <p className="server-down__note" role="status">{failedAgain && !busy ? "Пока не отвечает. Можно попробовать ещё раз чуть позже." : ""}</p>
        </section>
      </main>
    </div>
  );
}
