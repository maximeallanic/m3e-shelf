// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// The context-menu gestures of a button, with Mutter's real Clutter gestures (no Shell, no display):
//   GI_TYPELIB_PATH=/usr/lib/x86_64-linux-gnu/mutter-51 LD_LIBRARY_PATH=/usr/lib/x86_64-linux-gnu/mutter-51 gjs -m tests/contextMenuGestures.test.js
import 'gi://Clutter?version=51';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import {acceptsSequence, addContextMenuGestures} from '../src/contextMenuGestures.js';

let failed = 0;
const check = (name, got, want) => {
    if (got !== want) {
        failed++;
        printerr(`FAIL ${name}: got ${got}, want ${want}`);
    } else {
        print(`ok   ${name}`);
    }
};

const actions = [];
const actor = {add_action: a => actions.push(a)};
let opened = 0;
const {longPress, rightClick} = addContextMenuGestures(actor, () => opened++);

check('both gestures are added to the actor', actions.length === 2 && actions[0] === longPress && actions[1] === rightClick, true);
check('the first is a long press gesture', longPress instanceof Clutter.LongPressGesture, true);
check('the second is a click gesture', rightClick instanceof Clutter.ClickGesture, true);
check('the click gesture answers the secondary button only', rightClick.required_button, Clutter.BUTTON_SECONDARY);
check('the right click opens the menu on press, as an application icon does', rightClick.recognize_on_press, true);

longPress.emit('recognize');
rightClick.emit('recognize');
check('each gesture opens the menu once when it recognizes', opened, 2);

// The stylus filter: the long press has a handler on should-handle-sequence, the right click has none (the barrel button
// of a pen is a secondary click and must open the menu).
const sig = GObject.signal_lookup('should-handle-sequence', Clutter.Gesture.$gtype);
check('the long press refuses some sequences itself', GObject.signal_has_handler_pending(longPress, sig, 0, false), true);
check('the right click refuses none', GObject.signal_has_handler_pending(rightClick, sig, 0, false), false);

const T = Clutter.InputDeviceType;
const K = Clutter.InputDeviceToolType;
const event = ({device = null, tool = null}) => ({
    get_device_tool: () => tool === null ? null : {get_tool_type: () => tool},
    get_source_device: () => device === null ? null : {get_device_type: () => device},
});
check('the long press takes a mouse sequence', acceptsSequence(event({device: T.POINTER_DEVICE})), true);
check('the long press takes a touch sequence', acceptsSequence(event({device: T.TOUCHSCREEN_DEVICE})), true);
check('the long press takes a tablet mouse tool', acceptsSequence(event({tool: K.MOUSE, device: T.TABLET_DEVICE})), true);
check('the long press leaves a pen to the ring', acceptsSequence(event({tool: K.PEN, device: T.TABLET_DEVICE})), false);

imports.system.exit(failed ? 1 : 0);
