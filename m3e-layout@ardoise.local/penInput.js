// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// What the overlays read from a pointer or pen event.
import Clutter from 'gi://Clutter';

import {pressureFromAxes} from './penLogic.js';

// Pressure in 0..1 from the event's axes, or null when the event carries none (a mouse, a finger, a tool without a pressure
// axis, or a Mutter whose Clutter.Event.get_axes GJS cannot read: before the local patch that annotates its return with
// `(array length=n_axes)`, the return was a bare gdouble* and GJS got no array; the ink then keeps its steady width).
export function pressureOf(event) {
    let axes, tool;
    try {
        axes = event.get_axes?.();
        tool = event.get_device_tool?.() ?? null;
    } catch (_e) {
        return null;
    }
    const toolHasPressure = tool === null || (tool.get_axes() & Clutter.InputAxisFlags.PRESSURE) !== 0;
    return pressureFromAxes(axes, Clutter.InputAxis.PRESSURE, toolHasPressure);
}
