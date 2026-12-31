/**
 * GNOME Shell production implementation of {@link ModalGrabPort}.
 *
 * Wraps `Main.pushModal` / `Main.popModal` and the `captured-event` handler
 * that watches input while the grab is held. Keeping these together —
 * rather than splitting them across separate ports — matches reality: the
 * handler is connected at `acquire()` time and torn down at `release()`
 * time. Splitting them would force the controller to coordinate lifetimes
 * by hand for no gain.
 *
 * Like the Activities Overview (`Overview._show()`), the grab is taken on
 * `global.stage`, not on the overlay actor. A Clutter grab routes events
 * that land outside the grab actor's subtree to the grab actor itself, so a
 * grab on the overlay would swallow every click on the top bar and the
 * dock; a stage grab leaves them working. The default action mode
 * (`Shell.ActionMode.NONE`) keeps Shell keybindings inactive meanwhile.
 *
 * The overlay actor is supplied lazily via the `getOverlayActor` callback so
 * this class does not have to know how the overlay is mounted; it is used
 * only to tell presses and scrolls inside the overlay from those outside it.
 *
 * A vertical scroll over the overlay is turned into scroll steps and
 * consumed, so it does not reach anything beneath; a scroll outside it
 * (top bar, dock) propagates untouched. Wheel notches arrive as `UP` /
 * `DOWN` events. `SMOOTH` events from fingers on a touchpad go through a
 * {@link SwipeStepper}, which keeps a swipe from running through the windows;
 * those of any other source (a high-resolution wheel) are quantised by a
 * {@link ScrollStepper}. When a gesture ends (the event carries scroll finish
 * flags), the stepper starts over.
 * Mutter emulates the one kind from the other, so, like gnome-shell's own
 * scroll handlers, events flagged as pointer-emulated are ignored (but
 * still consumed) to avoid counting one notch twice.
 *
 * Tab and Shift+Tab (which arrives as `ISO_Left_Tab` on most layouts)
 * are reported as the same kind of step as a wheel notch down and up, at
 * the pointer's current position, and consumed; so the keyboard cycles
 * exactly what the wheel would cycle at that spot. Enter is reported as
 * a confirm at the pointer's position and consumed.
 *
 * Every pointer motion while the grab is held is reported, in stage
 * coordinates, wherever it happens (the top bar and the dock included),
 * and propagates untouched.
 */

import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import type { Point } from '../../ui/overlay/depth-cycle.js';
import type { ModalGrabPort, ScrollStep } from '../../ui/overlay/ports.js';
import { type ScrollStepDirection, ScrollStepper } from './scroll-stepper.js';
import { SwipeStepper } from './swipe-stepper.js';

export class GnomeModalGrab implements ModalGrabPort {
  private grab: Clutter.Grab | null = null;
  private capturedEventId: number | null = null;
  private escHandler: (() => void) | null = null;
  private emptyPressHandler: (() => void) | null = null;
  private scrollHandler: ((scroll: ScrollStep) => void) | null = null;
  private motionHandler: ((point: Point) => void) | null = null;
  private confirmHandler: ((point: Point) => void) | null = null;
  private readonly scrollStepper = new ScrollStepper();
  private readonly swipeStepper = new SwipeStepper();

  constructor(
    private readonly getOverlayActor: () => Clutter.Actor | null,
    /** Whether an actor is the overlay's bare background, where a press picks nothing. */
    private readonly isBackground: (actor: Clutter.Actor | null) => boolean
  ) {}

  onEsc(handler: () => void): void {
    this.escHandler = handler;
  }

  onEmptyPress(handler: () => void): void {
    this.emptyPressHandler = handler;
  }

  onScroll(handler: (scroll: ScrollStep) => void): void {
    this.scrollHandler = handler;
  }

  onMotion(handler: (point: Point) => void): void {
    this.motionHandler = handler;
  }

  onConfirm(handler: (point: Point) => void): void {
    this.confirmHandler = handler;
  }

  acquire(): boolean {
    if (this.grab !== null) {
      return true;
    }
    this.scrollStepper.reset();
    this.swipeStepper.reset();
    try {
      this.grab = Main.pushModal(global.stage) as Clutter.Grab;
    } catch (e) {
      console.warn(`[Zatto] GnomeModalGrab: pushModal failed: ${e}`);
      this.grab = null;
      return false;
    }
    this.capturedEventId = global.stage.connect('captured-event', (_actor, event) =>
      this.onCapturedEvent(event)
    );
    return true;
  }

  release(): void {
    if (this.capturedEventId !== null) {
      global.stage.disconnect(this.capturedEventId);
      this.capturedEventId = null;
    }
    if (this.grab !== null) {
      try {
        Main.popModal(this.grab);
      } catch (e) {
        console.warn(`[Zatto] GnomeModalGrab: popModal failed: ${e}`);
      }
      this.grab = null;
    }
  }

  isHeld(): boolean {
    return this.grab !== null;
  }

  private onCapturedEvent(event: Clutter.Event): boolean {
    const type = event.type();
    if (type === Clutter.EventType.KEY_PRESS) {
      const keysym = event.get_key_symbol();
      if (keysym === Clutter.KEY_Escape) {
        this.escHandler?.();
        return Clutter.EVENT_STOP;
      }
      const tabDirection = tabStepDirection(keysym, event.get_state());
      if (tabDirection !== null) {
        const [x, y] = global.get_pointer();
        this.scrollHandler?.({ x, y, direction: tabDirection });
        return Clutter.EVENT_STOP;
      }
      if (keysym === Clutter.KEY_Return || keysym === Clutter.KEY_KP_Enter) {
        const [x, y] = global.get_pointer();
        this.confirmHandler?.({ x, y });
        return Clutter.EVENT_STOP;
      }
    }
    if (type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.TOUCH_BEGIN) {
      // A press on nothing closes the overlay: outside it (and the press
      // still reaches the dock or the top bar, which do what they do on
      // the desktop), or on the bare shade, which a reactive dimmer
      // itself receives when no clone and no strip is under the pointer.
      const overlay = this.getOverlayActor();
      const target = global.stage.get_event_actor(event);
      if (!isInside(overlay, event) || this.isBackground(target)) {
        this.emptyPressHandler?.();
      }
    }
    if (type === Clutter.EventType.MOTION) {
      const [x, y] = event.get_coords();
      this.motionHandler?.({ x, y });
      return Clutter.EVENT_PROPAGATE;
    }
    if (type === Clutter.EventType.SCROLL && this.isInsideOverlay(event)) {
      this.onScrollEvent(event);
      return Clutter.EVENT_STOP;
    }
    return Clutter.EVENT_PROPAGATE;
  }

  /** Turn a scroll over the overlay into zero or more scroll steps. */
  private onScrollEvent(event: Clutter.Event): void {
    if (event.is_pointer_emulated()) {
      return;
    }
    let steps: ScrollStepDirection[];
    switch (event.get_scroll_direction()) {
      case Clutter.ScrollDirection.UP:
        steps = ['up'];
        break;
      case Clutter.ScrollDirection.DOWN:
        steps = ['down'];
        break;
      case Clutter.ScrollDirection.SMOOTH: {
        const [, dy] = event.get_scroll_delta();
        const finished = event.get_scroll_finish_flags() !== Clutter.ScrollFinishFlags.NONE;
        if (event.get_scroll_source() === Clutter.ScrollSource.FINGER) {
          const step = this.swipeStepper.push(dy, event.get_time());
          steps = step === null ? [] : [step];
        } else {
          steps = this.scrollStepper.push(dy);
        }
        if (finished) {
          this.scrollStepper.finish();
          this.swipeStepper.finish();
        }
        break;
      }
      default:
        // LEFT / RIGHT: horizontal scrolling does not cycle.
        return;
    }
    const [x, y] = event.get_coords();
    for (const direction of steps) {
      this.scrollHandler?.({ x, y, direction });
    }
  }

  private isInsideOverlay(event: Clutter.Event): boolean {
    return isInside(this.getOverlayActor(), event);
  }
}

/**
 * The step a Tab key press stands for: Tab is a notch down (one window
 * deeper), Shift+Tab a notch up. `null` for any other key.
 */
function tabStepDirection(keysym: number, state: Clutter.ModifierType): ScrollStepDirection | null {
  if (keysym === Clutter.KEY_ISO_Left_Tab) {
    return 'up';
  }
  if (keysym === Clutter.KEY_Tab) {
    return (state & Clutter.ModifierType.SHIFT_MASK) !== 0 ? 'up' : 'down';
  }
  return null;
}

function isInside(overlay: Clutter.Actor | null, event: Clutter.Event): boolean {
  const target = global.stage.get_event_actor(event);
  if (overlay === null || target === null) {
    return false;
  }
  return overlay.contains(target);
}
