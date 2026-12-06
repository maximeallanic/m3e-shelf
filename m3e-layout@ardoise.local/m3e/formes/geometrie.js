// Plane geometry helpers of the shape engine (m3e/formes/): points, epsilons, interpolation. Pure JavaScript, no GI.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (Utils.kt, Point.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project, https://developer.android.com/jetpack/androidx/releases/graphics
// (see ../../../../m3e-reference/SOURCES.md for the provenance of the references). A point is a plain {x, y}.

export const DISTANCE_EPSILON = 1e-4;
export const ANGLE_EPSILON = 1e-6;
export const TWO_PI = 2 * Math.PI;
// Kotlin's Float.MAX_VALUE and Float.MIN_VALUE (the smallest positive float, not the most negative one): the bounds
// of RoundedPolygon start from them, so a polygon entirely in negative coordinates keeps a maximum of about zero.
export const FLOAT_MAX = 3.4028234663852886e38;
export const FLOAT_MIN = 1.401298464324817e-45;

export const point = (x, y) => ({x, y});
export const minus = (a, b) => point(a.x - b.x, a.y - b.y);
export const plus = (a, b) => point(a.x + b.x, a.y + b.y);
export const times = (a, k) => point(a.x * k, a.y * k);
export const div = (a, k) => point(a.x / k, a.y / k);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const length = a => Math.sqrt(a.x * a.x + a.y * a.y);
export const lengthSquared = a => a.x * a.x + a.y * a.y;
// Quarter turn: (x, y) becomes (-y, x).
export const rotate90 = a => point(-a.y, a.x);
// True when `b` is clockwise of `a`.
export const clockwise = (a, b) => a.x * b.y - a.y * b.x > 0;

export const distance = (x, y) => Math.sqrt(x * x + y * y);
export const distanceSquared = (x, y) => x * x + y * y;
export const square = x => x * x;
export const interpolate = (start, stop, fraction) => (1 - fraction) * start + fraction * stop;
export const positiveModulo = (num, mod) => ((num % mod) + mod) % mod;

export function directionVector(x, y) {
    const d = distance(x, y);
    if (!(d > 0))
        throw new Error('Required distance greater than zero');
    return point(x / d, y / d);
}

export function direction(p) {
    const d = length(p);
    if (!(d > 0))
        throw new Error("Can't get the direction of a 0-length vector");
    return div(p, d);
}

export const radialToCartesian = (radius, angleRadians, center = point(0, 0)) =>
    point(Math.cos(angleRadians) * radius + center.x, Math.sin(angleRadians) * radius + center.y);

export const interpolatePoint = (a, b, fraction) =>
    point(interpolate(a.x, b.x, fraction), interpolate(a.y, b.y, fraction));

// True when `current` is a convex corner of the path previous -> current -> next.
export const convex = (previous, current, next) => clockwise(minus(current, previous), minus(next, current));
