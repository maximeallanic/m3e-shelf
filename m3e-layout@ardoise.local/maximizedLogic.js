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
