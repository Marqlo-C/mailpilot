import type { CSSProperties } from "react";

/**
 * Ambient aurora field behind the whole app shell.
 *
 * Fixed, non-interactive layer sitting above the body's static gradient but
 * behind all content (`-z-10`). Three blurred blobs in brand teal + warm
 * orange drift on independent cadences; motion is frozen under
 * `prefers-reduced-motion` via the `.mp-aurora-blob` rule in globals.css.
 */

type Blob = {
  /** Soft radial fill. */
  background: string;
  /** Box geometry as inset-driven position + size. */
  style: CSSProperties;
  anim: "mp-aurora-drift-a" | "mp-aurora-drift-b" | "mp-aurora-drift-c";
  durationMs: number;
  delayMs: number;
};

const BLOBS: Blob[] = [
  {
    // Teal — anchored lower-left, echoing the body gradient's teal corner.
    background:
      "radial-gradient(circle at 50% 50%, hsl(177 74% 55% / 0.30), transparent 68%)",
    style: { left: "-8%", top: "38%", width: "46vw", height: "46vw" },
    anim: "mp-aurora-drift-a",
    durationMs: 32000,
    delayMs: 0,
  },
  {
    // Warm orange — upper-right, the second accent (from the login notice hue).
    background:
      "radial-gradient(circle at 50% 50%, hsl(24 92% 62% / 0.20), transparent 70%)",
    style: { right: "-6%", top: "-10%", width: "40vw", height: "40vw" },
    anim: "mp-aurora-drift-b",
    durationMs: 38000,
    delayMs: 2400,
  },
  {
    // Soft violet — centre depth, bridging teal and orange.
    background:
      "radial-gradient(circle at 50% 50%, hsl(268 70% 64% / 0.16), transparent 72%)",
    style: { left: "34%", top: "8%", width: "38vw", height: "38vw" },
    anim: "mp-aurora-drift-c",
    durationMs: 44000,
    delayMs: 1200,
  },
];

export function AuroraBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      {BLOBS.map((blob, i) => (
        <div
          key={i}
          className="mp-aurora-blob"
          style={
            {
              ...blob.style,
              background: blob.background,
              "--mp-aurora-anim": blob.anim,
              "--mp-aurora-dur": `${blob.durationMs}ms`,
              "--mp-aurora-delay": `${blob.delayMs}ms`,
            } as CSSProperties
          }
        />
      ))}
      <div className="mp-aurora-mesh" />
    </div>
  );
}
