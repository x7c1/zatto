import { describe, expect, it } from 'vitest';
import { SwipeStepper } from './swipe-stepper.js';

const tuning = { firstStepTravel: 1, nextStepTravel: 4, minStepIntervalMs: 120 };

/** Spread `total` travel evenly over `ms`, an event every 10 ms, and count the steps. */
function swipe(stepper: SwipeStepper, total: number, ms: number, startMs = 0): number {
  const events = Math.max(1, Math.round(ms / 10));
  let steps = 0;
  for (let i = 1; i <= events; i++) {
    if (stepper.push(total / events, startMs + i * 10) !== null) {
      steps++;
    }
  }
  stepper.finish();
  return steps;
}

describe('SwipeStepper', () => {
  it('steps once the first short travel is reached', () => {
    const stepper = new SwipeStepper(tuning);

    expect(stepper.push(0.6, 0)).toBeNull();
    expect(stepper.push(0.6, 10)).toBe('down');
  });

  it('maps a negative delta to up', () => {
    expect(new SwipeStepper(tuning).push(-1, 0)).toBe('up');
  });

  it('needs the longer travel for each further step', () => {
    const stepper = new SwipeStepper(tuning);
    expect(stepper.push(1, 0)).toBe('down');

    expect(stepper.push(3.9, 200)).toBeNull();
    expect(stepper.push(0.1, 210)).toBe('down');
  });

  it('drops the travel within the minimum interval', () => {
    const stepper = new SwipeStepper(tuning);
    expect(stepper.push(1, 0)).toBe('down');

    expect(stepper.push(50, 119)).toBeNull();
    expect(stepper.push(3, 120)).toBeNull();
    expect(stepper.push(1, 130)).toBe('down');
  });

  it('keeps swipes as measured on a real touchpad to a step or two', () => {
    expect(swipe(new SwipeStepper(tuning), 2.6, 30)).toBe(1);
    expect(swipe(new SwipeStepper(tuning), 16, 90)).toBe(1);
    expect(swipe(new SwipeStepper(tuning), 31, 170)).toBe(2);
    expect(swipe(new SwipeStepper(tuning), 8.6, 1070)).toBe(2);
  });

  it('gives a new gesture the short first travel again', () => {
    const stepper = new SwipeStepper(tuning);
    expect(swipe(stepper, 2, 50)).toBe(1);
    expect(swipe(stepper, 2, 50, 300)).toBe(1);
  });

  it('answers a reversal after the short travel, but not within the interval', () => {
    const stepper = new SwipeStepper(tuning);
    expect(stepper.push(1, 0)).toBe('down');

    expect(stepper.push(-1, 50)).toBeNull();
    expect(stepper.push(-1, 150)).toBe('up');
  });

  it('drops a fraction left over from the previous gesture', () => {
    const stepper = new SwipeStepper(tuning);
    expect(stepper.push(0.9, 0)).toBeNull();

    stepper.finish();

    expect(stepper.push(0.5, 500)).toBeNull();
  });

  it('keeps stepping when the event time wraps around', () => {
    const stepper = new SwipeStepper(tuning);
    expect(stepper.push(1, 4_294_967_290)).toBe('down');
    stepper.finish();

    expect(stepper.push(1, 5)).toBe('down');
  });

  it('ignores zero and non-finite deltas', () => {
    const stepper = new SwipeStepper(tuning);

    expect(stepper.push(0, 0)).toBeNull();
    expect(stepper.push(Number.NaN, 0)).toBeNull();
    expect(stepper.push(1, 0)).toBe('down');
  });
});
