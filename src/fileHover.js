// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The pure rule of a file held above a shelf icon: the icon says it is the target at once (`onEnter`: the dragged state layer),
// the application only comes to the front when the file stays FILE_HOVER_MS above the same icon (`onHold`), and the layer goes
// when the file leaves, is dropped or the icon is destroyed (`onLeave`). No Clutter, no GLib: the timer is injected, so the
// rule runs under node and gjs without a Shell.
//
// Value (contract/tokens/shelf.json, component.shelf.file-hover-delay; lint L12 checks it):
//   FILE_HOVER_MS 500: the same quantity as GTK's long-press time and the pen long press (penTracker.js): a hold, not a pass.
//   A path over the shelf crosses ten icons in well under a second; none of them changes the foreground window.
export const FILE_HOVER_MS = 500;

export class FileHover {
    // `timers`: {set(ms, fn) -> id, clear(id)}.
    constructor({timers, onEnter, onHold, onLeave, delay = FILE_HOVER_MS}) {
        this._timers = timers;
        this._onEnter = onEnter;
        this._onHold = onHold;
        this._onLeave = onLeave;
        this._delay = delay;
        this._id = 0;
        this._over = false;
    }

    get over() {
        return this._over;
    }

    // Called at each motion of the file above the icon: the first call enters, the next ones only keep the hold running.
    motion() {
        if (this._over)
            return;
        this._over = true;
        this._onEnter();
        this._id = this._timers.set(this._delay, () => {
            this._id = 0;
            this._onHold();
        });
    }

    // The file left the icon, was dropped, or the icon goes away. Safe to call when the file is not above the icon.
    leave() {
        if (!this._over)
            return;
        if (this._id)
            this._timers.clear(this._id);
        this._id = 0;
        this._over = false;
        this._onLeave();
    }
}
