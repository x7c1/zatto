import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** A rectangle in stage coordinates. */
export interface WorkArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A monitor's rect and its work area, both in stage coordinates. */
export interface MonitorArea {
  readonly monitor: WorkArea;
  readonly workArea: WorkArea;
}

/**
 * Every monitor with its work area: the monitor minus the struts the top
 * bar and the dock reserve on it, the same area the Activities Overview lays
 * windows out in. In `Main.layoutManager.monitors` order; empty when there is
 * no monitor.
 *
 * A work area excludes the dock only when the dock reserves space
 * (Ubuntu's default, auto-hide off). With an auto-hiding dock it includes
 * the dock's strip, so the overlay draws there too; whether the dock shows
 * over it is the dock's own decision, and the overlay does not drive it.
 */
export function monitorAreas(): MonitorArea[] {
  const { layoutManager } = Main;
  return layoutManager.monitors.map((monitor, index) => ({
    monitor: rectOf(monitor),
    workArea: rectOf(layoutManager.getWorkAreaForMonitor(index)),
  }));
}

function rectOf({ x, y, width, height }: WorkArea): WorkArea {
  return { x, y, width, height };
}
