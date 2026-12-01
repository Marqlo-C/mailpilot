/**
 * Single source of truth for the light rail / pill surface tokens
 * (`--tab-rail-light` + `--tab-rail-light-highlight`).
 *
 * Shared across:
 * - Light segmented tab rails (`SegmentedTabs`)
 * - Draft toolbar unified button clusters (`ToolbarToolCluster`)
 * - Floating resume line toolbar (`ResumeLineFloatToolbar`)
 * - Info & metric pills (`MetaChip`)
 *
 * Keep literal Tailwind classes under `components/` for content scanning.
 */
export const LIGHT_RAIL_SURFACE_BG_CLASSNAME =
  "bg-[hsl(var(--tab-rail-light))]";

export const LIGHT_RAIL_SURFACE_HIGHLIGHT_BG_CLASSNAME =
  "bg-[hsl(var(--tab-rail-light-highlight))]";
