export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const GAP = 16;
const MIN_W = 360;
const MIN_H = 200;

// When the viewport is smaller than the minimum, the viewport wins.
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export type Dock = "bottom" | "right";

const DOCK_SIZE: Record<Dock, number> = { bottom: 360, right: 480 };

/** The window along the bottom or right of the viewport, inset by the gap. `size` is its height or width. */
export function dockRect(dock: Dock, size = DOCK_SIZE[dock]): Rect {
  if (dock === "bottom") {
    const h = clamp(size, Math.min(MIN_H, innerHeight - 2 * GAP), innerHeight - 2 * GAP);
    return { x: GAP, y: innerHeight - GAP - h, w: innerWidth - 2 * GAP, h };
  }
  const w = clamp(size, Math.min(MIN_W, innerWidth - 2 * GAP), innerWidth - 2 * GAP);
  return { x: innerWidth - GAP - w, y: GAP, w, h: innerHeight - 2 * GAP };
}

/** The side a window is docked to, if it spans that whole side of the viewport. */
export function dockOf(rect: Rect): Dock | null {
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  if (near(rect.x, GAP) && near(rect.w, innerWidth - 2 * GAP) && near(rect.y + rect.h, innerHeight - GAP)) return "bottom";
  if (near(rect.y, GAP) && near(rect.h, innerHeight - 2 * GAP) && near(rect.x + rect.w, innerWidth - GAP)) return "right";
  return null;
}

/** The dock's size along its short axis: a bottom dock's height, a right dock's width. */
export const dockSize = (dock: Dock, rect: Rect) => (dock === "bottom" ? rect.h : rect.w);

/** Pulls a window back inside the viewport, e.g. after the viewport shrinks. */
export function fit(rect: Rect): Rect {
  const w = clamp(rect.w, Math.min(MIN_W, innerWidth - 2 * GAP), innerWidth - 2 * GAP);
  const h = clamp(rect.h, Math.min(MIN_H, innerHeight - 2 * GAP), innerHeight - 2 * GAP);
  return { x: clamp(rect.x, GAP, innerWidth - GAP - w), y: clamp(rect.y, GAP, innerHeight - GAP - h), w, h };
}

/** Drags the named edges by (dx, dy); the opposite edges stay put. */
export function resized(start: Rect, edge: Edge, dx: number, dy: number): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (edge.includes("w")) left = clamp(left + dx, GAP, right - MIN_W);
  if (edge.includes("e")) right = clamp(right + dx, left + MIN_W, innerWidth - GAP);
  if (edge.includes("n")) top = clamp(top + dy, GAP, bottom - MIN_H);
  if (edge.includes("s")) bottom = clamp(bottom + dy, top + MIN_H, innerHeight - GAP);
  return { x: left, y: top, w: right - left, h: bottom - top };
}
