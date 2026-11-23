// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the status bubble's height (statusBubble.js): the bubble stacks the notification list and the quick settings
// in one card that must fit the work area; what yields first is the notification list (it scrolls), then whatever the Shell's own
// scrolling (qsScroll.js) cuts. No GNOME import, unit-tested (tests/statusBubbleLogic.test.mjs).
// All lengths are in the same unit (actor pixels).

// The notification list never shrinks below this (a card and a half of the Shell's list, logical px): below it the
// bubble overflows and the quick settings' own scrolling takes the rest, rather than leaving a slit of list.
export const LIST_MIN = 120;

// The largest height the notification list may take: what the card's content may hold (`available`, the card's own
// max-height, or null when none is set) minus what the other cards need at their natural height. Null `available`
// leaves the list unbounded (the list then grows with its notifications, the work area bounds the whole popup).
export function listMax({available, others, min = LIST_MIN}) {
    if (available == null || !Number.isFinite(available) || available <= 0)
        return null;
    return Math.max(min, Math.floor(available - others));
}

// The card's content height when nothing bounds it: the work area less a gap above the shelf and one at the top.
export function contentLimit({workAreaHeight, gap, chrome}) {
    return workAreaHeight - 2 * gap - chrome;
}

// --- The quick settings' collapsed and expanded forms (statusBubbleExpand.js) ---------------------------------------------------
// ChromeOS's UnifiedSystemTrayView (Chromium 108, ash/system/unified): one expanded amount between 0 (collapsed) and 1 (expanded)
// drives the height of the quick settings, linearly between the two (CalculatePreferredSize), the sliders and the tiles under the
// first row fading out as the visible height crosses them (UnifiedSlidersContainerView::UpdateOpacity); a drag follows the finger and
// a release settles on the nearer end (UnifiedSystemTrayController::EndDrag: expanded above 0.5), a fling on the side of its direction
// (up expands). No GNOME import, unit-tested (tests/statusBubbleLogic.test.mjs). All lengths are in the same unit (actor pixels).

export const clamp01 = v => Math.min(1, Math.max(0, v));

// Height of the quick settings at `amount` of expansion.
export const heightAt = ({collapsed, expanded, amount}) => collapsed + (expanded - collapsed) * clamp01(amount);

// Bottom edge of the collapsed form: everything above the first row of tiles and that row. `items`: [{y, bottom, tile}] in the
// grid's coordinates; the first row is the tiles that share the smallest y (within `tolerance`). With no tile: the whole grid.
export function collapsedBottom(items, tolerance = 1) {
    const tiles = items.filter(i => i.tile);
    if (tiles.length === 0)
        return Math.max(0, ...items.map(i => i.bottom));
    const top = Math.min(...tiles.map(i => i.y));
    return Math.max(...items.filter(i => !i.tile || i.y <= top + tolerance).map(i => i.bottom));
}

// Opacity of a child of the grid while `visible` px of it are shown: 1 above the line, 0 under it, in between the share of the
// child that is above it.
export function childOpacity({y, bottom, visible}) {
    if (y >= visible)
        return 0;
    if (bottom <= visible)
        return 1;
    return clamp01((visible - y) / (bottom - y));
}

// The expanded amount under a finger: it started at `from` (1 when the bubble was expanded) and moved by the distance the finger has
// covered upward, over the range between the two forms (a finger that goes up expands).
export function dragAmount({from, startY, y, range}) {
    if (!(range > 0))
        return from;
    return clamp01(from + (startY - y) / range);
}

// Where a released drag settles: 1 or 0. A fling (velocity in px/s, negative upward) decides on its direction, a slow release on
// the half-way point (UnifiedSystemTrayController::EndDrag, Fling).
export function settle({amount, velocity = 0, flingMin = 300}) {
    if (Math.abs(velocity) >= flingMin)
        return velocity < 0 ? 1 : 0;
    return amount > 0.5 ? 1 : 0;
}
