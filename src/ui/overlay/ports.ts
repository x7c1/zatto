/**
 * Small interfaces that {@link OverlayController} uses to talk to its
 * GNOME-Shell collaborators.
 *
 * These ports exist so the controller (FSM glue) can run under vitest with
 * fake implementations, without dragging in GJS / Clutter / St / `Main`. They
 * deliberately model only what the controller touches today — there is no
 * ambition here to abstract the whole Shell. Keep the seam palm-sized; if a
 * new bit of Shell API is needed, prefer extending the relevant port over
 * inventing a generic "ShellPort".
 *
 * Production implementations live next to their concrete actors / wrappers:
 *
 * - {@link HotCornerPort}  -> `HotCornerTrigger` (`hot-corner-trigger.ts`)
 * - {@link OverlayActorPort} -> `OverlayActor` (`overlay-actor.ts`)
 * - {@link ModalGrabPort} -> `GnomeModalGrab` (`libs/shell/gnome-modal-grab.ts`)
 * - {@link WindowMirrorPort} -> `GnomeWindowMirror` (`gnome-window-mirror.ts`)
 * - {@link RealWindowsPort} -> `GnomeRealWindows` (`gnome-real-windows.ts`)
 * - {@link TimeoutPort} -> `GLibTimeout` (`libs/shell/glib-timeout.ts`)
 * - {@link OpenGatePort} -> `LicenseOpenGate` (`licensing/license-open-gate.ts`)
 */

import type { ScrollStepDirection } from '../../libs/shell/scroll-stepper.js';
import type { CycleDirection, Point } from './depth-cycle.js';
import type { AttachmentOutcome, WindowDescription } from './transient-attachment.js';

/**
 * Hot-corner trigger. Fires {@link HotCornerPort.onEnter} every time the
 * cursor enters one of its corner rects, whichever corner it is; the
 * controller is responsible for debouncing via its FSM.
 */
export interface HotCornerPort {
  /** Install the trigger actors and start listening. */
  enable(): void;
  /** Remove the trigger actors. Must be idempotent. */
  disable(): void;
  /**
   * Register the single enter handler. The port supports exactly one handler
   * at a time; the most recent registration wins. Set before calling
   * {@link enable}.
   */
  onEnter(handler: () => void): void;
}

/**
 * Where an open of the depth view came from: a hot-corner enter, which may
 * be accidental, or an explicit request ({@link OverlayController.open},
 * e.g. the top bar indicator's "Open Depth View").
 */
export type OpenSource = 'hot-corner' | 'request';

/**
 * Decides whether an open of the depth view may go ahead. Asked once for
 * each open the controller accepts (a hot-corner enter while closed, or
 * {@link OverlayController.open}), before anything is shown; a `false`
 * leaves the overlay closed.
 */
export interface OpenGatePort {
  allowOpen(source: OpenSource): boolean;
}

/**
 * The visible overlay (a work-area dimmer on every monitor, hosting the
 * window clones).
 *
 * The controller does not care about the actor's internal hierarchy; it only
 * needs to mount it, toggle its visibility, and tear it down. {@link show}
 * and {@link hide} may fade the dim shade; {@link isVisible} reports the
 * intent (`true` from `show()` until `hide()`), not the fade progress.
 */
export interface OverlayActorPort {
  /** Mount the actor into the Shell chrome (hidden until {@link show}). */
  mount(): void;
  /** Make the mounted actor visible. No-op if not mounted. */
  show(): void;
  /**
   * Start hiding the actor. What it hosts stays drawn until {@link clear}, so
   * the clones can ease back. No-op if not mounted.
   */
  hide(): void;
  /**
   * The clones are gone and the real windows are back: after {@link hide}, the
   * actor may leave the screen as soon as its shade has faded.
   */
  clear(): void;
  /** Whether the overlay is meant to be visible (set by `show()`, cleared by `hide()`). */
  isVisible(): boolean;
  /** Unmount and free resources. Must be idempotent. */
  destroy(): void;
}

/**
 * One scroll step over the overlay, in stage coordinates. A wheel notch is
 * one step; a touchpad swipe yields one step at once and further ones as it
 * goes on, at a bounded pace.
 */
export interface ScrollStep {
  /** Pointer x in stage coordinates. */
  readonly x: number;
  /** Pointer y in stage coordinates. */
  readonly y: number;
  readonly direction: ScrollStepDirection;
}

/**
 * Wraps the modal input grab plus the input it watches while held (Esc,
 * presses outside the overlay, scrolling over it and pointer motion) into
 * a single port,
 * since in production they share the same grab and are acquired /
 * released as a unit.
 *
 * Handlers must be registered before {@link acquire}; they are invoked only
 * while the grab is held.
 */
export interface ModalGrabPort {
  /**
   * Register the Esc handler. The port supports exactly one handler at a
   * time; the most recent registration wins.
   */
  onEsc(handler: () => void): void;
  /**
   * Register the empty-press handler, invoked when a button press or touch
   * begins on nothing the overlay offers while the grab is held: outside
   * the overlay (e.g. on the top bar or the dock), or on the overlay's bare
   * shade where no clone and no strip is drawn. The press still reaches its
   * target. The port supports exactly one handler at a time; the most
   * recent registration wins.
   */
  onEmptyPress(handler: () => void): void;
  /**
   * Register the step handler, invoked once per {@link ScrollStep}: a
   * notch of a vertical scroll over the overlay, or a Tab (down) or
   * Shift+Tab (up) press anywhere, reported at the pointer's position,
   * while the grab is held. Both are consumed; a scroll outside the overlay
   * (top bar, dock) reaches its target and does not invoke the handler. The
   * port supports exactly one handler at a time; the most recent
   * registration wins.
   */
  onScroll(handler: (scroll: ScrollStep) => void): void;
  /**
   * Register the motion handler, invoked with the pointer position in stage
   * coordinates for every pointer motion while the grab is held, anywhere
   * on the stage (motion over the top bar or the dock included). The motion
   * still reaches its target. The port supports exactly one handler at a
   * time; the most recent registration wins.
   */
  onMotion(handler: (point: Point) => void): void;
  /**
   * Register the confirm handler, invoked with the pointer position in
   * stage coordinates when Enter is pressed while the grab is held. The key
   * is consumed. The port supports exactly one handler at a time; the most
   * recent registration wins.
   */
  onConfirm(handler: (point: Point) => void): void;
  /**
   * Acquire the modal grab. Returns whether the grab is now held — a `false`
   * return means the controller should treat the open as having failed and
   * roll the FSM back.
   */
  acquire(): boolean;
  /** Release the modal grab. Must be safe to call when no grab is held. */
  release(): void;
  /** Whether a grab is currently held. */
  isHeld(): boolean;
}

/**
 * Read-only snapshot of the window-mirror state exposed through the D-Bus
 * Inspect endpoint. Kept tiny on purpose — every field has to earn its keep
 * — so external tooling has a stable contract to depend on.
 */
export interface WindowMirrorSnapshot {
  /** How many windows are currently mirrored; the transient windows drawn with them are not counted. */
  readonly clonedCount: number;
  /**
   * Epoch ms of the most recent time the mirrored window was activated via a
   * clone click, or `null` if no activation has happened yet.
   */
  readonly lastActivatedAt: number | null;
  /**
   * Epoch ms of the most recent focus move — a {@link WindowMirrorPort.cycleAt}
   * step or a hover on a strip thumbnail — or `null` if none yet. Lets an
   * on-hardware check tell a scroll that never reached the mirror from one
   * that found nothing to cycle through.
   */
  readonly lastCycledAt: number | null;
  /**
   * How many thumbnails the cycle strip currently shows, 0 when it is
   * hidden. Lets an on-hardware check tell a strip that never appeared
   * from a group of windows too small to show one.
   */
  readonly stripCount: number;
  /**
   * The id (`get_stable_sequence()`) of the window whose clone carries the
   * close button, or `null` while no clone does.
   */
  readonly closeButtonOn: number | null;
  /** Each monitor's depth view while mounted: its windows, and how far they are scaled to fit. */
  readonly monitors: readonly {
    readonly monitorIndex: number;
    readonly clonedCount: number;
    readonly scale: number;
  }[];
  /**
   * The windows the last `mount()` considered, bottom to top, each with
   * what became of it: drawn as a root, attached to one, or not drawn and
   * why. Empty before the first mount, and in release builds. Lets an
   * on-hardware check tell why a window is missing from the depth view.
   */
  readonly windows: readonly ConsideredWindow[];
}

/** One window a mount considered, for {@link WindowMirrorSnapshot.windows}. */
export type ConsideredWindow = WindowDescription &
  AttachmentOutcome & {
    readonly title: string | null;
    readonly wmClass: string | null;
  };

/** Options for {@link WindowMirrorPort.unmount}. */
export interface UnmountOptions {
  /**
   * Tear the clones down synchronously instead of easing them back onto
   * their windows. Used when the actor tree is about to be destroyed.
   */
  readonly immediate?: boolean;
  /**
   * Called exactly once when the clones are gone: after the close ease
   * lands, or before `unmount()` returns on the immediate path.
   */
  readonly onDone?: () => void;
}

/**
 * Mirrors the open windows into the overlay as live `Clutter.Clone` actors
 * and routes a click on a clone back into a window activation
 * (`MetaWindow.activate`).
 *
 * The production implementation creates every clone at its window's
 * on-screen position and eases it into the depth view on {@link mount},
 * and eases it back onto the window on {@link unmount}. The {@link mount}
 * return value reflects whether *any* clone was attached, so the controller
 * can keep the dimmer open even when no windows qualify.
 */
export interface WindowMirrorPort {
  /**
   * Mount the live clones into the overlay, each on its window's monitor. Returns `true`
   * if at least one clone was attached, `false` if no eligible window was
   * available (the overlay should still open so the user sees the dim plate
   * and can dismiss).
   *
   * `onActivated` is invoked from the clone's click handler after the
   * mirrored window has been raised; the controller should use it to close
   * the overlay. The port supports exactly one handler per `mount()` call.
   */
  mount(onActivated: () => void): boolean;
  /**
   * Remove the clones currently attached. Without `immediate`, cancels any
   * ease in flight, eases the clones back onto their windows from wherever
   * they are, and tears them down when the ease lands. With `immediate`, or
   * when animations are disabled, tears down synchronously. Either way
   * `onDone` is called exactly once; an animated close still in flight when
   * a later call tears the clones down immediately has its `onDone` called
   * by that teardown. Must be idempotent, and must also tear down the clones
   * of a mount() that threw part-way (the controller rolls a failed open back this way).
   */
  unmount(options?: UnmountOptions): void;
  /**
   * Move the focus one step through the windows drawn under `point`
   * (stage coordinates): `forward` one window deeper, `backward` one
   * window nearer, wrapping at either end. With no focus at that spot the
   * focus is taken to sit on the frontmost window there, so the first
   * `forward` step focuses the window behind it. The focused clone turns
   * less translucent and is drawn on top of the others.
   * Nothing moves or resizes, and the real stacking order is untouched
   * until a clone is clicked. At most one clone is focused at a time.
   * When `point` lies on the cycle strip (see {@link hoverAt}), the focus
   * moves through the group the strip shows instead of the windows drawn
   * beneath the strip. Either way the strip's highlight follows the focus.
   * Returns whether the focus changed (`false` with fewer than two windows
   * in the group, or with nothing mounted).
   */
  cycleAt(point: Point, direction: CycleDirection): boolean;
  /**
   * Track the pointer at `point` (stage coordinates) for the cycle strip.
   * Shows the windows drawn under the point, one or more, as a strip of
   * thumbnails along the bottom of the windows' monitor, frontmost first, with
   * the focused one highlighted; a point over no window hides the strip.
   * While no strip is shown, it appears at once. While one is shown, a
   * point over a different group, or over no window, changes it only after
   * the `stripHoverGraceMs` grace period of `DEPTH_VIEW_TUNING`, and only
   * if the pointer is still there by then. A point within the group
   * already shown cancels a pending change. On the strip itself, a point
   * on a thumbnail moves the focus to that window (as {@link cycleAt}
   * would) and a point elsewhere on the strip changes nothing; either way
   * a pending change is cancelled. A no-op with nothing mounted or while
   * closing. Only what the strip shows waits for the grace period:
   * {@link cycleAt} and {@link activateAt} act on what is under the point
   * when they are called.
   */
  hoverAt(point: Point): void;
  /**
   * Raise the window a click at `point` would pick and run the mount's
   * `onActivated`, as a clone click does: the focused window when the
   * focus is set, otherwise the frontmost window drawn under `point` (the
   * strip's frontmost member when `point` lies on the strip). Returns
   * whether a window was activated; `false` with nothing under the point,
   * nothing mounted, or while closing.
   */
  activateAt(point: Point): boolean;
  /** Cheap state snapshot for the D-Bus Inspect endpoint. */
  snapshot(): WindowMirrorSnapshot;
}

/**
 * Read-only snapshot of the real-windows state exposed through the D-Bus
 * Inspect endpoint.
 */
export interface RealWindowsSnapshot {
  /** Whether the port last hid the real windows (intent, not live Clutter state). */
  readonly hidden: boolean;
  /** Epoch ms of the most recent {@link RealWindowsPort.restore}, or `null` if never. */
  readonly lastRestoredAt: number | null;
}

/**
 * Hides and shows the real window actors while the overlay is open, so the
 * clones replace the windows instead of being painted over them.
 *
 * Safety contract: {@link restore} is synchronous, idempotent and always
 * safe to call. The controller calls it first on `enable()` (a previous
 * instance may have died with the desktop hidden), first on `disable()`,
 * and when opening throws after {@link hide}.
 */
export interface RealWindowsPort {
  /** Hide the real windows synchronously, with no fade. */
  hide(): void;
  /** Show the real windows synchronously, with no fade. */
  show(): void;
  /** Cancel any transition and force the real windows visible and opaque. */
  restore(): void;
  /** Cheap state snapshot for the D-Bus Inspect endpoint. */
  snapshot(): RealWindowsSnapshot;
}

/**
 * One-shot timer. Injected so the timing decisions built on it run under
 * vitest with a fake clock.
 */
export interface TimeoutPort {
  /**
   * Run `callback` once after `ms` milliseconds. Returns a function that
   * cancels the callback if it has not run yet; calling it later, or more
   * than once, is harmless.
   */
  schedule(ms: number, callback: () => void): () => void;
}
