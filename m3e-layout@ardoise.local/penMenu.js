// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The pen menu of the ChromeOS layout: a long press of the pen on the launcher button (penLongPress.js in the shelf, which
// announces it on global.zorinTaskbar as 'pen-long-press') opens a ring of simple pen tools around the pen (penRing.js).
// A mouse or a finger never gets here: the shelf only announces a stylus. Lives while the ChromeOS layout does.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Annotation} from './penAnnotate.js';
import {LaserPointer} from './penLaser.js';
import {PenRing} from './penRing.js';
import {findNotebook, openNotebook, openScreenshot, toggleMagnifier, toolList} from './penTools.js';

export class PenMenu {
    // `settings`: Gio.Settings of m3e-layout (key pen-notebook-app); `t`: {_} the extension's gettext.
    constructor({settings, t}) {
        this._settings = settings;
        this._ = t._;
        this._ring = null;
        this._tool = null;
        this._id = global.zorinTaskbar?.connect('pen-long-press', (_o, press) => this.open(press)) ?? 0;
        // The stylus went back into its garage (pen-garage@ardoise.local): ChromeOS hides its palette then.
        this._insertedId = global.zorinTaskbar?.connect('pen-garage-inserted', () => this._ring?.close()) ?? 0;
    }

    destroy() {
        if (this._id)
            global.zorinTaskbar?.disconnect(this._id);
        this._id = 0;
        if (this._insertedId)
            global.zorinTaskbar?.disconnect(this._insertedId);
        this._insertedId = 0;
        this._ring?.close();
        this._tool?.close();
        this._ring = this._tool = null;
    }

    get isOpen() {
        return this._ring !== null;
    }

    // `press`: {x, y, monitor, anchor, axis}, the press point in stage coordinates, the index of the monitor of the shelf, the
    // point the ring is centred on (the launcher button's centre; the press point when the caller gives none) and the axis
    // across the shelf the ring slides along when it must make room; `direction` (the bench's seam): the text direction to lay
    // the ring out for, the session's by default.
    open({x, y, monitor, anchor = null, axis = null}, {direction} = {}) {
        if (this._ring || this._tool)
            return;
        const m = Main.layoutManager.monitors[monitor] ?? Main.layoutManager.primaryMonitor;
        const preferred = this._settings.get_string('pen-notebook-app');
        const tools = toolList(this._, {notebookInstalled: findNotebook(preferred) !== null});
        this._ring = new PenRing({
            tools, at: anchor ?? {x, y}, axis, monitor: {x: m.x, y: m.y, width: m.width, height: m.height},
            title: this._('Pen tools'),
            onPick: id => this._run(id),
            onClose: () => (this._ring = null),
            direction,
        });
    }

    _run(id) {
        const done = () => (this._tool = null);
        switch (id) {
        case 'annotate':
            this._tool = new Annotation(this._, done);
            break;
        case 'laser':
            this._tool = new LaserPointer(this._, done);
            break;
        case 'screenshot':
            openScreenshot('screen').catch(e => logError(e, 'm3e-layout pen menu'));
            break;
        case 'region':
            openScreenshot('region').catch(e => logError(e, 'm3e-layout pen menu'));
            break;
        case 'notebook':
            openNotebook(this._settings.get_string('pen-notebook-app'));
            break;
        case 'magnifier':
            toggleMagnifier();
            break;
        default:
            console.warn(`m3e-layout: unknown pen tool ${id}`);
        }
    }
}
