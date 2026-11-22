// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Knows whether the actors a run depends on are still there. GJS throws (or logs "has been already disposed") on any use
// of a destroyed actor, and a destroyed actor cannot be asked whether it is: the only reliable answer is its own `destroy`
// signal. The shelf's morph sees the taskbar before a relayout and reads it again after it, in between the taskbar can be
// rebuilt (new panel size, monitor change): the run then has nothing left to animate and must say so, not read the
// destroyed box. No GNOME import, unit-tested (tests/destroyWatch.test.mjs).
export class DestroyWatch {
    // `actors`: anything with connect('destroy', fn) and disconnect(id).
    constructor(actors) {
        this.alive = true;
        this._entries = new Map();
        this._onDead = [];
        for (const actor of actors)
            this._entries.set(actor, actor.connect('destroy', () => this._died(actor)));
    }

    // Called once, when the first watched actor is destroyed (at once if one already was).
    onDead(callback) {
        if (this.alive)
            this._onDead.push(callback);
        else
            callback();
    }

    // Stops watching. Destroyed actors are not touched (their handler left with them).
    release() {
        for (const [actor, id] of this._entries)
            actor.disconnect(id);
        this._entries.clear();
        this._onDead = [];
    }

    _died(actor) {
        this._entries.delete(actor);
        if (!this.alive)
            return;
        this.alive = false;
        const callbacks = this._onDead;
        this._onDead = [];
        this.release();
        callbacks.forEach(cb => cb());
    }
}
