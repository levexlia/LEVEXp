import { useEffect, useRef, useState } from "react";
import type { ProjectStage } from "@levex/domain";
import item0 from "./art/item_stage_0.svg?raw";
import item1 from "./art/item_stage_1.svg?raw";
import item2 from "./art/item_stage_2.svg?raw";
import item3 from "./art/item_stage_3.svg?raw";
import item4 from "./art/item_stage_4.svg?raw";
import bench0 from "./art/bench_active_stage_0.svg?raw";
import bench1 from "./art/bench_active_stage_1.svg?raw";
import bench2 from "./art/bench_active_stage_2.svg?raw";
import bench3 from "./art/bench_active_stage_3.svg?raw";
import benchEmpty from "./art/bench_empty.svg?raw";

const ITEMS: Record<ProjectStage, string> = { 0: item0, 1: item1, 2: item2, 3: item3, 4: item4 };
const BENCHES: Record<0 | 1 | 2 | 3, string> = { 0: bench0, 1: bench1, 2: bench2, 3: bench3 };

function scopeSvg(svg: string, suffix: string): string {
  return svg
    .replace(/url\(#([^)]+)\)/g, `url(#$1-${suffix})`)
    .replace(/href="#([^"]+)"/g, `href="#$1-${suffix}"`)
    .replace(/\bid="([^"]+)"/g, `id="$1-${suffix}"`);
}

function withNew(svg: string, stage: ProjectStage, growing: boolean): string {
  if (!growing || stage <= 0) return svg;
  return svg.replace(`class="ws-part ws-s${stage}"`, `class="ws-part ws-s${stage} is-new"`);
}

export function ItemArt({
  stage,
  suffix,
  growing = false,
  label,
}: {
  stage: ProjectStage;
  suffix: string;
  growing?: boolean;
  label?: string;
}) {
  const html = withNew(scopeSvg(ITEMS[stage], suffix), stage, growing);
  return <span className="ws-item-wrap" data-stage={stage} role="img" aria-label={label ?? `Стадия ${stage}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The bench shows at most stage 3. Stage 4 (the light) is the item on the shelf and in the ready moment. */
export function BenchArt({
  stage,
  growing,
  empty,
}: {
  stage: 0 | 1 | 2 | 3;
  growing: boolean;
  empty: boolean;
}) {
  const raw = empty ? benchEmpty : BENCHES[stage];
  const html = withNew(scopeSvg(raw, empty ? "empty" : `bench${stage}`), stage, growing && !empty);
  return (
    <div className={`ws-scene${growing && !empty ? " is-growing" : ""}`} data-display-stage={empty ? "empty" : stage} dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/** Plays the grow classes once when the drawn stage increases. Undo does not shrink the picture, so it does not play. */
export function useGrow(key: string, stage: number): boolean {
  const prev = useRef<{ key: string; stage: number } | null>(null);
  const [growing, setGrowing] = useState(false);
  useEffect(() => {
    const before = prev.current;
    prev.current = { key, stage };
    if (before && before.key === key && stage > before.stage) setGrowing(true);
    else setGrowing(false);
  }, [key, stage]);
  return growing;
}
