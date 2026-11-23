// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rule of the shelf's "maximized" background state (shelfBackground.js). No GNOME import, unit-tested.
// ShelfWidget::UpdateBackground (ash/shelf/shelf_widget.cc:488-498): the shelf's background has rounded top corners
// (radius shelf size / 2) except when a window is maximized, in app or in overview, where they are square.

// `windows`: [{normal, primary, showing, minimized, fullscreen, maximizedH, maximizedV}] of the active workspace.
export function coversShelf(windows) {
    return windows.some(w => w.normal && w.primary && w.showing && !w.minimized &&
        (w.fullscreen || (w.maximizedH && w.maximizedV)));
}

// Which screen edges the shelf's box lies on, left and right (physical edges: the shelf is docked at the bottom, so its bottom
// side always lies on the third): a corner of the shelf is round only when none of its two sides is on a screen edge, so the
// side corners of a shelf that reaches the monitor's left or right edge are square. `shelf`, `monitor`: {x, width}.
export function touchedEdges(shelf, monitor, tolerance = 1) {
    return {
        left: shelf.x <= monitor.x + tolerance,
        right: shelf.x + shelf.width >= monitor.x + monitor.width - tolerance,
    };
}
