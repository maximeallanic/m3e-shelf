// Matching of the features of two shapes: which point of the second outline corresponds to which point of the first.
// A DoubleMapper is a piecewise-linear, wrapping map between the two outline progress ranges.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (FloatMapping.kt and FeatureMapping.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project.

import {DISTANCE_EPSILON, FLOAT_MAX, lengthSquared, minus, point, positiveModulo} from './geometrie.js';

// True when `progress` lies in [from, to], the range wrapping past 1 when to < from.
export function progressInRange(progress, from, to) {
    return to >= from ? progress >= from && progress <= to : progress >= from || progress <= to;
}

export const progressDistance = (p1, p2) => {
    const d = Math.abs(p1 - p2);
    return Math.min(d, 1 - d);
};

function linearMap(xValues, yValues, x) {
    if (!(x >= 0 && x <= 1))
        throw new Error(`Invalid progress: ${x}`);
    const n = xValues.length;
    let segmentStart = -1;
    for (let i = 0; i < n; i++) {
        if (progressInRange(x, xValues[i], xValues[(i + 1) % n])) {
            segmentStart = i;
            break;
        }
    }
    if (segmentStart < 0)
        throw new Error('Collection contains no element matching the predicate.');
    const segmentEnd = (segmentStart + 1) % n;
    const segmentSizeX = positiveModulo(xValues[segmentEnd] - xValues[segmentStart], 1);
    const segmentSizeY = positiveModulo(yValues[segmentEnd] - yValues[segmentStart], 1);
    const positionInSegment = segmentSizeX < 0.001 ? 0.5 :
        positiveModulo(x - xValues[segmentStart], 1) / segmentSizeX;
    return positiveModulo(yValues[segmentStart] + segmentSizeY * positionInSegment, 1);
}

function validateProgress(p) {
    let prev = p[p.length - 1];
    let wraps = 0;
    for (const curr of p) {
        if (!(curr >= 0 && curr < 1))
            throw new Error(`FloatMapping - Progress outside of range: ${p.join(', ')}`);
        if (!(progressDistance(curr, prev) > DISTANCE_EPSILON))
            throw new Error(`FloatMapping - Progress repeats a value: ${p.join(', ')}`);
        if (curr < prev) {
            wraps++;
            if (wraps > 1)
                throw new Error(`FloatMapping - Progress wraps more than once: ${p.join(', ')}`);
        }
        prev = curr;
    }
}

export class DoubleMapper {
    // mappings: [[source, target], ...] progress pairs.
    constructor(mappings) {
        this.sourceValues = mappings.map(m => m[0]);
        this.targetValues = mappings.map(m => m[1]);
        validateProgress(this.sourceValues);
        validateProgress(this.targetValues);
    }

    map(x) { return linearMap(this.sourceValues, this.targetValues, x); }

    mapBack(x) { return linearMap(this.targetValues, this.sourceValues, x); }
}

function featureRepresentativePoint(feature) {
    const first = feature.cubics[0];
    const last = feature.cubics[feature.cubics.length - 1];
    return point((first.anchor0X + last.anchor1X) / 2, (first.anchor0Y + last.anchor1Y) / 2);
}

// Squared distance between two features, or FLOAT_MAX for a convex corner against a concave one.
function featureDistSquared(f1, f2) {
    if (f1.isCorner && f2.isCorner && f1.convex !== f2.convex)
        return FLOAT_MAX;
    return lengthSquared(minus(featureRepresentativePoint(f1), featureRepresentativePoint(f2)));
}

// Index of `key` in `list` (sorted by `.first`) or -(insertion point) - 1, like Kotlin's binarySearchBy.
function binarySearchByFirst(list, key) {
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
        const mid = (low + high) >>> 1;
        const v = list[mid][0];
        if (v < key)
            low = mid + 1;
        else if (v > key)
            high = mid - 1;
        else
            return mid;
    }
    return -(low + 1);
}

// Accepts the pairs of features nearest first, keeping the mapping consistent: monotone around the outline.
class MappingHelper {
    constructor() {
        this.mapping = [];
        this.usedF1 = new Set();
        this.usedF2 = new Set();
    }

    addMapping(f1, f2) {
        if (this.usedF1.has(f1) || this.usedF2.has(f2))
            return;
        const index = binarySearchByFirst(this.mapping, f1.progress);
        if (index >= 0)
            throw new Error("There can't be two features with the same progress");
        const insertionIndex = -index - 1;
        const n = this.mapping.length;
        if (n >= 1) {
            const [before1, before2] = this.mapping[(insertionIndex + n - 1) % n];
            const [after1, after2] = this.mapping[insertionIndex % n];
            if (progressDistance(f1.progress, before1) < DISTANCE_EPSILON ||
                progressDistance(f1.progress, after1) < DISTANCE_EPSILON ||
                progressDistance(f2.progress, before2) < DISTANCE_EPSILON ||
                progressDistance(f2.progress, after2) < DISTANCE_EPSILON)
                return;
            if (n > 1 && !progressInRange(f2.progress, before2, after2))
                return;
        }
        this.mapping.splice(insertionIndex, 0, [f1.progress, f2.progress]);
        this.usedF1.add(f1);
        this.usedF2.add(f2);
    }
}

function doMapping(features1, features2) {
    const distanceVertexList = [];
    for (const f1 of features1) {
        for (const f2 of features2) {
            const d = featureDistSquared(f1.feature, f2.feature);
            if (d !== FLOAT_MAX)
                distanceVertexList.push({distance: d, f1, f2});
        }
    }
    distanceVertexList.sort((a, b) => a.distance - b.distance);  // stable, like Kotlin's sortedBy
    if (distanceVertexList.length === 0)
        return [[0, 0], [0.5, 0.5]];
    if (distanceVertexList.length === 1) {
        const f1 = distanceVertexList[0].f1.progress;
        const f2 = distanceVertexList[0].f2.progress;
        return [[f1, f2], [(f1 + 0.5) % 1, (f2 + 0.5) % 1]];
    }
    const helper = new MappingHelper();
    for (const v of distanceVertexList)
        helper.addMapping(v.f1, v.f2);
    return helper.mapping;
}

// DoubleMapper from the progress of the corners of the first outline to those of the second.
export function featureMapper(features1, features2) {
    const corners1 = features1.filter(f => f.feature.isCorner);
    const corners2 = features2.filter(f => f.feature.isCorner);
    return new DoubleMapper(doMapping(corners1, corners2));
}
