// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Laser pointer: a dot at the pen's tip (hover included, which a stylus reports above the glass) and a trail that fades in
// TRAIL_MS. The overlay is the same as the annotation's, but what is drawn goes away by itself, so that a presentation is
// never left covered in lines.
import GLib from 'gi://GLib';

import {PenOverlay} from './penOverlay.js';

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
        this._tick = 0;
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

    // Repaints while some of the trail is still visible.
    _run() {
        if (this._tick)
            return;
        this._tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            const now = GLib.get_monotonic_time() / 1000;
            this._points = this._points.filter(p => now - p.t < TRAIL_MS);
            this.redraw();
            if (this._points.length)
                return GLib.SOURCE_CONTINUE;
            this._tick = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    stop() {
        if (this._tick)
            GLib.source_remove(this._tick);
        this._tick = 0;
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
