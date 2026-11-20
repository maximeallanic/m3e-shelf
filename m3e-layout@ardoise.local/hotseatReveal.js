// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The shelf's intellihide hides and reveals panelBox with a Clutter ease (src/intellihide.js _animatePanel,
// easeOutQuad, 200 ms). While the ChromeOS layout runs, that motion is replaced by an M3E spring on the same property,
// so the hotseat comes and goes like every other surface of the theme, and a finger can take it over mid-flight
// (hotseatGestures.js). Same bookkeeping as the original (destination, visibility, regions update, delay after a
// hover out); only the motion differs.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {SPRING, animationsOn, animer} from './motion.js';

const POST_ANIMATE_MS = 50;   // intellihide.js: the regions are updated once the motion ended

export class SpringReveal {
    // `intellihides`: the Intellihide instances of the panels (Intellihide.prototype is patched once).
    constructor(intellihides) {
        this._injection = new InjectionManager();
        const proto = Object.getPrototypeOf(intellihides[0]);
        this._injection.overrideMethod(proto, '_animatePanel', original => function (destination, immediate, onComplete) {
            if (immediate || !animationsOn())
                return original.call(this, destination, immediate, onComplete);
            if (destination === this._animationDestination)
                return undefined;
            const box = this._panelBox;
            const prop = this._translationProp;
            this._animationDestination = destination;
            const done = () => {
                box.visible = !destination;
                onComplete?.();
                this._timeoutsHandler.add(['postAnimateTimeout', POST_ANIMATE_MS, () => {
                    Main.layoutManager._queueUpdateRegions();
                    this._queueUpdatePanelPosition();
                }]);
            };
            if (destination !== box[prop]) {
                const delay = destination !== 0 && this._hoveredOut ? 400 : 0;
                animer(box, {[prop]: destination}, {ressort: SPRING.reveal, retard: delay, fin: done});
            } else {
                done();
            }
            this._hoveredOut = false;
            return undefined;
        });
    }

    destroy() {
        this._injection.clear();
    }
}
