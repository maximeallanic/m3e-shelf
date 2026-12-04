// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the shelf <-> hotseat morph (FLIP: First, Last, Invert, Play). No GNOME import, unit-tested
// (tests/flipLogic.test.js). Rects are {x, y, width, height} in stage pixels, taken from get_transformed_extents.

const centre = (start, size) => start + size / 2;
const ratio = (before, after) => (after === 0 ? 1 : before / after);
const finite = rect => ['x', 'y', 'width', 'height'].every(k => Number.isFinite(rect[k]));

// The transform (pivot at the centre) that shows an actor laid out at `after` where `before` was. `shift` is a
// translation an ancestor carries that `after` does not include (rects measured with get_transformed_extents already
// include it: then none).
export function flipTransform(before, after, shift = {x: 0, y: 0}) {
    // A rect that is not a number (an actor read before it was allocated, or while it is destroyed) gives no transform:
    // a NaN scale or translation would be handed to the allocation of the actor and of every ancestor.
    if (!finite(before) || !finite(after))
        return {scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0};
    return {
        scale_x: ratio(before.width, after.width),
        scale_y: ratio(before.height, after.height),
        translation_x: centre(before.x, before.width) - centre(after.x, after.width) - shift.x,
        translation_y: centre(before.y, before.height) - centre(after.y, after.height) - shift.y,
    };
}

// The slide of the shelf that keeps its edge facing the screen centre where it was: a shelf anchored at the bottom
// of the screen grows by getting its bottom edge up, so it starts `after.height - before.height` lower, its top
// edge on the old one, and its visible part is the old shelf's. Its background, shadow and blur follow panelBox's
// translation by themselves.
export function growSlide(before, after) {
    return {x: before.x - after.x, y: before.y - after.y};
}

// Whether a rect change is worth a spring (sub-pixel rounding of a relayout is not).
export function moved(before, after, epsilon = 0.5) {
    if (!finite(before) || !finite(after))
        return false;
    return ['x', 'y', 'width', 'height'].some(k => Math.abs(before[k] - after[k]) > epsilon);
}

// The part of the screen the live shelf must show through the capture of m3e-motion's screen hold: the band of the
// monitor the shelf may occupy before or after the morph (the taller of the two, from the screen's edge).
export function bandHeight(before, after, monitor) {
    const bottom = monitor.y + monitor.height;
    return Math.ceil(Math.max(bottom - Math.min(before.y, after.y), 0));
}

// The home screen's background state: a desktop with no normal window shown on it (hotseatHome.js). The overview is not in it: its
// own progress takes the background away (m3e-motion), a class flipped at its first frame would fade on a clock of its own.
export function isHome({windows}) {
    return !windows.some(w => w.normal && !w.minimized);
}

// Remembers `value` for `actor` in `table` until the actor is destroyed. The taskbar rebuilds its items while the shelf
// morphs, so an actor can be gone before the end of the run puts its state back: it is dropped from the table then, never
// touched (GJS throws "already disposed" on a property set of a destroyed actor). A second call for the same actor keeps
// the first value (the state before the morph).
export function remember(table, actor, value) {
    if (table.has(actor))
        return;
    table.set(actor, value);
    actor.connect('destroy', () => table.delete(actor));
}
