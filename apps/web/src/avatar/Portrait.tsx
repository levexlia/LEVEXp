import type { AvatarConfig } from "@levex/domain";
import { useId } from "react";
import { Avatar } from "./Avatar";

/** Hex in a 100×104 box (scene19 work/build19.py HEX). */
const HEX_POINTS = "50,2 95,27 95,77 50,102 5,77 5,27";

/**
 * Profile «Портрет» (scene19, decision of Игрок 01.12): the same character from the builder, shoulders up,
 * cut by a hexagon, in two tones of the palette, a 1.6px violet→cyan hex frame, no glow.
 * 96px on the phone, 140px from 1024px (theme/levex-pro.css). There is no view switcher.
 */
export function Portrait({ config, cheer = false, title }: { config: AvatarConfig; cheer?: boolean; title: string }) {
  const id = `${useId().replace(/[^a-zA-Z0-9_-]/g, "")}-hexframe`;
  return (
    <div className="profile-avatar portrait" data-portrait="duo">
      <div className="portrait__clip">
        <Avatar config={config} cheer={cheer} crop="portrait" tone="duo" idle={false} title={title} />
      </div>
      <svg className="portrait__frame" viewBox="0 0 100 104" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#b47bff" />
            <stop offset="1" stopColor="#22e1ff" />
          </linearGradient>
        </defs>
        <polygon points={HEX_POINTS} fill="none" stroke={`url(#${id})`} strokeWidth="1.6" />
      </svg>
    </div>
  );
}
