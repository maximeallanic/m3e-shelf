// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Placement of the launcher (pure functions, no Shell import: unit-testable). Rectangles are {x, y, width, height}
// in stage pixels.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Bubble: sits inside the work area (the monitor minus the shelf), against the edge nearest to `source` (the launcher
// button), and at the work area's left edge, `margin` in (right edge in RTL): where ChromeOS puts it whatever the button's
// place (AppListBubblePresenter::ComputeBubbleBounds). Without a source it takes the bottom corner.
// Returns the bubble rectangle and the pivot (0..1 of the bubble) its scale grows from: the button's centre.
export function bubbleRect({work, source, width, height, margin, rtl = false}) {
    const w = Math.min(width, work.width - 2 * margin);
    const h = Math.min(height, work.height - 2 * margin);
    const centre = source ? {x: source.x + source.width / 2, y: source.y + source.height / 2}
        : {x: rtl ? work.x + work.width : work.x, y: work.y + work.height};
    const top = centre.y < work.y + work.height / 2;
    const x = rtl ? work.x + work.width - w - margin : work.x + margin;
    const y = top ? work.y + margin : work.y + work.height - h - margin;
    return {
        rect: {x, y, width: w, height: h},
        pivot: {x: clamp((centre.x - x) / w, 0, 1), y: top ? 0 : 1},
    };
}

// Number of grid columns for a full screen launcher of the given width.
export function fullscreenColumns(width, tileWidth, side = 96, min = 4, max = 8) {
    return clamp(Math.floor((width - side) / tileWidth), min, max);
}
