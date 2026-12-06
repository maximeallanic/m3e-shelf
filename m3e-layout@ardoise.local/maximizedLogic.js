// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rule of the shelf's "maximized" background state (shelfBackground.js). No GNOME import, unit-tested.
// ShelfWidget::UpdateBackground (ash/shelf/shelf_widget.cc:488-498): the shelf's background has rounded top corners
// (radius shelf size / 2) except when a window is maximized, in app or in overview, where they are square.

// `windows`: [{normal, onShelfMonitor, showing, minimized, fullscreen, maximizedH, maximizedV, snapped}] of the active workspace.
// A window covers the shelf (the shelf's background turns square and opaque) when it is on the shelf's own monitor, shown, not
// minimized, and fullscreen, maximized in both directions or snapped to a side: ChromeOS counts a snapped window as a maximized
// one outside the tablet mode (ShelfLayoutManager::ComputeShelfBackgroundType, ash/shelf/shelf_layout_manager.cc: `maximized =
// in_split_view_mode || has_visible_snap_group || window_state == kMaximized`; read 2026-12-06).
export function coversShelf(windows) {
    return windows.some(w => w.normal && w.onShelfMonitor && w.showing && !w.minimized &&
        (w.fullscreen || (w.maximizedH && w.maximizedV) || w.snapped));
}

// Whether a window is snapped (tiled to a half): it spans the work area's whole height and is flush with its left or right edge
// without spanning its width. Mutter 51 gives no tile mode to read (Tiling Assistant, which the session runs, tiles by plain
// resizes), so it is the frame that says it. `frame`, `area`: {x, y, width, height}.
export function isSnapped(frame, area, tolerance = 2) {
    const full = frame.y <= area.y + tolerance && frame.y + frame.height >= area.y + area.height - tolerance;
    const left = frame.x <= area.x + tolerance;
    const right = frame.x + frame.width >= area.x + area.width - tolerance;
    return full && left !== right;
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
