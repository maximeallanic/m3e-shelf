// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The hotseat and the overview. The hotseat comes up when the overview starts and goes when it ends (it is shown on the home
// screen, hidden over an app). Played as a spring on a clock of its own (hotseatReveal.js), it finished its slide while a finger
// was still half way up the overview, went back on its own clock when the swipe was let go (a cancel did not return along the path it
// came), and ended its settle after the overview had. Here its position is a function of the overview's progress, whichever way it goes: the
// position is hidden * (1 - progress), written at each change of the progress (an actor property only, as m3e-motion's vue.js does
// for the bar's background): the overview's own easing is the curve, with no clock of the hotseat's own. A spring retargeted at each change
// of the progress did not move the hotseat at all (bench hotseat-swipe-overview, 2026-12-04): it only reached the end when the progress did.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SPRING, animer} from './motion.js';

const adjustment = () => Main.overview._overview?.controls?._stateAdjustment ?? null;
export const progress = () => Math.min(1, Math.max(0, adjustment()?.value ?? 0));

// Whether a reveal of the hotseat to `destination` (0: shown, else the hidden offset) belongs to the overview: the overview is on
// its way to the state the destination means, and has not reached it.
export function followsOverview(destination) {
    const p = progress();
    return destination === 0 ? !!Main.overview.visibleTarget && p < 1 : !Main.overview.visibleTarget && p > 0;
}

export class OverviewFollow {
    // `box`, `prop`: the hotseat's panelBox and its translation property; `destination`, `done`: as the reveal's.
    constructor(box, prop, destination, done) {
        this._box = box;
        this._prop = prop;
        // The hidden offset: the destination when it hides, else where the hotseat is now (hidden: it starts from there).
        this._hidden = destination !== 0 ? destination : box[prop];
        this._destination = destination;
        this._done = done;
        this._adjustment = adjustment();
        // A spring of the reveal that is still running on the property would write over it: it hands the property over, in place.
        animer(box, {[prop]: box[prop]}, {ressort: SPRING.follow}).stop();
        this._id = this._adjustment?.connect('notify::value', () => this._update()) ?? 0;
        this._update();
    }

    // The overview changed its mind (a swipe let go, the other way): the same mapping, another end.
    retarget(destination, done) {
        this._destination = destination;
        this._done = done;
        this._update();
    }

    stop() {
        if (this._id)
            this._adjustment?.disconnect(this._id);
        this._id = 0;
        this._done = null;
    }

    _update() {
        if (!this._id)
            return;
        const p = progress();
        const reached = this._destination === 0 ? p >= 1 : p <= 0;
        this._box[this._prop] = reached ? this._destination : this._hidden * (1 - p);
        if (!reached)
            return;
        const done = this._done;
        this.stop();
        done?.();
    }
}
