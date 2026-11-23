// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// How a button opens its context menu, the way Shell 51 does it for an application icon (appDisplay.js, AppIcon._init):
// a Clutter.LongPressGesture and a secondary-button Clutter.ClickGesture, both added to the actor, both calling the menu.
// Shell 48 and older armed a GLib timeout from the button-press handler (AppIcon._setPopupTimeout); Shell 49 removed it for
// these gestures, so a button that still borrowed the timeout from AppIcon.prototype got nothing.
//
// The gestures see mouse and touch sequences alike (a long touch opens the menu, as on Android). A stylus is left to
// penLongPress.js, whose long press opens the radial tool ring: the long-press gesture refuses a stylus sequence
// (`should-handle-sequence`), the secondary click stays (the barrel button is a secondary click).
import Clutter from 'gi://Clutter';

import {isStylusEvent} from './penLongPress.js';

// The long press takes every sequence but a stylus's.
export const acceptsSequence = event => !isStylusEvent(event);

// `popup()` opens the menu. Returns the two gestures (already added to `actor`).
export function addContextMenuGestures(actor, popup) {
    const longPress = new Clutter.LongPressGesture();
    longPress.connect('should-handle-sequence', (_gesture, event) => acceptsSequence(event));
    longPress.connect('recognize', () => popup());
    actor.add_action(longPress);

    const rightClick = new Clutter.ClickGesture({
        required_button: Clutter.BUTTON_SECONDARY,
        recognize_on_press: true,
    });
    rightClick.connect('recognize', () => popup());
    actor.add_action(rightClick);

    return {longPress, rightClick};
}
