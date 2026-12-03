// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the pen menu's ring (no Clutter, no St: node --test m3e-layout@ardoise.local/tests).
//
// The ring is an M3E original: round items of ITEM_SIZE on a circle of RING_RADIUS around the press point of the pen,
// the first item at the top, the others clockwise (counter-clockwise in a right-to-left session: the order is mirrored).
// Near an edge of the monitor the circle no longer fits: the items then spread over the widest arc that does fit (a fan),
// and when even that is too narrow for the items not to touch, the ring slides away from the nearest edge (along the one axis,
// so that it stays centred on the press point across that axis) until it is wide enough, and along the other axis only if that fails.
// It never leaves the monitor: every item keeps EDGE from its edges.
//
// Numbers (contract/tokens/shelf.json, component.shelf.pen-menu-*; lint L12 checks them):
export const RING_RADIUS = 96;   // pen-menu-radius
export const ITEM_SIZE = 48;     // pen-menu-item
export const EDGE = 8;           // pen-menu-edge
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

// Where the items stand. `center`: the press point; `bounds`: the monitor {x, y, width, height}. Returns
// `axis` ('x' or 'y'): the axis the ring slides along first (the one across the shelf), the nearest edge's by default. Returns
// {center, kind: 'ring'|'fan', items: [{x, y}]} with each item's centre in the monitor's coordinates, item i = tool i.
export function ringLayout({center, count, bounds, rtl = false, axis = null, radius = RING_RADIUS, item = ITEM_SIZE, edge = EDGE, gap = ITEM_GAP}) {
    const half = item / 2;
    const zone = {x1: bounds.x + edge + half, y1: bounds.y + edge + half,
        x2: bounds.x + bounds.width - edge - half, y2: bounds.y + bounds.height - edge - half};
    const step = Math.min(360 / count, 360);
    const need = count > 1 ? (count - 1) * minStep(radius, item, gap) : 0;
    let cx = center.x;
    let cy = center.y;
    const toward = {x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2};
    let arc = widestArc(cx, cy, zone, radius);
    const short = a => !a || (a.span < 360 && a.span < need);
    // Slide, a few px at a time, until the arc holds the items apart. The press point is the launcher button's centre, which
    // stands on the shelf's axis: the ring slides first along the axis that leaves the nearest edge, so that it stays centred on
    // the button across the shelf; only when that is not enough does it also slide along the edge (the diagonal toward the middle).
    const along = axis ?? [['x', cx - bounds.x], ['x', bounds.x + bounds.width - cx], ['y', cy - bounds.y], ['y', bounds.y + bounds.height - cy]]
        .reduce((a, b) => (b[1] < a[1] ? b : a))[0];
    for (const slide of [along, null]) {
        for (let n = 0; n < 400 && short(arc); n++) {
            const dx = slide === 'y' ? 0 : toward.x - cx;
            const dy = slide === 'x' ? 0 : toward.y - cy;
            const len = Math.hypot(dx, dy);
            if (len === 0)
                break;
            const move = Math.min(4, len);
            cx += dx / len * move;
            cy += dy / len * move;
            arc = widestArc(cx, cy, zone, radius);
        }
    }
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
        items.push({x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a)});
    }
    return {center: {x: cx, y: cy}, kind: ring ? 'ring' : 'fan', items};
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
