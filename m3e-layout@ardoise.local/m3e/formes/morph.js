// Morph between two RoundedPolygons: both outlines are cut into the same number of cubics, matched pair by pair, and
// any progress in between is the interpolation of each pair. The per-frame path (interpolate) allocates nothing:
// the matched cubics live in two Float32Arrays built once, and the caller owns the output buffer.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (Morph.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project. progress may leave 0..1 (spring overshoot).

import {featureMapper} from './appariement.js';
import {ANGLE_EPSILON, positiveModulo} from './geometrie.js';
import {LengthMeasurer, measurePolygon} from './mesure.js';

// Pairs of cubics [startCubic, endCubic] that describe the same stretch of both outlines.
export function matchCubics(p1, p2) {
    const measured1 = measurePolygon(new LengthMeasurer(), p1);
    const measured2 = measurePolygon(new LengthMeasurer(), p2);
    const doubleMapper = featureMapper(measured1.features, measured2.features);
    const polygon2CutPoint = doubleMapper.map(0);
    const bs1 = measured1;
    const bs2 = measured2.cutAndShift(polygon2CutPoint);
    const ret = [];
    let i1 = 0;
    let i2 = 0;
    let b1 = bs1.cubics[i1++] || null;
    let b2 = bs2.cubics[i2++] || null;
    while (b1 && b2) {
        const b1a = i1 === bs1.size ? 1 : b1.endOutlineProgress;
        const b2a = i2 === bs2.size ? 1 :
            doubleMapper.mapBack(positiveModulo(b2.endOutlineProgress + polygon2CutPoint, 1));
        const minb = Math.min(b1a, b2a);
        let seg1;
        let newb1;
        if (b1a > minb + ANGLE_EPSILON) {
            [seg1, newb1] = b1.cutAtProgress(minb);
        } else {
            seg1 = b1;
            newb1 = bs1.cubics[i1++] || null;
        }
        let seg2;
        let newb2;
        if (b2a > minb + ANGLE_EPSILON) {
            [seg2, newb2] = b2.cutAtProgress(positiveModulo(doubleMapper.map(minb) - polygon2CutPoint, 1));
        } else {
            seg2 = b2;
            newb2 = bs2.cubics[i2++] || null;
        }
        ret.push([seg1.cubic, seg2.cubic]);
        b1 = newb1;
        b2 = newb2;
    }
    if (b1 !== null || b2 !== null)
        throw new Error("Expected both Polygon's Cubic to be fully matched");
    return ret;
}

export class Morph {
    constructor(start, end) {
        this.start = start;
        this.end = end;
        const match = matchCubics(start, end);
        this.cubicCount = match.length;
        this.from = new Float32Array(match.length * 8);
        this.to = new Float32Array(match.length * 8);
        match.forEach(([a, b], i) => {
            this.from.set(a.points, i * 8);
            this.to.set(b.points, i * 8);
        });
    }

    // Size of the buffer interpolate() fills: 8 numbers per cubic.
    get bufferLength() { return this.cubicCount * 8; }

    // Writes the cubics at `progress` into `out` (a Float32Array of at least bufferLength), closing the outline on the
    // first anchor like Morph.asCubics. Allocation-free.
    interpolate(progress, out) {
        const n = this.cubicCount * 8;
        const from = this.from;
        const to = this.to;
        const q = 1 - progress;
        for (let i = 0; i < n; i++)
            out[i] = q * from[i] + progress * to[i];
        out[n - 2] = out[0];
        out[n - 1] = out[1];
        return out;
    }

    // The same cubics as an array of eight-number arrays (allocates: for tests and one-off use).
    asCubics(progress) {
        const out = this.interpolate(progress, new Float32Array(this.bufferLength));
        const cubics = [];
        for (let i = 0; i < out.length; i += 8)
            cubics.push(Array.from(out.subarray(i, i + 8)));
        return cubics;
    }

    // Box of both shapes: [minX, minY, maxX, maxY].
    calculateBounds(approximate = true) {
        const a = this.start.calculateBounds(approximate);
        const b = this.end.calculateBounds(approximate);
        return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
    }

    // Square holding both shapes whatever their rotation about their centres.
    calculateMaxBounds() {
        const a = this.start.calculateMaxBounds();
        const b = this.end.calculateMaxBounds();
        return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
    }
}
