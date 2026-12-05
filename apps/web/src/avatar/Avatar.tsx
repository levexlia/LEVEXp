import type { Accessory, AvatarConfig, Expression, HairStyle, Outfit } from "@levex/domain";
import { useEffect, useId, useState } from "react";
import { recolorMarkup, scopeMarkup, svgInner } from "./paint";

/**
 * The kit SVGs are large. They load the first time a portrait or the builder is shown,
 * not with the map. One shared promise: opening the builder after the profile does not fetch them again.
 */
interface AvatarKit {
  head: string;
  hairFront: Record<HairStyle, string>;
  hairBack: Partial<Record<HairStyle, string>>;
  outfit: Record<Outfit, string>;
  face: Record<Expression, string>;
  accessory: Record<Exclude<Accessory, "none">, string>;
}

let kitPromise: Promise<AvatarKit> | null = null;

function svgText(mod: { default: string }): string {
  return mod.default;
}

export function loadAvatarKit(): Promise<AvatarKit> {
  kitPromise ??= Promise.all([
    import("./kit/svg/head.svg?raw"),
    import("./kit/svg/hairF_long.svg?raw"),
    import("./kit/svg/hairF_bob.svg?raw"),
    import("./kit/svg/hairF_curly.svg?raw"),
    import("./kit/svg/hairF_ponytail.svg?raw"),
    import("./kit/svg/hairF_buns.svg?raw"),
    import("./kit/svg/hairF_short.svg?raw"),
    import("./kit/svg/hairB_long.svg?raw"),
    import("./kit/svg/hairB_bob.svg?raw"),
    import("./kit/svg/hairB_curly.svg?raw"),
    import("./kit/svg/body_hoodie.svg?raw"),
    import("./kit/svg/body_cyan_jacket.svg?raw"),
    import("./kit/svg/body_tshirt_shorts.svg?raw"),
    import("./kit/svg/body_tracksuit.svg?raw"),
    import("./kit/svg/face_happy.svg?raw"),
    import("./kit/svg/face_proud.svg?raw"),
    import("./kit/svg/face_sleepy.svg?raw"),
    import("./kit/svg/face_surprised.svg?raw"),
    import("./kit/svg/acc_glasses.svg?raw"),
    import("./kit/svg/acc_headphones.svg?raw"),
    import("./kit/svg/acc_clip.svg?raw"),
  ]).then(([
    head, hairLong, hairBob, hairCurly, hairPonytail, hairBuns, hairShort,
    hairBackLong, hairBackBob, hairBackCurly,
    bodyHoodie, bodyCyan, bodyTee, bodyTrack,
    faceHappy, faceProud, faceSleepy, faceSurprised,
    accGlasses, accHeadphones, accClip,
  ]) => ({
    head: svgText(head),
    hairFront: {
      hair_long: svgText(hairLong),
      hair_bob: svgText(hairBob),
      hair_curly: svgText(hairCurly),
      hair_ponytail: svgText(hairPonytail),
      hair_buns: svgText(hairBuns),
      hair_short: svgText(hairShort),
    },
    hairBack: {
      hair_long: svgText(hairBackLong),
      hair_bob: svgText(hairBackBob),
      hair_curly: svgText(hairBackCurly),
    },
    outfit: {
      outfit_hoodie: svgText(bodyHoodie),
      outfit_cyan_jacket: svgText(bodyCyan),
      outfit_tshirt_shorts: svgText(bodyTee),
      outfit_tracksuit: svgText(bodyTrack),
    },
    face: {
      happy: svgText(faceHappy),
      proud: svgText(faceProud),
      sleepy: svgText(faceSleepy),
      surprised: svgText(faceSurprised),
    },
    accessory: {
      acc_glasses: svgText(accGlasses),
      acc_headphones: svgText(accHeadphones),
      acc_clip: svgText(accClip),
    },
  }));
  return kitPromise;
}

/** Head, hair, and the top of the outfit. Full figure is `0 0 864 1152`. */
export const HEAD_VIEWBOX = "168 8 528 560";

/** Profile «Портрет» (scene19): shoulders up, filled into the hex from the top (work/build19.py avatar()). */
export const PORTRAIT_VIEWBOX = "190 40 484 500";

/** Two tones of the palette (scene19 duotone): grey → table into navy / violet / pale cyan. */
const DUO_MATRIX = ".33 .5 .17 0 0  .33 .5 .17 0 0  .33 .5 .17 0 0  0 0 0 1 0";
const DUO_R = ".04 .30 .62 .80 .93";
const DUO_G = ".09 .20 .45 .80 .97";
const DUO_B = ".25 .55 .95 1 1";

interface Layer {
  id: string;
  z: number;
  svg: string;
}

function layersFor(kit: AvatarKit, config: AvatarConfig, expression: Expression): Layer[] {
  const layers: Layer[] = [];
  const back = kit.hairBack[config.hairStyle];
  if (back) layers.push({ id: "hair_back", z: 10, svg: back });
  layers.push({ id: "body", z: 20, svg: kit.outfit[config.outfit] });
  layers.push({ id: "head", z: 30, svg: kit.head });
  layers.push({ id: "face", z: 40, svg: kit.face[expression] });
  layers.push({ id: "hair_front", z: 50, svg: kit.hairFront[config.hairStyle] });
  if (config.accessory !== "none") {
    layers.push({ id: "accessory", z: 60, svg: kit.accessory[config.accessory] });
  }
  return layers.sort((a, b) => a.z - b.z);
}

export function Avatar({
  config,
  cheer = false,
  crop = "body",
  idle = true,
  tone = "full",
  title,
  decorative = false,
}: {
  config: AvatarConfig;
  cheer?: boolean;
  crop?: "body" | "head" | "portrait";
  /** "duo": the scene19 two-tone filter (profile portrait). */
  tone?: "full" | "duo";
  idle?: boolean;
  title?: string;
  decorative?: boolean;
}) {
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [kit, setKit] = useState<AvatarKit | null>(null);
  useEffect(() => {
    let live = true;
    loadAvatarKit().then((loaded) => {
      if (live) setKit(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  const expression: Expression = cheer ? "happy" : config.expression;
  const layers = kit ? layersFor(kit, config, expression) : [];
  const className = ["hero", idle ? "idle" : "", cheer ? "cheer" : ""].filter(Boolean).join(" ");
  return (
    <svg
      id={prefix}
      className={className}
      viewBox={crop === "head" ? HEAD_VIEWBOX : crop === "portrait" ? PORTRAIT_VIEWBOX : "0 0 864 1152"}
      preserveAspectRatio={crop === "portrait" ? "xMidYMin slice" : undefined}
      data-tone={tone}
      role={decorative ? "presentation" : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : title ?? "Персонаж"}
      aria-busy={decorative || kit ? undefined : true}
    >
      {tone === "duo" ? (
        <defs>
          <filter id={`${prefix}-duo`} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={DUO_MATRIX} />
            <feComponentTransfer>
              <feFuncR type="table" tableValues={DUO_R} />
              <feFuncG type="table" tableValues={DUO_G} />
              <feFuncB type="table" tableValues={DUO_B} />
            </feComponentTransfer>
          </filter>
        </defs>
      ) : null}
      <g filter={tone === "duo" ? `url(#${prefix}-duo)` : undefined}>
        {layers.map((layer) => (
          <g
            key={layer.id}
            data-layer={layer.id}
            dangerouslySetInnerHTML={{
              __html: scopeMarkup(
                recolorMarkup(svgInner(layer.svg), config.skinTone, config.hairColor),
                `${prefix}-${layer.id}-`,
              ),
            }}
          />
        ))}
      </g>
    </svg>
  );
}
