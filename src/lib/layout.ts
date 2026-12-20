/** Side-panel layout rules, kept pure so they can be tested.
 *
 * The text editor always keeps at least `minCenter` pixels. What is left is
 * shared between the two side panels, each limited to its own wanted width.
 * A collapsed panel costs only its strip; a hidden one costs nothing. */
export type PanelStateLite = "expanded" | "collapsed" | "hidden";
export type WidthPreset = "narrow" | "normal" | "wide";

/** Below this viewport width only one side panel starts expanded. */
export const NARROW_VIEWPORT = 1100;
export const PANEL_STRIP = 44;
/** Page padding, gaps and the two drag handles around the three columns. */
export const PANEL_CHROME = 72;
const FLOOR = 160;

type Side = { state: PanelStateLite; width: number };

export function panelMaxWidths(viewport: number, minCenter: number, a: Side, b: Side): { a: number; b: number } {
  const avail = Math.max(0, viewport - minCenter - PANEL_CHROME);
  const footprint = (other: Side) =>
    other.state === "expanded" ? Math.min(other.width, avail / 2) : other.state === "collapsed" ? PANEL_STRIP : 0;
  return {
    a: Math.max(FLOOR, Math.floor(avail - footprint(b))),
    b: Math.max(FLOOR, Math.floor(avail - footprint(a))),
  };
}

const NARROW = 260;
const NORMAL = 340;
export function presetWidth(preset: WidthPreset, viewport: number, max = 640): number {
  if (preset === "narrow") return NARROW;
  if (preset === "normal") return NORMAL;
  return Math.min(max, Math.max(420, Math.round(viewport * 0.45)));
}

/** The preset a width is closest to — what the width menu shows as active. */
export function presetOf(width: number, viewport: number): WidthPreset {
  const all: WidthPreset[] = ["narrow", "normal", "wide"];
  return all.reduce((best, p) =>
    Math.abs(presetWidth(p, viewport) - width) < Math.abs(presetWidth(best, viewport) - width) ? p : best
  );
}
