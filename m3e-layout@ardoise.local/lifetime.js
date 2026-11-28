// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Tells an async routine whether the extension it started under is still enabled. enable() opens a lifetime, disable()
// ends it; a routine takes the lifetime it started in and asks `lifetime.alive` after every `await` (the Shell disables
// session extensions at each lock, so a wait can end long after disable()). No GNOME import, unit-tested
// (tests/lifetime.test.mjs).
export class Lifetime {
    constructor() {
        this.alive = true;
    }

    end() {
        this.alive = false;
    }
}
