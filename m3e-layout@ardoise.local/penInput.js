// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// What the overlays read from a pointer or pen event.
import Clutter from 'gi://Clutter';

// Pressure in 0..1 from the event's axes, or null when the event carries none (a mouse, a finger, or a Mutter whose
// Clutter.Event.get_axes is not usable from GJS: its return is a bare gdouble*, no length annotation).
export function pressureOf(event) {
    let axes;
    try {
        axes = event.get_axes?.();
    } catch (_e) {
        return null;
    }
    if (!Array.isArray(axes) && !ArrayBuffer.isView(axes))
        return null;
    const p = axes[Clutter.InputAxis.PRESSURE];
    return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : null;
}
