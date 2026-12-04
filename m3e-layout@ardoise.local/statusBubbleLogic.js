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

// --- The tiles of the collapsed form (statusBubbleTiles.js) ----------------------------------------------------------------------
// Collapsed, the quick settings show ONE row of tiles one column wide (icon alone); expanded, every tile has the width the grid gave it
// (one column for an icon tile, two for the others), and the tiles that do not fit the first row are hidden. The grid keeps the layout of
// its expanded form all the time; the collapsed form is a pose each tile is moved into (a translation, a width), so that a tile moves
// from one pose to the other as the expanded amount goes from 0 to 1 and the Shell's layout never runs on the way.
// Boxes are {x, y, w, h} in the grid's coordinates. The "lead" of a box is its edge on the side the text starts: the left edge, or the
// right edge in a right-to-left session, where the layout mirrors its rows itself (nothing here reads a label or a direction of text).

export const leadOf = (box, rtl) => (rtl ? box.x + box.w : box.x);

// Where the layout would put the tiles if each one took one column: `expanded` is the boxes the layout gave them (in order, visible
// tiles only), `gridW` the grid's width, `columns` and `spacing` its columns and gaps ({column, row}). Returns, per tile, the box of its
// collapsed pose (`row`: the row it falls in; row 0 is the one that stays shown).
export function collapsedPlan({expanded, gridW, columns, spacing, rtl = false}) {
    if (expanded.length === 0)
        return [];
    const colW = (gridW - (columns - 1) * spacing.column) / columns;
    const top = Math.min(...expanded.map(b => b.y));
    const pitch = Math.max(...expanded.map(b => b.h)) + spacing.row;
    const cell = (col, row, h) => ({x: rtl ? gridW - (col + 1) * colW - col * spacing.column : col * (colW + spacing.column),
        y: top + row * pitch, w: colW, h, row});
    return expanded.map((box, i) => {
        const beyond = i - columns;
        return beyond < 0 ? cell(i, 0, box.h) : cell(beyond % columns, 1 + Math.floor(beyond / columns), box.h);
    });
}

// The pose of a tile at `amount` (0 collapsed, 1 expanded) between its two boxes, as what to write on the actor, whose own allocation
// is its expanded box laid out with its start aligned: a translation along x (the lead's travel), a translation along y and a width.
export function tilePose({collapsed, expanded, amount, rtl = false}) {
    const k = 1 - clamp01(amount);
    return {dx: k * (leadOf(collapsed, rtl) - leadOf(expanded, rtl)), dy: k * (collapsed.y - expanded.y),
        width: expanded.w + k * (collapsed.w - expanded.w)};
}

// How far the icon travels along x so that it stays centred on the tile as the tile narrows, while the title that sits beside it fades
// out (`effects` 0): the icon is laid out `pad` from the lead edge of the tile at its expanded width, and ends centred at `width`.
export function iconShift({width, iconW, pad, effects, rtl = false}) {
    const shift = (1 - clamp01(effects)) * ((width - iconW) / 2 - pad);
    return rtl ? -shift : shift;
}

// The first `columns` tiles stay shown when collapsed: a tile is hidden (it fades with the effects, outside the clipped height) when
// its row is not the first.
export const hiddenWhenCollapsed = plan => plan.row > 0;

// Where the expand control goes in the quick settings' system row: the index of the first button among the row's children (`flags`: per
// child, whether it is a button of the row), which is the screenshot one; -1 when the row has none.
export const rowSlot = flags => flags.indexOf(true);

// --- The notification list folding away when the last notification is gone (statusBubbleList.js) -----------------------------------
// The list shows nothing when it holds no notification (no placeholder: ChromeOS's tray has none either). It leaves by folding its
// height from `natural` (the height it had on screen) to 0 on the bubble's own motion; `amount` is 1 (whole) to 0 (gone). The height to
// request: always fixed, so that no frame of the fold lets the list take another height than the one it is folding from.
export const foldHeight = ({natural, amount}) => Math.max(0, Math.round(natural * clamp01(amount)));

// --- The notification list's scroll bar (statusBubbleScrollbar.js) ----------------------------------------------------------------
// St paints a scroll view's children in their order, and the Shell adds its content last: the overlay bar is painted under the cards.
// The Shell's own list leaves the bar a gutter (a 12 px end margin on .message-view); the bubble's list is as wide as the card's content,
// so its bar must be painted above the content instead. Given the children in paint order (back to front) and the bar: the bar when it
// must be raised above the last child, or null when it is already painted last or is not among the children.
export function barToRaise(children, bar) {
    const at = children.indexOf(bar);
    return at < 0 || at === children.length - 1 ? null : bar;
}
