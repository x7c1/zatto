/**
 * Overlay actor: a work-area dimmer on every monitor, hosting live window
 * clones.
 *
 * One root actor holds a {@link Surface} per monitor. Every actor of a
 * surface sits on that monitor's work area (see `work-area.ts`), the space
 * between the top bar and the dock: the modal grab is taken on the stage
 * (see `gnome-modal-grab.ts`), so the top bar and the dock keep receiving
 * input, and a monitor-wide dimmer added as chrome after them would paint
 * over them and intercept their clicks. A surface has:
 *
 *   - a dimmer, reactive so it absorbs background clicks, with the dim
 *     colour on a shade child. Fading the shade in on `show()` and out on
 *     `hide()` does not fade the clones with it (they ease on their own,
 *     see `gnome-window-mirror.ts`);
 *   - a clone container, to which the {@link WindowMirrorPort} production
 *     implementation adds live `Clutter.Clone` actors. It uses
 *     `Clutter.FixedLayout` so each clone can be positioned by absolute
 *     work-area-relative coordinates;
 *   - an untransformed chrome container for the decorations drawn over the
 *     clones (the cycle strip, see `cycle-strip.ts`).
 *
 * The root paints all dimmers first, then all clone containers, then all
 * chrome containers, so what reaches past its own monitor (the clone of a
 * window spanning two, the close button of a maximized one) is not covered
 * by the neighbouring monitor's dimmer.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { shouldAnimate } from '../../libs/shell/animations.js';
import { safeAddChrome } from '../../libs/shell/safe-add-chrome.js';
import { type MonitorArea, monitorAreas } from '../../libs/shell/work-area.js';
import { DEPTH_VIEW_TUNING, type Rect } from './depth-layout.js';
import type { OverlayActorPort } from './ports.js';

const EASE_MODE = Clutter.AnimationMode.EASE_OUT_QUAD;

const SHADE_STYLE = 'background-color: rgba(0, 0, 0, 0.5);';

/** What the overlay offers for drawing on one monitor. */
export interface OverlaySurface {
  /** The monitor's rect, in stage coordinates. */
  readonly monitor: Rect;
  /** The monitor's work area, in stage coordinates; the containers cover it. */
  readonly workArea: Rect;
  /**
   * The container clones are parented to. It does not clip: a clone whose
   * window extends outside the work area starts outside the container and
   * eases in.
   */
  readonly cloneContainer: St.Widget;
  /**
   * The container for decorations drawn over the clones, such as the cycle
   * strip. It covers the work area like the clone container but is never
   * transformed, and is not itself reactive.
   */
  readonly chromeContainer: St.Widget;
}

/** The actors of one {@link OverlaySurface}. */
interface Surface extends OverlaySurface {
  monitor: Rect;
  workArea: Rect;
  readonly dimmer: St.Widget;
  readonly shade: St.Widget;
}

export class OverlayActor implements OverlayActorPort {
  private root: St.Widget | null = null;
  /** The parents of the surfaces' actors, bottom to top. */
  private layers: { dimmers: St.Widget; clones: St.Widget; chrome: St.Widget } | null = null;
  /** One per monitor, in `Main.layoutManager.monitors` order. */
  private surfaces: Surface[] = [];
  private visible = false;
  /** Shades still fading out after {@link hide}. */
  private fading = 0;
  /** Whether {@link clear} has run since the last {@link show}. */
  private cleared = true;

  /** Mount the root to the Shell chrome (hidden until `show()` is called). */
  mount(): void {
    if (this.root !== null) {
      return;
    }
    const root = createLayer('zatto-overlay');
    root.visible = false;
    const layers = {
      dimmers: createLayer('zatto-overlay-dimmers'),
      clones: createLayer('zatto-overlay-clone-layer'),
      chrome: createLayer('zatto-overlay-chrome-layer'),
    };
    root.add_child(layers.dimmers);
    root.add_child(layers.clones);
    root.add_child(layers.chrome);
    safeAddChrome(root);
    this.root = root;
    this.layers = layers;
  }

  /**
   * Match the surfaces to the monitors as they are now. Run on every
   * `show()` rather than once in `mount()`: monitors come and go, and a work
   * area changes after the extension is enabled whenever the dock or the
   * panel changes the space it reserves (e.g. a dock that sets its strut
   * late at login, or auto-hide toggled).
   */
  private syncSurfaces(): void {
    const areas = monitorAreas();
    if (areas.length === 0) {
      console.warn('[Zatto] OverlayActor.show: no monitor available');
    }
    while (this.surfaces.length > areas.length) {
      const surface = this.surfaces.pop();
      surface?.shade.remove_all_transitions();
      surface?.dimmer.destroy();
      surface?.cloneContainer.destroy();
      surface?.chromeContainer.destroy();
    }
    areas.forEach((area, index) => {
      const existing = this.surfaces[index];
      const surface = existing ?? this.createSurface(area);
      if (surface === null) {
        return;
      }
      if (existing === undefined) {
        this.surfaces.push(surface);
      }
      surface.monitor = area.monitor;
      surface.workArea = area.workArea;
      const { x, y, width, height } = area.workArea;
      for (const actor of [surface.dimmer, surface.cloneContainer, surface.chromeContainer]) {
        actor.set_position(x, y);
        actor.set_size(width, height);
      }
      surface.shade.set_position(0, 0);
      surface.shade.set_size(width, height);
    });
  }

  private createSurface(area: MonitorArea): Surface | null {
    const layers = this.layers;
    if (layers === null) {
      return null;
    }
    const dimmer = createLayer('zatto-overlay-dimmer');
    dimmer.reactive = true;
    layers.dimmers.add_child(dimmer);
    // The dim colour, on its own actor. Its opacity is what fades.
    const shade = new St.Widget({ style: SHADE_STYLE, reactive: false, opacity: 0 });
    shade.add_style_class_name('zatto-overlay-shade');
    dimmer.add_child(shade);
    const cloneContainer = createLayer('zatto-overlay-clones');
    layers.clones.add_child(cloneContainer);
    const chromeContainer = createLayer('zatto-overlay-chrome');
    layers.chrome.add_child(chromeContainer);
    return { ...area, dimmer, shade, cloneContainer, chromeContainer };
  }

  show(): void {
    const { root } = this;
    if (root === null) {
      return;
    }
    this.syncSurfaces();
    this.fading = 0;
    this.cleared = false;
    root.show();
    for (const { dimmer, shade } of this.surfaces) {
      // Cancel a fade-out in flight so its completion does not count
      // towards hiding the root we are showing again; the fade-in starts from where it was.
      shade.remove_all_transitions();
      dimmer.reactive = true;
      if (shouldAnimate()) {
        shade.ease({ opacity: 255, duration: DEPTH_VIEW_TUNING.transitionMs, mode: EASE_MODE });
      } else {
        shade.opacity = 255;
      }
    }
    this.visible = true;
  }

  hide(): void {
    const { root } = this;
    if (root === null) {
      return;
    }
    this.visible = false;
    const animate = shouldAnimate();
    this.fading = animate ? this.surfaces.length : 0;
    for (const { dimmer, shade } of this.surfaces) {
      shade.remove_all_transitions();
      // The dimmer stays on stage while the shade fades and the clones
      // ease back; stop it from swallowing clicks meanwhile.
      dimmer.reactive = false;
      if (animate) {
        shade.ease({
          opacity: 0,
          duration: DEPTH_VIEW_TUNING.transitionMs,
          mode: EASE_MODE,
          // Only on a finished fade: a `show()` cancelling it starts over.
          onComplete: () => {
            this.fading--;
            this.hideRootWhenDone();
          },
        });
      } else {
        shade.opacity = 0;
      }
    }
    this.hideRootWhenDone();
  }

  clear(): void {
    this.cleared = true;
    this.hideRootWhenDone();
  }

  /**
   * Hide the root once nothing on it is needed: every shade has faded and the
   * clones are gone. Neither implies the other, nor does one monitor's shade
   * imply the next one's: each monitor eases on its own frame clock, so with
   * different refresh rates they land in different frames. Hiding the root
   * under clones still easing would show the bare wallpaper until the real
   * windows return.
   */
  private hideRootWhenDone(): void {
    if (!this.visible && this.cleared && this.fading === 0) {
      this.root?.hide();
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  /**
   * The root actor of the overlay. The modal grab uses it to tell presses
   * inside the overlay (on a shade or a clone) from presses outside it.
   */
  getActor(): Clutter.Actor | null {
    return this.root;
  }

  /** Whether `actor` is a dimmer: what a press on no clone and no strip lands on. */
  isDimmer(actor: Clutter.Actor | null): boolean {
    return this.surfaces.some(({ dimmer }) => dimmer === actor);
  }

  /** What to draw on, one per monitor, as of the last {@link show}. */
  getSurfaces(): readonly OverlaySurface[] {
    return this.surfaces;
  }

  /** Unmount and destroy. Idempotent. */
  destroy(): void {
    // A pending fade's completion must not touch a destroyed root.
    for (const { shade } of this.surfaces) {
      shade.remove_all_transitions();
    }
    this.fading = 0;
    this.cleared = true;
    // Destroyed with the root; do not hand out dangling widgets.
    this.surfaces = [];
    this.layers = null;
    if (this.root !== null) {
      Main.layoutManager.removeChrome(this.root);
      this.root.destroy();
      this.root = null;
    }
    this.visible = false;
  }
}

/**
 * A container that does not react to input itself. FixedLayout keeps every
 * child where it is put; BinLayout would force-center it, breaking in-place
 * positioning.
 */
function createLayer(styleClass: string): St.Widget {
  const layer = new St.Widget({ reactive: false, layout_manager: new Clutter.FixedLayout() });
  layer.add_style_class_name(styleClass);
  return layer;
}
