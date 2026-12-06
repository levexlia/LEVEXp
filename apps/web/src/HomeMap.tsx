import { MAP_NODES, mapNodeStates, type MapNodeId, type MapNodeState } from "@levex/domain";
import type { ReactNode } from "react";
import type { Goal } from "./api";
import { useBlockLocale } from "./i18n/blockLocale";
import { useI18n } from "./i18n/useI18n";
import { placeIconUrl } from "./map/placeIcons";
import scene14Domes from "./map/scene14_domes.json";
import { BADGE_ART_RADIUS, BADGE_FILE, BADGE_RADIUS, MAP_SVG, MAP_VIEW, SCENE_SIZE, SPOTS, toViewPercent, type Spot } from "./map/spots";
import { artSrc } from "./theme/motion";

/** scene14 badges are drawn in a 48 box centred on 24,24; the hex fills about 0.833 of it. */
const BADGE_FILL = 0.833;

/** «Центр LEVEX» / «מרכז LEVEX»: the Latin word stays left-to-right. */
export function PlaceWords({ id }: { id: MapNodeId }): ReactNode {
  const { t } = useBlockLocale();
  const text = t.places[id];
  const split = text.split("LEVEX");
  if (split.length === 1) return text;
  return <>{split[0]}<bdi dir="ltr">LEVEX</bdi>{split[1]}</>;
}


export function mapStates(level: number, goals: readonly Goal[]): Map<MapNodeId, MapNodeState> {
  const doneSpheres = goals.filter((goal) => goal.status === "done" && goal.sphere).map((goal) => goal.sphere as string);
  return new Map(mapNodeStates({ level, doneSpheres }).map((node) => [node.id, node.state]));
}

export function HomeMap({
  states,
  reducedMotion,
  onOpen,
  benchActive = false,
}: {
  states: Map<MapNodeId, MapNodeState>;
  reducedMotion: boolean;
  onOpen: (id: MapNodeId) => void;
  /** Active project on the bench: the workshop dome uses the bench badge. */
  benchActive?: boolean;
}) {
  const { t } = useI18n();
  const state = (id: MapNodeId): MapNodeState => states.get(id) ?? "locked";
  const placeName = (id: MapNodeId) => t.places[id];
  return (
    <div className="map-stage">
      <svg
        className="district"
        viewBox={`${MAP_VIEW.x} ${MAP_VIEW.y} ${MAP_VIEW.w} ${MAP_VIEW.h}`}
        role="group"
        aria-label={t.map.group.replace("{names}", MAP_NODES.map((node) => placeName(node.id)).join(", "))}
      >
        <image href={MAP_SVG} x="0" y="0" width={SCENE_SIZE.w} height={SCENE_SIZE.h} pointerEvents="none" aria-hidden="true" />
        {SPOTS.map((spot) => (
          <Dome key={spot.id} spot={spot} state={state(spot.id)} reducedMotion={reducedMotion} />
        ))}
        {SPOTS.map((spot) => (
          <SpotBadge key={spot.id} spot={spot} state={state(spot.id)} reducedMotion={reducedMotion} benchActive={benchActive && spot.id === "workshop"} onTap={() => onOpen(spot.id)} />
        ))}
      </svg>
      {SPOTS.map((spot) => (
        <SpotChip key={spot.id} spot={spot} state={state(spot.id)} reducedMotion={reducedMotion} onTap={() => onOpen(spot.id)} />
      ))}
    </div>
  );
}

function Dome({ spot, state, reducedMotion }: { spot: Spot; state: MapNodeState; reducedMotion: boolean }) {
  // One self-contained SVG per place and state, boxed in scene (720×1280) units.
  const [x, y, w, h] = scene14Domes.domes[spot.id].scene720;
  return (
    <image
      className={state === "current" ? "dome is-current" : "dome"}
      style={state === "current" ? { ["--place" as string]: `var(--lx-place-${spot.id})` } : undefined}
      href={artSrc(`/art/scene14/domes/${spot.id}_${state}.svg`, reducedMotion)}
      x={x}
      y={y}
      width={w}
      height={h}
      pointerEvents="none"
    />
  );
}

function SpotBadge({ spot, state, reducedMotion, benchActive, onTap }: { spot: Spot; state: MapNodeState; reducedMotion: boolean; benchActive?: boolean; onTap: () => void }) {
  const { t } = useI18n();
  const [x, y] = spot.badge;
  const size = (BADGE_ART_RADIUS * 2) / BADGE_FILL;
  return (
    <g
      className={`map-node ${state}`}
      data-node={spot.id}
      data-state={state}
      role="button"
      tabIndex={0}
      aria-label={`${t.places[spot.id]}: ${t.map.states[state]}`}
      onClick={onTap}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onTap();
        }
      }}
    >
      <image href={benchActive && state !== "locked" ? "/art/scene22/map_badge_bench_item.svg" : artSrc(BADGE_FILE[state], reducedMotion)} x={x - size / 2} y={y - size / 2} width={size} height={size} />
      <circle cx={x} cy={y} r={BADGE_RADIUS} fill="#fff" opacity="0" />
      {/* Keyboard focus: a two-tone ring (dark inside, light outside) shown only on :focus-visible — an outline,
          never a glow (the place glow belongs to the current dome only). Strokes keep their pixel width. */}
      <circle className="map-node__ring map-node__ring--halo" cx={x} cy={y} r={BADGE_ART_RADIUS + 4} vectorEffect="non-scaling-stroke" aria-hidden="true" />
      <circle className="map-node__ring map-node__ring--line" cx={x} cy={y} r={BADGE_ART_RADIUS + 4} vectorEffect="non-scaling-stroke" aria-hidden="true" />
    </g>
  );
}

function SpotChip({ spot, state, reducedMotion, onTap }: { spot: Spot; state: MapNodeState; reducedMotion: boolean; onTap: () => void }) {
  const [x, y] = spot.badge;
  const locked = state === "locked";
  const edge = BADGE_ART_RADIUS + 8;
  const anchorX = spot.side === "left" ? x - edge : spot.side === "right" ? x + edge : x;
  const at = toViewPercent([anchorX, y + BADGE_ART_RADIUS + 34]);
  return (
    <button
      type="button"
      className={`lx-chip spot-chip ${spot.side}${locked ? " is-locked" : ""}`}
      style={{ left: at.left, top: at.top, ["--place" as string]: `var(--lx-place-${spot.id})` }}
      onClick={onTap}
      tabIndex={-1}
      aria-hidden="true"
    >
      <span className="lx-chip__in">
        <img src={artSrc(placeIconUrl(spot.id, locked), reducedMotion)} width={22} height={22} alt="" />
        <PlaceWords id={spot.id} />
      </span>
    </button>
  );
}

export function missionsFor(nodeId: MapNodeId, goals: Goal[]): Goal[] {
  const node = MAP_NODES.find((item) => item.id === nodeId);
  if (!node) return [];
  return goals.filter((goal) => goal.sphere === node.sphere);
}
