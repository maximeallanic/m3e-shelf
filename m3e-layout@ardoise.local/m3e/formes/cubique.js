// Cubic Bézier segment of a shape outline: eight numbers [anchor0X, anchor0Y, control0X, control0Y, control1X,
// control1Y, anchor1X, anchor1Y].
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (Cubic.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project. Only the parts the engine uses: construction, point on the curve,
// split, reverse, bounds, transform, straight line and circular arc.

import {DISTANCE_EPSILON, directionVector, distance, dot, interpolate, point, rotate90} from './geometrie.js';

const zeroIsh = value => Math.abs(value) < DISTANCE_EPSILON;

export class Cubic {
    // `points`: eight numbers; the array is kept, not copied (callers hand over a fresh one).
    constructor(points) {
        if (points.length !== 8)
            throw new Error('Points array size should be 8');
        this.points = points;
    }

    get anchor0X() { return this.points[0]; }
    get anchor0Y() { return this.points[1]; }
    get control0X() { return this.points[2]; }
    get control0Y() { return this.points[3]; }
    get control1X() { return this.points[4]; }
    get control1Y() { return this.points[5]; }
    get anchor1X() { return this.points[6]; }
    get anchor1Y() { return this.points[7]; }

    static fromPoints(anchor0, control0, control1, anchor1) {
        return new Cubic([anchor0.x, anchor0.y, control0.x, control0.y, control1.x, control1.y, anchor1.x, anchor1.y]);
    }

    // Degenerate cubic sitting on one point.
    static empty(x0, y0) {
        return new Cubic([x0, y0, x0, y0, x0, y0, x0, y0]);
    }

    static straightLine(x0, y0, x1, y1) {
        return new Cubic([x0, y0, interpolate(x0, x1, 1 / 3), interpolate(y0, y1, 1 / 3),
            interpolate(x0, x1, 2 / 3), interpolate(y0, y1, 2 / 3), x1, y1]);
    }

    // Arc of the circle of centre (centerX, centerY) from (x0, y0) to (x1, y1), as one cubic.
    static circularArc(centerX, centerY, x0, y0, x1, y1) {
        const p0d = directionVector(x0 - centerX, y0 - centerY);
        const p1d = directionVector(x1 - centerX, y1 - centerY);
        const rotatedP0 = rotate90(p0d);
        const rotatedP1 = rotate90(p1d);
        const isClockwise = dot(rotatedP0, point(x1 - centerX, y1 - centerY)) >= 0;
        const cosa = dot(p0d, p1d);
        if (cosa > 0.999)
            return Cubic.straightLine(x0, y0, x1, y1);
        const k = distance(x0 - centerX, y0 - centerY) * 4 / 3 *
            (Math.sqrt(2 * (1 - cosa)) - Math.sqrt(1 - cosa * cosa)) / (1 - cosa) * (isClockwise ? 1 : -1);
        return new Cubic([x0, y0, x0 + rotatedP0.x * k, y0 + rotatedP0.y * k,
            x1 - rotatedP1.x * k, y1 - rotatedP1.y * k, x1, y1]);
    }

    pointOnCurve(t) {
        const u = 1 - t;
        const p = this.points;
        return point(
            p[0] * (u * u * u) + p[2] * (3 * t * u * u) + p[4] * (3 * t * t * u) + p[6] * (t * t * t),
            p[1] * (u * u * u) + p[3] * (3 * t * u * u) + p[5] * (3 * t * t * u) + p[7] * (t * t * t));
    }

    zeroLength() {
        return Math.abs(this.anchor0X - this.anchor1X) < DISTANCE_EPSILON &&
            Math.abs(this.anchor0Y - this.anchor1Y) < DISTANCE_EPSILON;
    }

    // Extremum of one axis (index 0 for x, 1 for y) over the curve, folded into [min, max].
    _axisExtent(axis, min, max) {
        const p = this.points;
        const a0 = p[axis], c0 = p[2 + axis], c1 = p[4 + axis], a1 = p[6 + axis];
        const qa = -a0 + 3 * c0 - 3 * c1 + a1;
        const qb = 2 * a0 - 4 * c0 + 2 * c1;
        const qc = -a0 + c0;
        const roots = [];
        if (zeroIsh(qa)) {
            if (qb !== 0)
                roots.push(2 * qc / (-2 * qb));
        } else {
            const disc = qb * qb - 4 * qa * qc;
            if (disc >= 0) {
                roots.push((-qb + Math.sqrt(disc)) / (2 * qa));
                roots.push((-qb - Math.sqrt(disc)) / (2 * qa));
            }
        }
        for (const t of roots) {
            if (t >= 0 && t <= 1) {
                const v = axis === 0 ? this.pointOnCurve(t).x : this.pointOnCurve(t).y;
                if (v < min)
                    min = v;
                if (v > max)
                    max = v;
            }
        }
        return [min, max];
    }

    // [minX, minY, maxX, maxY] of the curve; `approximate` takes the box of the four control points instead.
    calculateBounds(approximate = false) {
        if (this.zeroLength())
            return [this.anchor0X, this.anchor0Y, this.anchor0X, this.anchor0Y];
        const minX = Math.min(this.anchor0X, this.anchor1X);
        const minY = Math.min(this.anchor0Y, this.anchor1Y);
        const maxX = Math.max(this.anchor0X, this.anchor1X);
        const maxY = Math.max(this.anchor0Y, this.anchor1Y);
        if (approximate) {
            return [Math.min(minX, this.control0X, this.control1X), Math.min(minY, this.control0Y, this.control1Y),
                Math.max(maxX, this.control0X, this.control1X), Math.max(maxY, this.control0Y, this.control1Y)];
        }
        const [x0, x1] = this._axisExtent(0, minX, maxX);
        const [y0, y1] = this._axisExtent(1, minY, maxY);
        return [x0, y0, x1, y1];
    }

    // The two cubics that make this one, cut at parameter t.
    split(t) {
        const u = 1 - t;
        const mid = this.pointOnCurve(t);
        const p = this.points;
        return [
            new Cubic([p[0], p[1], p[0] * u + p[2] * t, p[1] * u + p[3] * t,
                p[0] * (u * u) + p[2] * (2 * u * t) + p[4] * (t * t), p[1] * (u * u) + p[3] * (2 * u * t) + p[5] * (t * t),
                mid.x, mid.y]),
            new Cubic([mid.x, mid.y, p[2] * (u * u) + p[4] * (2 * u * t) + p[6] * (t * t),
                p[3] * (u * u) + p[5] * (2 * u * t) + p[7] * (t * t), p[4] * u + p[6] * t, p[5] * u + p[7] * t,
                p[6], p[7]]),
        ];
    }

    reverse() {
        const p = this.points;
        return new Cubic([p[6], p[7], p[4], p[5], p[2], p[3], p[0], p[1]]);
    }

    // Cubic whose points went through `f(x, y) -> {x, y}`.
    transformed(f) {
        const out = new Array(8);
        for (let i = 0; i < 8; i += 2) {
            const r = f(this.points[i], this.points[i + 1]);
            out[i] = r.x;
            out[i + 1] = r.y;
        }
        return new Cubic(out);
    }
}
