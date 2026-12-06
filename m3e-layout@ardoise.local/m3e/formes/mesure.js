// Measure of a polygon outline: the cubics with their share of the total length (outline progress 0..1), and the
// features with the progress where they sit. The morph cuts the two outlines at matching progress values.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (PolygonMeasure.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project.

import {DISTANCE_EPSILON, minus, length, positiveModulo} from './geometrie.js';

// A feature and its progress along the outline.
export class ProgressableFeature {
    constructor(progress, feature) {
        this.progress = progress;
        this.feature = feature;
    }
}

// Length of a cubic by three straight segments, and the parameter t that sits at a given length.
export class LengthMeasurer {
    constructor() {
        this.segments = 3;
    }

    measureCubic(cubic) {
        return this._closestProgressTo(cubic, Infinity)[1];
    }

    findCubicCutPoint(cubic, measure) {
        return this._closestProgressTo(cubic, measure)[0];
    }

    _closestProgressTo(cubic, threshold) {
        let total = 0;
        let remainder = threshold;
        let prev = {x: cubic.anchor0X, y: cubic.anchor0Y};
        for (let i = 1; i <= this.segments; i++) {
            const progress = i / this.segments;
            const p = cubic.pointOnCurve(progress);
            const segment = length(minus(p, prev));
            if (segment >= remainder)
                return [progress - (1 - remainder / segment) / this.segments, threshold];
            remainder -= segment;
            total += segment;
            prev = p;
        }
        return [1, total];
    }
}

export class MeasuredCubic {
    constructor(measurer, cubic, startOutlineProgress, endOutlineProgress) {
        if (endOutlineProgress < startOutlineProgress)
            throw new Error('endOutlineProgress is expected to be equal or greater than startOutlineProgress');
        this.measurer = measurer;
        this.cubic = cubic;
        this.measuredSize = measurer.measureCubic(cubic);
        this.startOutlineProgress = startOutlineProgress;
        this.endOutlineProgress = endOutlineProgress;
    }

    updateProgressRange(startOutlineProgress, endOutlineProgress) {
        if (endOutlineProgress < startOutlineProgress)
            throw new Error('endOutlineProgress is expected to be equal or greater than startOutlineProgress');
        this.startOutlineProgress = startOutlineProgress;
        this.endOutlineProgress = endOutlineProgress;
    }

    // The two measured cubics this one makes when cut at outline progress `cutOutlineProgress`.
    cutAtProgress(cutOutlineProgress) {
        const bounded = Math.min(Math.max(cutOutlineProgress, this.startOutlineProgress), this.endOutlineProgress);
        const outlineProgressSize = this.endOutlineProgress - this.startOutlineProgress;
        const relativeProgress = (bounded - this.startOutlineProgress) / outlineProgressSize;
        const t = this.measurer.findCubicCutPoint(this.cubic, relativeProgress * this.measuredSize);
        if (!(t >= 0 && t <= 1))
            throw new Error('Cubic cut point is expected to be between 0 and 1');
        const [c1, c2] = this.cubic.split(t);
        return [new MeasuredCubic(this.measurer, c1, this.startOutlineProgress, bounded),
            new MeasuredCubic(this.measurer, c2, bounded, this.endOutlineProgress)];
    }
}

export class MeasuredPolygon {
    // outlineProgress: cubics.length + 1 values from 0 to 1.
    constructor(measurer, features, cubics, outlineProgress) {
        if (outlineProgress.length !== cubics.length + 1)
            throw new Error('Outline progress size is expected to be the cubics size + 1');
        if (outlineProgress[0] !== 0)
            throw new Error('First outline progress value is expected to be zero');
        if (outlineProgress[outlineProgress.length - 1] !== 1)
            throw new Error('Last outline progress value is expected to be one');
        this.measurer = measurer;
        this.features = features;
        const measured = [];
        let startOutlineProgress = 0;
        for (let i = 0; i < cubics.length; i++) {
            if (outlineProgress[i + 1] - outlineProgress[i] > DISTANCE_EPSILON) {
                measured.push(new MeasuredCubic(measurer, cubics[i], startOutlineProgress, outlineProgress[i + 1]));
                startOutlineProgress = outlineProgress[i + 1];
            }
        }
        const last = measured[measured.length - 1];
        last.updateProgressRange(last.startOutlineProgress, 1);
        this.cubics = measured;
    }

    get size() { return this.cubics.length; }

    // The polygon rewritten to start at outline progress `cuttingPoint` (the cubic that holds it is split).
    cutAndShift(cuttingPoint) {
        if (!(cuttingPoint >= 0 && cuttingPoint <= 1))
            throw new Error('Cutting point is expected to be between 0 and 1');
        if (cuttingPoint < DISTANCE_EPSILON)
            return this;
        const targetIndex = this.cubics.findIndex(c => cuttingPoint >= c.startOutlineProgress &&
            cuttingPoint <= c.endOutlineProgress);
        const [b1, b2] = this.cubics[targetIndex].cutAtProgress(cuttingPoint);
        const n = this.cubics.length;
        const retCubics = [b2.cubic];
        for (let i = 1; i < n; i++)
            retCubics.push(this.cubics[(i + targetIndex) % n].cubic);
        retCubics.push(b1.cubic);
        const retOutlineProgress = [];
        for (let index = 0; index < n + 2; index++) {
            if (index === 0)
                retOutlineProgress.push(0);
            else if (index === n + 1)
                retOutlineProgress.push(1);
            else
                retOutlineProgress.push(positiveModulo(this.cubics[(targetIndex + index - 1) % n].endOutlineProgress -
                    cuttingPoint, 1));
        }
        const newFeatures = this.features.map(f => new ProgressableFeature(
            positiveModulo(f.progress - cuttingPoint, 1), f.feature));
        return new MeasuredPolygon(this.measurer, newFeatures, retCubics, retOutlineProgress);
    }
}

// Measures `polygon`: its cubics along the outline and each corner at the middle of its middle cubic.
export function measurePolygon(measurer, polygon) {
    const cubics = [];
    const featureToCubic = [];
    for (const feature of polygon.features) {
        for (let cubicIndex = 0; cubicIndex < feature.cubics.length; cubicIndex++) {
            if (feature.isCorner && cubicIndex === Math.trunc(feature.cubics.length / 2))
                featureToCubic.push([feature, cubics.length]);
            cubics.push(feature.cubics[cubicIndex]);
        }
    }
    const measures = [0];
    for (const cubic of cubics) {
        const m = measurer.measureCubic(cubic);
        if (!(m >= 0))
            throw new Error('Measured cubic is expected to be greater or equal to zero');
        measures.push(measures[measures.length - 1] + m);
    }
    const total = measures[measures.length - 1];
    const outlineProgress = measures.map(m => m / total);
    const features = featureToCubic.map(([feature, ix]) => new ProgressableFeature(
        positiveModulo((outlineProgress[ix] + outlineProgress[ix + 1]) / 2, 1), feature));
    return new MeasuredPolygon(measurer, features, cubics, outlineProgress);
}
