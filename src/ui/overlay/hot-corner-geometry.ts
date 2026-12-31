/**
 * Pure geometry for the hot-corner trigger: which corners of which monitors
 * get a reactive square, and where it sits. Kept free of GNOME Shell imports so it can
 * be unit-tested.
 */

import type { Rect } from './depth-layout.js';

/** A corner of a monitor that can host a hot-corner trigger. */
export type HotCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * Rect of the `size` x `size` trigger square anchored at `corner` of
 * `monitor`, in stage coordinates.
 */
export function hotCornerRect(corner: HotCorner, monitor: Rect, size: number): Rect {
  const left = monitor.x;
  const right = monitor.x + monitor.width - size;
  const top = monitor.y;
  const bottom = monitor.y + monitor.height - size;
  switch (corner) {
    case 'top-left':
      return { x: left, y: top, width: size, height: size };
    case 'top-right':
      return { x: right, y: top, width: size, height: size };
    case 'bottom-left':
      return { x: left, y: bottom, width: size, height: size };
    case 'bottom-right':
      return { x: right, y: bottom, width: size, height: size };
  }
}

/** One trigger square: `corner` of the monitor at `monitorIndex`. */
export interface HotCornerPlacement {
  readonly monitorIndex: number;
  readonly corner: HotCorner;
  readonly rect: Rect;
}

/**
 * The trigger squares for `corners` on every one of `monitors` (stage
 * coordinates). A corner is left out where another monitor continues past
 * it, sideways or vertically: the pointer does not stop there, so it is hard
 * to hit on purpose and easy to cross by accident on the way to the other
 * monitor.
 */
export function placeHotCorners(
  corners: readonly HotCorner[],
  monitors: readonly Rect[],
  size: number
): HotCornerPlacement[] {
  return monitors.flatMap((monitor, monitorIndex) =>
    corners
      .filter((corner) => !leadsToAnotherMonitor(corner, monitor, monitors))
      .map((corner) => ({ monitorIndex, corner, rect: hotCornerRect(corner, monitor, size) }))
  );
}

/** Whether a monitor covers the pixel beside, above or below `corner`'s outermost pixel. */
function leadsToAnotherMonitor(
  corner: HotCorner,
  monitor: Rect,
  monitors: readonly Rect[]
): boolean {
  const { x, y } = hotCornerRect(corner, monitor, 1);
  const outwardX = corner.endsWith('left') ? x - 1 : x + 1;
  const outwardY = corner.startsWith('top') ? y - 1 : y + 1;
  return monitors.some((other) => covers(other, outwardX, y) || covers(other, x, outwardY));
}

function covers(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}
