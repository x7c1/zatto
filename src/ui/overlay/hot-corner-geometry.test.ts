import { describe, expect, it } from 'vitest';
import { type HotCorner, hotCornerRect, placeHotCorners } from './hot-corner-geometry.js';

const monitor = { x: 1920, y: 0, width: 2560, height: 1440 };
const size = 5;

describe('hotCornerRect', () => {
  it('anchors bottom-left at the monitor origin x and bottom edge', () => {
    expect(hotCornerRect('bottom-left', monitor, size)).toEqual({
      x: 1920,
      y: 1440 - size,
      width: size,
      height: size,
    });
  });

  it('anchors bottom-right at the right and bottom edges', () => {
    expect(hotCornerRect('bottom-right', monitor, size)).toEqual({
      x: 1920 + 2560 - size,
      y: 1440 - size,
      width: size,
      height: size,
    });
  });

  it('anchors the top corners at the monitor top edge', () => {
    const offset = { x: 100, y: 50, width: 800, height: 600 };
    expect(hotCornerRect('top-left', offset, size)).toEqual({ x: 100, y: 50, width: 5, height: 5 });
    expect(hotCornerRect('top-right', offset, size)).toEqual({
      x: 100 + 800 - size,
      y: 50,
      width: 5,
      height: 5,
    });
  });
});

describe('placeHotCorners', () => {
  const ALL: readonly HotCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const placed = (corners: readonly HotCorner[], monitors: Parameters<typeof placeHotCorners>[1]) =>
    placeHotCorners(corners, monitors, size).map((p) => `${p.monitorIndex}:${p.corner}`);

  it('places every configured corner of a single monitor', () => {
    expect(placed(ALL, [monitor])).toEqual([
      '0:top-left',
      '0:top-right',
      '0:bottom-left',
      '0:bottom-right',
    ]);
    expect(placed(['bottom-left'], [monitor])).toEqual(['0:bottom-left']);
  });

  it('anchors each square on its own monitor', () => {
    const laptop = { x: 0, y: 0, width: 1920, height: 1200 };
    const [first, second] = placeHotCorners(['bottom-left'], [laptop, monitor], size);
    expect(first.rect).toEqual(hotCornerRect('bottom-left', laptop, size));
    expect(second.rect).toEqual(hotCornerRect('bottom-left', monitor, size));
  });

  it('leaves out corners that lead to a taller monitor beside it', () => {
    // Top edges aligned; the monitor on the right reaches further down, so
    // its bottom-left corner still stops the pointer.
    const laptop = { x: 0, y: 0, width: 1920, height: 1200 };
    expect(placed(ALL, [laptop, monitor])).toEqual([
      '0:top-left',
      '0:bottom-left',
      '1:top-right',
      '1:bottom-left',
      '1:bottom-right',
    ]);
  });

  it('leaves out corners that lead to a monitor above or below', () => {
    const upper = { x: 0, y: 0, width: 1920, height: 1080 };
    const lower = { x: 0, y: 1080, width: 1920, height: 1080 };
    expect(placed(ALL, [upper, lower])).toEqual([
      '0:top-left',
      '0:top-right',
      '1:bottom-left',
      '1:bottom-right',
    ]);
  });

  it('keeps corners of monitors that touch only diagonally', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const b = { x: 100, y: 100, width: 100, height: 100 };
    expect(placed(ALL, [a, b])).toHaveLength(8);
  });

  it('places nothing without monitors or without corners', () => {
    expect(placed(ALL, [])).toEqual([]);
    expect(placed([], [monitor])).toEqual([]);
  });
});
