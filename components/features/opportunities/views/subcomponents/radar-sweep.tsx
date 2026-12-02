import type { CSSProperties } from "react";

/**
 * Faint radar sweep behind the Job Radar card grid — a nod to the page name.
 *
 * A set of concentric rings with a slow-rotating teal wedge, centred above the
 * cards and fading out at the edges via a radial mask. Non-interactive and
 * pushed behind content (`-z-10`); the parent sets `isolate` so this stays in
 * front of the page background but behind the cards. Rotation is frozen under
 * `prefers-reduced-motion` (see globals.css).
 */

const RING_COLOR = "hsl(177 60% 45% / 0.12)";

const dishStyle: CSSProperties = {
  // Soft circular vignette + concentric rings drawn with repeating gradient.
  backgroundImage: [
    "radial-gradient(circle, hsl(177 60% 50% / 0.06) 0%, transparent 60%)",
    `repeating-radial-gradient(circle, transparent 0 58px, ${RING_COLOR} 58px 59px)`,
  ].join(","),
  // Fade the whole dish out toward its edges so it never shows a hard circle.
  WebkitMaskImage: "radial-gradient(circle, #000 42%, transparent 72%)",
  maskImage: "radial-gradient(circle, #000 42%, transparent 72%)",
};

const sweepStyle: CSSProperties = {
  background:
    "conic-gradient(from 0deg, transparent 0deg, hsl(177 72% 50% / 0.18) 26deg, transparent 54deg)",
  WebkitMaskImage: "radial-gradient(circle, #000 20%, transparent 70%)",
  maskImage: "radial-gradient(circle, #000 20%, transparent 70%)",
};

/**
 * The field is clipped to the listing's height (letting it overflow would add
 * scroll room), so fade its top and bottom edges instead of cutting them hard.
 */
const fieldEdgeFade: CSSProperties = {
  WebkitMaskImage:
    "linear-gradient(to bottom, transparent 0, #000 14%, #000 58%, transparent 100%)",
  maskImage:
    "linear-gradient(to bottom, transparent 0, #000 14%, #000 58%, transparent 100%)",
};

export function RadarSweep() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      style={fieldEdgeFade}
    >
      {/* Square field centred horizontally, anchored over the card band. */}
      <div className="absolute left-1/2 top-[42%] aspect-square w-[min(150vw,1100px)] -translate-x-1/2 -translate-y-1/2">
        <div className="absolute inset-0 rounded-full" style={dishStyle} />
        <div
          className="mp-radar-sweep absolute inset-0 rounded-full"
          style={{ ...sweepStyle, animation: "mp-radar-rotate 9s linear infinite" }}
        />
      </div>
    </div>
  );
}
