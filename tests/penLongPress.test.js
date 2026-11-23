// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// What counts as a stylus, with Mutter's real Clutter enums and duck-typed events (no Shell, no display):
//   GI_TYPELIB_PATH=/usr/lib/x86_64-linux-gnu/mutter-51 LD_LIBRARY_PATH=/usr/lib/x86_64-linux-gnu/mutter-51 gjs -m tests/penLongPress.test.js
import 'gi://Clutter?version=51';
import Clutter from 'gi://Clutter';
import {isStylusEvent} from '../src/penLongPress.js';

let failed = 0;
const check = (name, got, want) => {
    if (got !== want) {
        failed++;
        printerr(`FAIL ${name}: got ${got}, want ${want}`);
    } else {
        print(`ok   ${name}`);
    }
};

const T = Clutter.InputDeviceType;
const K = Clutter.InputDeviceToolType;
const event = ({device = null, tool = null}) => ({
    get_device_tool: () => tool === null ? null : {get_tool_type: () => tool},
    get_source_device: () => device === null ? null : {get_device_type: () => device, get_device_name: () => 'any name at all'},
});

check('a pen tool is a stylus', isStylusEvent(event({tool: K.PEN, device: T.TABLET_DEVICE})), true);
check('an eraser end is a stylus', isStylusEvent(event({tool: K.ERASER, device: T.ERASER_DEVICE})), true);
check('a brush, a pencil, an airbrush are styluses',
    [K.BRUSH, K.PENCIL, K.AIRBRUSH].every(t => isStylusEvent(event({tool: t}))), true);
check('a tablet mouse tool is not', isStylusEvent(event({tool: K.MOUSE, device: T.TABLET_DEVICE})), false);
check('a tablet lens tool is not', isStylusEvent(event({tool: K.LENS, device: T.TABLET_DEVICE})), false);
check('no tool, a pen device', isStylusEvent(event({device: T.PEN_DEVICE})), true);
check('no tool, an eraser device', isStylusEvent(event({device: T.ERASER_DEVICE})), true);
check('no tool, a tablet device', isStylusEvent(event({device: T.TABLET_DEVICE})), true);
check('a mouse is not', isStylusEvent(event({device: T.POINTER_DEVICE})), false);
check('a finger (touchscreen) is not', isStylusEvent(event({device: T.TOUCHSCREEN_DEVICE})), false);
check('a keyboard is not', isStylusEvent(event({device: T.KEYBOARD_DEVICE})), false);
check('an event without a source is not', isStylusEvent(event({})), false);
// The decision never reads the device's name.
const named = {get_device_tool: () => null, get_source_device: () => ({get_device_type: () => T.POINTER_DEVICE, get_device_name: () => 'ELAN2513 Pen'})};
check('a mouse named like a pen is still a mouse', isStylusEvent(named), false);

imports.system.exit(failed ? 1 : 0);
