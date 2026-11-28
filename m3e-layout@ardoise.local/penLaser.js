// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Laser pointer: a dot at the pen's tip (hover included, which a stylus reports above the glass) and a trail that fades in
// TRAIL_MS. The overlay is the same as the annotation's, but what is drawn goes away by itself, so that a presentation is
// never left covered in lines.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {PenOverlay} from './penOverlay.js';
import {pruneTrail} from './penLogic.js';

const TRAIL_MS = 800;
const DOT_RADIUS = 7;
const TRAIL_WIDTH = 5;

export class LaserPointer extends PenOverlay {
    constructor(_, onClose) {
        super({
            styleClass: 'm3e-pen-laser', name: _('Laser pointer'), onClose,
            bar: [{icon: 'object-select-symbolic', name: _('Done'), run: () => this.close()}],
        });
        this._points = [];
        this._tip = null;
        this._timeline = null;
    }

    begin(x, y) {
        this.hover(x, y);
    }

    extend(x, y) {
        this.hover(x, y);
    }

    end() {}

    hover(x, y) {
        this._tip = {x, y};
        this._points.push({x, y, t: GLib.get_monotonic_time() / 1000});
        this._run();
        this.redraw();
    }

    // Repaints, once per frame of the stage, while some of the trail is still visible. The timeline only paces the frames
    // (it is never read for its progress): it ends itself when the trail is gone.
    _run() {
        if (this._timeline)
            return;
        const timeline = new Clutter.Timeline({actor: this.canvas, duration: TRAIL_MS, repeat_count: -1});
        timeline.connect('new-frame', () => {
            pruneTrail(this._points, GLib.get_monotonic_time() / 1000, TRAIL_MS);
            this.redraw();
            if (!this._points.length)
                this._halt();
        });
        this._timeline = timeline;
        timeline.start();
    }

    _halt() {
        this._timeline?.stop();
        this._timeline = null;
    }

    stop() {
        this._halt();
        this._points = [];
        this._tip = null;
    }

    paint(cr, _w, _h, [r, g, b, a]) {
        const now = GLib.get_monotonic_time() / 1000;
        cr.setLineCap(1);   // Cairo.LineCap.ROUND
        for (let i = 1; i < this._points.length; i++) {
            const alpha = a * Math.max(0, 1 - (now - this._points[i].t) / TRAIL_MS);
            cr.setSourceRGBA(r, g, b, alpha);
            cr.setLineWidth(TRAIL_WIDTH);
            cr.moveTo(this._points[i - 1].x, this._points[i - 1].y);
            cr.lineTo(this._points[i].x, this._points[i].y);
            cr.stroke();
        }
        if (this._tip) {
            cr.setSourceRGBA(r, g, b, a);
            cr.arc(this._tip.x, this._tip.y, DOT_RADIUS, 0, 2 * Math.PI);
            cr.fill();
        }
    }
}
