/**
 * Canonical card surface — the one calm, flat card language for the whole app.
 *
 * Codifies the recipe the OpportunityCard and the draft dialog already use
 * (rounded-2xl, hairline border, soft layered shadow with a subtle top inset
 * highlight) so every surface shares it instead of hand-rolling its own.
 *
 * Deliberately NO backdrop-blur, NO hover-translate, NO glow blobs — flat,
 * Material-style, consistent. Pull effect-heavy surfaces (Console) down to this.
 *
 * Tailwind needs full class literals here (do not interpolate) for scanning.
 */

/**
 * Soft elevation + top specular highlight, light and dark.
 * Exported for surfaces that keep their own edge (e.g. a ring) but want the
 * same depth — use this instead of re-typing the shadow literal.
 */
export const SURFACE_CARD_ELEVATION =
  "shadow-[0_2px_8px_rgba(0,0,0,0.04),inset_0_1px_0_0_rgba(255,255,255,0.6)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.25),inset_0_1px_0_0_rgba(255,255,255,0.06)]";

/** Base surface: static card chrome (containers that don't respond to hover). */
export const SURFACE_CARD_CLASSNAME = [
  "rounded-2xl border border-border/80 bg-card text-card-foreground",
  SURFACE_CARD_ELEVATION,
].join(" ");

/** Interactive surface: adds a quiet hover lift (links / clickable cards). */
export const SURFACE_CARD_INTERACTIVE_CLASSNAME = [
  SURFACE_CARD_CLASSNAME,
  "transition-[border-color,box-shadow] duration-200 ease-apple-snappy hover:border-border hover:shadow-xl",
].join(" ");
