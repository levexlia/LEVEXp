import type { ReactNode } from "react";
import { bidiParts, phraseNeedsRtl } from "./bidi";

/**
 * Keeps a number run and the label «XP» in left-to-right order inside Hebrew.
 * «50/100 XP» and «+10 XP» stay readable; the surrounding words follow the page.
 */
export function Ltr({ children }: { children: ReactNode }) {
  return <bdi dir="ltr">{children}</bdi>;
}

const HEBREW = /[\u0590-\u05FF]/;

/**
 * Renders one mixed line. The readable text stays the same; only isolates are added.
 * A phrase with no Hebrew stays one run (left-to-right when it holds a number or «XP»),
 * so Russian «без XP сегодня» is still a single text node.
 * A Hebrew phrase is `dir=rtl`, with numbers, «XP» and a quoted title isolated inside it,
 * so «בלי XP היום» does not reverse inside `dir=ltr`.
 */
export function MixedLine({ text, className }: { text: string; className?: string }) {
  if (!HEBREW.test(text)) {
    if (/\d|\bXP\b/.test(text)) return <bdi className={className} dir="ltr">{text}</bdi>;
    return <span className={className}>{text}</span>;
  }
  const body = bidiParts(text).map((part, index) => {
    if (part.kind === "ltr") return <bdi key={index} dir="ltr">{part.text}</bdi>;
    if (part.kind === "title") return <bdi key={index}>{part.text}</bdi>;
    return <span key={index}>{part.text}</span>;
  });
  if (phraseNeedsRtl(text)) return <bdi className={className} dir="rtl">{body}</bdi>;
  return <span className={className}>{body}</span>;
}
