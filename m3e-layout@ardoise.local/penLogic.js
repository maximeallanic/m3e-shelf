// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the pen menu's ring (no Clutter, no St: node --test m3e-layout@ardoise.local/tests).
//
// The ring is an M3E original: round items of ITEM_SIZE on a circle of RING_RADIUS around the press point of the pen,
// the first item at the top, the others clockwise (counter-clockwise in a right-to-left session: the order is mirrored).
// Near an edge of the monitor the circle no longer fits: the items then spread over the widest arc that does fit (a fan) around the
// same centre, the launcher button's, and when that arc is too narrow for the items not to touch the circle grows until it is wide
// enough. The centre never moves, so the fan always opens from the launcher button, on every shelf side and monitor.
// Every item keeps EDGE from the monitor's edges.
//
// Numbers (contract/tokens/shelf.json, component.shelf.pen-menu-*; lint L12 checks them):
export const RING_RADIUS = 96;   // pen-menu-radius
export const ITEM_SIZE = 48;     // pen-menu-item
export const EDGE = 8;           // pen-menu-edge
// The circle grows by RADIUS_STEP while the arc that fits on the monitor is too narrow, and never beyond RING_RADIUS_MAX.
export const RING_RADIUS_MAX = 480;
const RADIUS_STEP = 4;
// Least clear space between two neighbouring items on the ring (their rims), so that a stylus's tip lands on one only.
export const ITEM_GAP = 8;

const RAD = Math.PI / 180;
const TOP = -90;   // degrees; y grows downward, so angles grow clockwise on the screen

// Least angle, in degrees, between two neighbouring items that keeps ITEM_GAP between their rims.
export function minStep(radius = RING_RADIUS, item = ITEM_SIZE, gap = ITEM_GAP) {
    return 2 * Math.asin(Math.min(1, (item + gap) / (2 * radius))) / RAD;
}

function fits(cx, cy, angle, zone, radius) {
    const x = cx + radius * Math.cos(angle * RAD);
    const y = cy + radius * Math.sin(angle * RAD);
    return x >= zone.x1 - 1e-6 && x <= zone.x2 + 1e-6 && y >= zone.y1 - 1e-6 && y <= zone.y2 + 1e-6;
}

// The widest run of whole degrees (circular, 0..359 from TOP) where an item's centre stays in `zone`.
// Returns {start, span} in degrees (span 360: the whole circle), or null when no angle fits.
function widestArc(cx, cy, zone, radius) {
    const ok = [];
    for (let d = 0; d < 360; d++)
        ok.push(fits(cx, cy, TOP + d, zone, radius));
    if (ok.every(Boolean))
        return {start: 0, span: 360};
    if (!ok.some(Boolean))
        return null;
    let best = null;
    // Start the scan at a failing angle so that no run wraps around the scan's end.
    const from = ok.indexOf(false);
    let runStart = -1;
    for (let k = 1; k <= 360; k++) {
        const d = (from + k) % 360;
        if (ok[d] && runStart < 0)
            runStart = d;
        if ((!ok[d] || k === 360) && runStart >= 0) {
            const end = ok[d] ? d : (d + 359) % 360;
            const span = (end - runStart + 360) % 360;
            if (!best || span > best.span)
                best = {start: runStart, span};
            runStart = -1;
        }
    }
    return best;
}

// Where the items stand. `center`: the point the ring opens from (the launcher button's centre); `bounds`: the monitor
// {x, y, width, height}. The centre never moves: the items stand on a circle around it. In the open that circle is whole. Near an
// edge only an arc of it stays on the monitor: the items then spread over that arc, and when the arc is too narrow for them not
// to touch, the circle grows (RADIUS_STEP at a time, up to RING_RADIUS_MAX) until its arc holds them. The ring never slides.
// Returns {center, radius, kind: 'ring'|'fan', items: [{x, y}]} with each item's centre in the monitor's coordinates, item i = tool i.
export function ringLayout({center, count, bounds, rtl = false, radius = RING_RADIUS, item = ITEM_SIZE, edge = EDGE, gap = ITEM_GAP}) {
    const half = item / 2;
    const zone = {x1: bounds.x + edge + half, y1: bounds.y + edge + half,
        x2: bounds.x + bounds.width - edge - half, y2: bounds.y + bounds.height - edge - half};
    const step = Math.min(360 / count, 360);
    const cx = center.x;
    const cy = center.y;
    const need = r => (count > 1 ? (count - 1) * minStep(r, item, gap) : 0);
    const short = (a, r) => !a || (a.span < 360 && a.span < need(r));
    // The smallest circle whose arc holds the items apart; when none does (a tiny monitor) the roomiest one found.
    let r = radius;
    let arc = widestArc(cx, cy, zone, r);
    let best = {r, arc};
    const room = c => (c.arc ? Math.min(c.arc.span, 360) - need(c.r) : -Infinity);
    while (short(arc, r) && r < RING_RADIUS_MAX) {
        r += RADIUS_STEP;
        arc = widestArc(cx, cy, zone, r);
        if (room({r, arc}) > room(best))
            best = {r, arc};
    }
    if (short(arc, r))
        ({r, arc} = best);
    const angles = [];
    if (!arc || arc.span >= 360) {
        for (let k = 0; k < count; k++)
            angles.push(TOP + k * step);
    } else {
        const gapAngle = count > 1 ? Math.min(step, arc.span / (count - 1)) : 0;
        const first = TOP + arc.start + (arc.span - gapAngle * (count - 1)) / 2;
        for (let k = 0; k < count; k++)
            angles.push(first + k * gapAngle);
    }
    const ring = !arc || arc.span >= 360;
    // Slot k -> tool: clockwise from the top (or from the arc's start) in LTR; mirrored in RTL.
    const slotOf = i => !rtl ? i : (ring ? (count - i) % count : count - 1 - i);
    const items = [];
    for (let i = 0; i < count; i++) {
        const a = angles[slotOf(i)] * RAD;
        items.push({x: cx + r * Math.cos(a), y: cy + r * Math.sin(a)});
    }
    return {center: {x: cx, y: cy}, radius: r, kind: ring ? 'ring' : 'fan', items};
}

// The tool the keyboard moves to. Right/Down go to the next one and Left/Up to the previous one, Left and Right swapping in
// a right-to-left session; Home and End jump to the ends. `key` is a Clutter key name ('Right', 'Left', ...).
export function nextIndex(index, key, count, rtl = false) {
    const forward = rtl ? ['Left', 'Down', 'Tab'] : ['Right', 'Down', 'Tab'];
    const backward = rtl ? ['Right', 'Up', 'ISO_Left_Tab'] : ['Left', 'Up', 'ISO_Left_Tab'];
    if (key === 'Home')
        return 0;
    if (key === 'End')
        return count - 1;
    if (forward.includes(key))
        return (index + 1) % count;
    if (backward.includes(key))
        return (index - 1 + count) % count;
    return index;
}

// Ink: width in px of a stroke at a given pressure (0..1), or null when the input has none (mouse, finger).
export const MIN_WIDTH = 1.5;   // at the lightest touch
export const MAX_WIDTH = 6;     // at full pressure
export const STEADY_WIDTH = 3;  // no pressure

// Pressure in 0..1 out of the axes array of an event (Clutter.Event.get_axes, indexed by Clutter.InputAxis), or null when the
// event has none: no array (a mouse, a finger, or a Mutter whose get_axes GJS cannot read), an array too short for the index, a
// value that is not a number, or a tool that reports no pressure (the array is zero-filled for every axis a tool lacks, and a
// 0 would read as the lightest touch).
export function pressureFromAxes(axes, index, toolHasPressure = true) {
    if (!toolHasPressure || !(Array.isArray(axes) || ArrayBuffer.isView(axes)) || axes.length <= index)
        return null;
    const p = axes[index];
    return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : null;
}

export function strokeWidth(pressure) {
    return pressure === null ? STEADY_WIDTH : MIN_WIDTH + (MAX_WIDTH - MIN_WIDTH) * Math.min(1, Math.max(0, pressure));
}

// Where an item's label stands: outward from the ring's centre, past the item, kept inside the monitor.
// `size`: {width, height} of the label. Returns its top-left corner.
export function labelPosition({center, item, size, bounds, itemSize = ITEM_SIZE, edge = EDGE, gap = ITEM_GAP}) {
    let dx = item.x - center.x;
    let dy = item.y - center.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const reach = itemSize / 2 + gap + Math.abs(dx) * size.width / 2 + Math.abs(dy) * size.height / 2;
    const cx = item.x + dx * reach;
    const cy = item.y + dy * reach;
    const x = Math.min(Math.max(cx - size.width / 2, bounds.x + edge), bounds.x + bounds.width - edge - size.width);
    const y = Math.min(Math.max(cy - size.height / 2, bounds.y + edge), bounds.y + bounds.height - edge - size.height);
    return {x, y};
}

// Drops, in place, the points of a laser trail older than `ttl` ms (they are in time order, so the old ones are at the front).
// Returns the array. One splice per frame instead of a new list.
export function pruneTrail(points, now, ttl) {
    let old = 0;
    while (old < points.length && now - points[old].t >= ttl)
        old++;
    if (old)
        points.splice(0, old);
    return points;
}
