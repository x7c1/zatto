/**
 * Pure choice of the monitor a window belongs to in the depth view. Each
 * monitor draws its own windows (see `gnome-window-mirror.ts`), so a window
 * that spans several has to be given to one of them.
 *
 * No `gi://` imports: this module is unit-tested under vitest.
 */

import type { Point } from './depth-cycle.js';
import type { Rect } from './depth-layout.js';

/**
 * The index of the monitor that `frame` overlaps most, the first of them on
 * a tie, or `null` when it overlaps none. All rects are in stage coordinates.
 */
export function monitorOfFrame(frame: Rect, monitors: readonly Rect[]): number | null {
  let best: number | null = null;
  let bestArea = 0;
  monitors.forEach((monitor, index) => {
    const area = overlapArea(frame, monitor);
    if (area > bestArea) {
      best = index;
      bestArea = area;
    }
  });
  return best;
}

/** The index of the monitor `point` lies on, or `null` when it is on none. */
export function monitorOfPoint(point: Point, monitors: readonly Rect[]): number | null {
  const found = monitors.findIndex(
    ({ x, y, width, height }) =>
      point.x >= x && point.x < x + width && point.y >= y && point.y < y + height
  );
  return found === -1 ? null : found;
}

function overlapArea(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}
