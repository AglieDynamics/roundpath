"use client";

import { useState } from "react";
import { initials } from "@/lib/directory/types";
import s from "./site.module.css";

type Size = "small" | "default" | "large";
type LoadState = "loading" | "loaded" | "failed";

const SIZE_CLASS: Record<Size, string> = { small: s.avatarSmall, default: s.avatar, large: s.avatarLarge };

/** Favicons under 4px wide are placeholders some hosts serve instead of a 404. */
const MIN_ICON_WIDTH = 4;

/**
 * The firm's favicon over its initials. The initials stay visible until the icon loads and
 * whenever it fails or turns out to be a blank placeholder.
 */
export function InvestorAvatar({ name, faviconUrl, size = "default" }: { name: string; faviconUrl: string | null; size?: Size }) {
  const [state, setState] = useState<LoadState>("loading");
  const settle = (img: HTMLImageElement) => setState(img.naturalWidth >= MIN_ICON_WIDTH ? "loaded" : "failed");

  return (
    <span className={SIZE_CLASS[size]} aria-hidden="true">
      {initials(name)}
      {faviconUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- thousands of third-party favicon hosts can't go through the image optimizer
        <img
          src={faviconUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          data-state={state}
          // An icon that finished before hydration fires no load event; settle it on mount.
          ref={(img) => {
            if (img?.complete && state === "loading") settle(img);
          }}
          onLoad={(e) => settle(e.currentTarget)}
          onError={() => setState("failed")}
        />
      ) : null}
    </span>
  );
}
