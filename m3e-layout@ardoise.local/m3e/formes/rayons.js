// Rectangle with four independent corner radii: the shape of a widget that changes state (pressed, checked), the
// "route A" of the morphing spec (2026-11-17 §3.2). Pure, no gi:// import. Radii are in the CSS order: top-left,
// top-right, bottom-right, bottom-left, in logical px.
//
// The state of a morph is one progress p (0 = rest, 1 = target) on a spring, and the radii at p are the per-corner
// mix of two fixed sets: a reversal keeps the velocity of the progress (no per-corner bookkeeping) and the per-frame
// path (mixInto) allocates nothing: the caller owns the output array.

export const CORNERS = 4;

// A set of radii as a Float64Array of four.
export const radii = (a = 0, b = a, c = a, d = b) => Float64Array.of(a, b, c, d);

export function copyRadii(out, src) {
    for (let i = 0; i < CORNERS; i++)
        out[i] = src[i];
    return out;
}

export function sameRadii(a, b, epsilon = 1e-6) {
    for (let i = 0; i < CORNERS; i++) {
        if (Math.abs(a[i] - b[i]) > epsilon)
            return false;
    }
    return true;
}

// Largest radius difference between two sets (the distance a morph between them covers, in px).
export function span(a, b) {
    let d = 0;
    for (let i = 0; i < CORNERS; i++)
        d = Math.max(d, Math.abs(a[i] - b[i]));
    return d;
}

// Radii bounded the way CSS does (css-backgrounds-3 §5.5): when two radii of one side add up to more than the side,
// every radius is scaled down by the same factor, so that a 9999 px "pill" radius collapses to half the small side.
// Writes into `out` (may be `r` itself) and returns it.
export function bound(out, r, width, height) {
    let f = 1;
    if (width > 0 && height > 0) {
        const sums = [[r[0] + r[1], width], [r[3] + r[2], width], [r[0] + r[3], height], [r[1] + r[2], height]];
        for (const [sum, side] of sums) {
            if (sum > side)
                f = Math.min(f, side / sum);
        }
    }
    for (let i = 0; i < CORNERS; i++)
        out[i] = r[i] * f;
    return out;
}

// The pressed set of a rest set: each corner goes down to `pressed` and a corner that is already smaller stays
// (a button whose inner corners are square keeps them square).
export function pressedOf(out, rest, pressed) {
    for (let i = 0; i < CORNERS; i++)
        out[i] = Math.min(rest[i], pressed);
    return out;
}

// out = from + (to - from) * p, per corner; p may leave 0..1 (a spring overshoot), a radius never goes negative.
export function mixInto(out, from, to, p) {
    for (let i = 0; i < CORNERS; i++)
        out[i] = Math.max(0, from[i] + (to[i] - from[i]) * p);
    return out;
}

const px = v => v.toFixed(2);

// CSS value of border-radius for a set: one number when the four are equal (so the sheet-like text stays short and
// the corners are drawn by the single-radius path), the four otherwise. A corner at exactly 0 is written '0'.
export function cssRadii(r) {
    if (r[0] === r[1] && r[1] === r[2] && r[2] === r[3])
        return `${px(r[0])}px`;
    return `${r[0] ? `${px(r[0])}px` : '0'} ${r[1] ? `${px(r[1])}px` : '0'} ` +
        `${r[2] ? `${px(r[2])}px` : '0'} ${r[3] ? `${px(r[3])}px` : '0'}`;
}

// Visibility threshold of the progress spring for a morph that covers `distance` px: 0.05 px, as a fraction.
export const progressThreshold = (distance, visible = 0.05) => visible / Math.max(distance, 1);
