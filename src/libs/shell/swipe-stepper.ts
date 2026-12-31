/**
 * Turns a touchpad's scroll deltas into steps that a hand can control.
 *
 * Counting one step per unit of travel, as `scroll-stepper.ts` does for a
 * wheel, runs away on a touchpad: a small swipe travels 2 or 3 units and a
 * fast one 30, so no single factor suits both. Steps are limited by time as
 * well as by travel:
 *
 *   - the first step of a gesture comes after a short travel, so a small
 *     swipe answers at once;
 *   - each further step needs a longer travel, so it takes a deliberate drag;
 *   - no step comes within a minimum interval of the previous one, and the
 *     travel meanwhile is dropped rather than saved up. This bounds the pace
 *     whatever deltas a touchpad reports for the same finger movement.
 *
 * Turning the other way starts over with the short travel, still subject to
 * the interval.
 *
 * No `gi://` imports: this module is unit-tested under vitest.
 */

import type { ScrollStepDirection } from './scroll-stepper.js';

export interface SwipeTuning {
  /** Travel for a gesture's first step, in scroll delta units (about 10 px each). */
  readonly firstStepTravel: number;
  /** Travel for each further step of the same gesture, in the same units. */
  readonly nextStepTravel: number;
  /** Least time between two steps, in ms. */
  readonly minStepIntervalMs: number;
}

export const SWIPE_TUNING: SwipeTuning = {
  firstStepTravel: 1,
  nextStepTravel: 4,
  minStepIntervalMs: 120,
};

export class SwipeStepper {
  private travel = 0;
  /** Direction of the gesture's last step, or `null` before its first one. */
  private stepped: ScrollStepDirection | null = null;
  private lastStepAt: number | null = null;

  constructor(private readonly tuning: SwipeTuning = SWIPE_TUNING) {}

  /**
   * Feed one vertical delta (positive is down) that arrived at `timeMs`, and
   * return the step it completes, or `null`.
   */
  push(dy: number, timeMs: number): ScrollStepDirection | null {
    if (!Number.isFinite(dy) || dy === 0) {
      return null;
    }
    const direction: ScrollStepDirection = dy > 0 ? 'down' : 'up';
    if (this.stepped !== null && this.stepped !== direction) {
      this.stepped = null;
      this.travel = 0;
    }
    if (this.isTooSoon(timeMs)) {
      this.travel = 0;
      return null;
    }
    if (Math.sign(this.travel) !== Math.sign(dy)) {
      this.travel = 0;
    }
    this.travel += dy;
    const { firstStepTravel, nextStepTravel } = this.tuning;
    if (Math.abs(this.travel) < (this.stepped === null ? firstStepTravel : nextStepTravel)) {
      return null;
    }
    this.travel = 0;
    this.stepped = direction;
    this.lastStepAt = timeMs;
    return direction;
  }

  /** The fingers left the pad: the next delta starts a new gesture. */
  finish(): void {
    this.travel = 0;
    this.stepped = null;
  }

  /** Forget everything, e.g. when a new grab begins. */
  reset(): void {
    this.finish();
    this.lastStepAt = null;
  }

  private isTooSoon(timeMs: number): boolean {
    if (this.lastStepAt === null) {
      return false;
    }
    // Event times wrap around; a negative difference is not "too soon".
    const elapsed = timeMs - this.lastStepAt;
    return elapsed >= 0 && elapsed < this.tuning.minStepIntervalMs;
  }
}
