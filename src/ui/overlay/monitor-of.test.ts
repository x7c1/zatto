import { describe, expect, it } from 'vitest';
import { monitorOfFrame, monitorOfPoint } from './monitor-of.js';

const left = { x: 0, y: 0, width: 1920, height: 1200 };
const right = { x: 1920, y: 0, width: 2560, height: 1440 };
const monitors = [left, right];

describe('monitorOfFrame', () => {
  it('picks the monitor that holds the window', () => {
    expect(monitorOfFrame({ x: 100, y: 100, width: 800, height: 600 }, monitors)).toBe(0);
    expect(monitorOfFrame({ x: 2000, y: 100, width: 800, height: 600 }, monitors)).toBe(1);
  });

  it('gives a window spanning two monitors to the one it overlaps most', () => {
    expect(monitorOfFrame({ x: 1500, y: 0, width: 800, height: 600 }, monitors)).toBe(0);
    expect(monitorOfFrame({ x: 1600, y: 0, width: 800, height: 600 }, monitors)).toBe(1);
  });

  it('picks the first monitor on a tie', () => {
    expect(monitorOfFrame({ x: 1520, y: 0, width: 800, height: 600 }, monitors)).toBe(0);
  });

  it('returns null for a window on no monitor', () => {
    expect(monitorOfFrame({ x: -900, y: 0, width: 800, height: 600 }, monitors)).toBeNull();
    expect(monitorOfFrame({ x: 0, y: 0, width: 800, height: 600 }, [])).toBeNull();
  });
});

describe('monitorOfPoint', () => {
  it('puts the shared edge on the monitor it starts', () => {
    expect(monitorOfPoint({ x: 1919, y: 10 }, monitors)).toBe(0);
    expect(monitorOfPoint({ x: 1920, y: 10 }, monitors)).toBe(1);
  });

  it('returns null where no monitor is', () => {
    expect(monitorOfPoint({ x: 100, y: 1300 }, monitors)).toBeNull();
  });
});
