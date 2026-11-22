// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The pure rule of a long press: a press that stays within SLOP_PX of where it began for LONG_PRESS_MS is a long press.
// No Clutter, no GLib: the timer is injected, so the rule runs under node and gjs without a Shell.
//
// Values (contract/tokens/shelf.json, component.shelf.pen-long-press and pen-slop; lint L12 checks them):
//   LONG_PRESS_MS 500: GTK's `gtk-long-press-time` default, which GtkGestureLongPress waits for (measured on the desktop:
//     Gtk.Settings gtk-long-press-time = 500). Android's ViewConfiguration.getLongPressTimeout() is the same idea (its
//     platform default is 400-500 ms, user-adjustable); the Shell's own long press on the launcher (appIcon menu) waits 600.
//   SLOP_PX 8: GTK's `gtk-dnd-drag-threshold` default, Android's touch slop (8 dp): a hand-held pen jitters by a few px.
export const LONG_PRESS_MS = 500;
export const SLOP_PX = 8;

export class LongPressTracker {
    // `timers`: {set(ms, fn) -> id, clear(id)}; `onLongPress(x, y)`.
    constructor({timers, onLongPress, delay = LONG_PRESS_MS, slop = SLOP_PX}) {
        this._timers = timers;
        this._onLongPress = onLongPress;
        this._delay = delay;
        this._slop = slop;
        this._id = 0;
        this._origin = null;
        this._fired = false;
    }

    get armed() {
        return this._origin !== null && !this._fired;
    }

    get fired() {
        return this._fired;
    }

    press(x, y) {
        this.cancel();
        this._origin = [x, y];
        this._fired = false;
        this._id = this._timers.set(this._delay, () => {
            this._id = 0;
            this._fired = true;
            this._onLongPress(x, y);
        });
    }

    // A move farther than the slop from the press point is a drag: no long press any more.
    move(x, y) {
        if (!this._origin || this._fired)
            return;
        if (Math.hypot(x - this._origin[0], y - this._origin[1]) > this._slop)
            this.cancel();
    }

    // Returns whether the press had become a long press (the caller then swallows the click that would follow).
    release() {
        const fired = this._fired;
        this.cancel();
        return fired;
    }

    cancel() {
        if (this._id)
            this._timers.clear(this._id);
        this._id = 0;
        this._origin = null;
        this._fired = false;
    }
}
