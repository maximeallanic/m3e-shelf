// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Annotation: the pen draws on a transparent overlay above the windows. Each stroke is a list of points with the width the
// pressure gave (penLogic.js strokeWidth); the stroke is drawn as joined round-capped segments so that its width follows the
// pressure along the line. Undo removes the last stroke, Clear all of them, Escape or Done leaves; nothing is written to disk.
import Cairo from 'gi://cairo';

import {PenOverlay} from './penOverlay.js';
import {strokeWidth} from './penLogic.js';

export class Annotation extends PenOverlay {
    constructor(_, onClose) {
        const act = fn => () => fn();
        super({
            styleClass: 'm3e-pen-ink', name: _('Annotate'), onClose,
            bar: [
                {icon: 'edit-undo-symbolic', name: _('Undo'), run: act(() => this.undo())},
                {icon: 'edit-clear-all-symbolic', name: _('Clear'), run: act(() => this.clear())},
                {icon: 'object-select-symbolic', name: _('Done'), run: act(() => this.close())},
            ],
        });
        this.strokes = [];
        this._current = null;
    }

    begin(x, y, pressure) {
        this._current = [{x, y, w: strokeWidth(pressure)}];
        this.strokes.push(this._current);
        this.redraw();
    }

    extend(x, y, pressure) {
        this._current?.push({x, y, w: strokeWidth(pressure)});
        this.redraw();
    }

    end() {
        this._current = null;
    }

    undo() {
        this.strokes.pop();
        this.redraw();
    }

    clear() {
        this.strokes = [];
        this.redraw();
    }

    paint(cr, _w, _h, [r, g, b, a]) {
        cr.setSourceRGBA(r, g, b, a);
        cr.setLineCap(Cairo.LineCap.ROUND);
        cr.setLineJoin(Cairo.LineJoin.ROUND);
        for (const stroke of this.strokes) {
            if (stroke.length === 1) {
                cr.arc(stroke[0].x, stroke[0].y, stroke[0].w / 2, 0, 2 * Math.PI);
                cr.fill();
                continue;
            }
            for (let i = 1; i < stroke.length; i++) {
                cr.setLineWidth((stroke[i - 1].w + stroke[i].w) / 2);
                cr.moveTo(stroke[i - 1].x, stroke[i - 1].y);
                cr.lineTo(stroke[i].x, stroke[i].y);
                cr.stroke();
            }
        }
    }
}
