// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// A long press of the PEN on the launcher button. Only a stylus counts: a mouse or a finger keeps the button's own long press
// (the context menu), untouched. The stylus is recognised by what Mutter says the source is, never by a device name:
//   - the event's tool (Clutter.InputDeviceTool) is a pen, an eraser end, a brush, a pencil or an airbrush; a tablet's mouse
//     or lens tool is not a stylus;
//   - without a tool, the source device's type is PEN_DEVICE, ERASER_DEVICE or TABLET_DEVICE.
// On a long press the button is released without a click (so the launcher does not open) and the shelf announces it on
// global.zorinTaskbar ('pen-long-press', {x, y, monitor, source, anchor, axis}); m3e-layout answers with the radial menu.
// The ring is anchored on the button, not on the press point: `anchor` is the button's centre in stage coordinates, the centre of
// the ring's circle or arc (it never moves). `axis` is the axis across the shelf ('y' for a shelf at the bottom or the top, 'x' for
// one at a side); the ring no longer reads it, it stays for listeners that want the shelf's orientation.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {LongPressTracker} from './penTracker.js';

const NOT_A_STYLUS_TOOLS = [Clutter.InputDeviceToolType.MOUSE, Clutter.InputDeviceToolType.LENS];
const STYLUS_DEVICES = [
    Clutter.InputDeviceType.PEN_DEVICE,
    Clutter.InputDeviceType.ERASER_DEVICE,
    Clutter.InputDeviceType.TABLET_DEVICE,
];

export function isStylusEvent(event) {
    const tool = event.get_device_tool?.() ?? null;
    if (tool)
        return !NOT_A_STYLUS_TOOLS.includes(tool.get_tool_type());
    const device = event.get_source_device?.() ?? event.get_device?.() ?? null;
    return device !== null && STYLUS_DEVICES.includes(device.get_device_type());
}

const timers = {
    set: (ms, fn) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        fn();
        return GLib.SOURCE_REMOVE;
    }),
    clear: id => GLib.source_remove(id),
};

export class PenLongPress {
    // `button`: the launcher's St.Button; `monitor()`: index of the monitor of its panel; `vertical()`: whether the shelf is
    // along a side of the screen.
    constructor(button, monitor, vertical = () => false) {
        this._button = button;
        this._monitor = monitor;
        this._vertical = vertical;
        this._tracker = new LongPressTracker({timers, onLongPress: (x, y) => this._fire(x, y)});
        this._ids = [
            button.connect('button-release-event', () => this._tracker.release() ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE),
            button.connect('motion-event', (_a, event) => {
                const [x, y] = event.get_coords();
                this._tracker.move(x, y);
                return Clutter.EVENT_PROPAGATE;
            }),
            button.connect('leave-event', () => this._tracker.cancel()),
        ];
    }

    // Called from the button's press handler. Returns true when the press is a stylus's: the caller then does not arm the
    // button's own long press (its context menu).
    press(event) {
        if (!isStylusEvent(event)) {
            this._tracker.cancel();
            return false;
        }
        const [x, y] = event.get_coords();
        this._tracker.press(x, y);
        return true;
    }

    _fire(x, y) {
        // Released without a click: the launcher stays closed, the release that follows is swallowed.
        this._button.fake_release();
        const [bx, by] = this._button.get_transformed_position();
        const [bw, bh] = this._button.get_transformed_size();
        global.zorinTaskbar?.emit('pen-long-press', {x, y, monitor: this._monitor(), source: this._button,
            anchor: {x: bx + bw / 2, y: by + bh / 2}, axis: this._vertical() ? 'x' : 'y'});
    }

    destroy() {
        this._tracker.cancel();
        for (const id of this._ids)
            this._button.disconnect(id);
        this._ids = [];
    }
}
