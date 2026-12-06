// Corner rounding of a polygon vertex: how much of the vertex is cut and by which curves.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (CornerRounding.kt and the private RoundedCorner of
// RoundedPolygon.kt), Apache License 2.0, Copyright 2022 The Android Open Source Project.

import {Cubic} from './cubique.js';
import {DISTANCE_EPSILON, direction, directionVector, div, dot, interpolatePoint, length, minus, plus, point,
    rotate90, square, times} from './geometrie.js';

// radius: rounding radius, in the units of the polygon; smoothing: 0..1, how far the flanking curves stretch past the
// circle to blend into the sides (0 is a plain circular arc).
export class CornerRounding {
    constructor(radius = 0, smoothing = 0) {
        this.radius = radius;
        this.smoothing = smoothing;
    }
}

export const UNROUNDED = new CornerRounding();

// Intersection of the line (p0, d0) with the line (p1, d1), or null when they are parallel.
function lineIntersection(p0, d0, p1, d1) {
    const rotatedD1 = rotate90(d1);
    const den = dot(d0, rotatedD1);
    if (Math.abs(den) < DISTANCE_EPSILON)
        return null;
    const num = dot(minus(p1, p0), rotatedD1);
    if (Math.abs(den) < DISTANCE_EPSILON * Math.abs(num))
        return null;
    return plus(p0, times(d0, num / den));
}

export class RoundedCorner {
    constructor(p0, p1, p2, rounding = null) {
        this.p0 = p0;
        this.p1 = p1;
        this.p2 = p2;
        this.rounding = rounding;
        this.center = point(0, 0);
        const v01 = minus(p0, p1);
        const v21 = minus(p2, p1);
        const d01 = length(v01);
        const d21 = length(v21);
        if (d01 > 0 && d21 > 0) {
            this.d1 = div(v01, d01);
            this.d2 = div(v21, d21);
            this.cornerRadius = rounding ? rounding.radius : 0;
            this.smoothing = rounding ? rounding.smoothing : 0;
            this.cosAngle = dot(this.d1, this.d2);
            this.sinAngle = Math.sqrt(1 - square(this.cosAngle));
            this.expectedRoundCut = this.sinAngle > 1e-3 ? this.cornerRadius * (this.cosAngle + 1) / this.sinAngle : 0;
        } else {
            this.d1 = point(0, 0);
            this.d2 = point(0, 0);
            this.cornerRadius = 0;
            this.smoothing = 0;
            this.cosAngle = 0;
            this.sinAngle = 0;
            this.expectedRoundCut = 0;
        }
    }

    get expectedCut() {
        return (1 + this.smoothing) * this.expectedRoundCut;
    }

    // The cubics that round this corner: a flanking curve, the circular arc, a flanking curve; or a single point when
    // there is no room (or no radius) for rounding. allowedCut0/1: the length of side each neighbour leaves us.
    getCubics(allowedCut0, allowedCut1 = allowedCut0) {
        const allowedCut = Math.min(allowedCut0, allowedCut1);
        const {p0, p1, p2, d1, d2, cornerRadius, expectedRoundCut} = this;
        if (expectedRoundCut < DISTANCE_EPSILON || allowedCut < DISTANCE_EPSILON || cornerRadius < DISTANCE_EPSILON) {
            this.center = p1;
            return [Cubic.straightLine(p1.x, p1.y, p1.x, p1.y)];
        }
        const actualRoundCut = Math.min(allowedCut, expectedRoundCut);
        const actualSmoothing0 = this._actualSmoothing(allowedCut0);
        const actualSmoothing1 = this._actualSmoothing(allowedCut1);
        const actualR = cornerRadius * actualRoundCut / expectedRoundCut;
        const centerDistance = Math.sqrt(square(actualR) + square(actualRoundCut));
        this.center = plus(p1, times(direction(div(plus(d1, d2), 2)), centerDistance));
        const circleIntersection0 = plus(p1, times(d1, actualRoundCut));
        const circleIntersection2 = plus(p1, times(d2, actualRoundCut));
        const flanking0 = this._flankingCurve(actualRoundCut, actualSmoothing0, p1, p0,
            circleIntersection0, circleIntersection2, this.center, actualR);
        const flanking2 = this._flankingCurve(actualRoundCut, actualSmoothing1, p1, p2,
            circleIntersection2, circleIntersection0, this.center, actualR).reverse();
        return [flanking0,
            Cubic.circularArc(this.center.x, this.center.y, flanking0.anchor1X, flanking0.anchor1Y,
                flanking2.anchor0X, flanking2.anchor0Y),
            flanking2];
    }

    _actualSmoothing(allowedCut) {
        if (allowedCut > this.expectedCut)
            return this.smoothing;
        if (allowedCut > this.expectedRoundCut)
            return this.smoothing * (allowedCut - this.expectedRoundCut) / (this.expectedCut - this.expectedRoundCut);
        return 0;
    }

    _flankingCurve(actualRoundCut, actualSmoothing, corner, sideStart, circleSegmentIntersection,
        otherCircleSegmentIntersection, circleCenter, actualR) {
        const sideDirection = direction(minus(sideStart, corner));
        const curveStart = plus(corner, times(sideDirection, actualRoundCut * (1 + actualSmoothing)));
        const p = interpolatePoint(circleSegmentIntersection,
            div(plus(circleSegmentIntersection, otherCircleSegmentIntersection), 2), actualSmoothing);
        const curveEnd = plus(circleCenter,
            times(directionVector(p.x - circleCenter.x, p.y - circleCenter.y), actualR));
        const circleTangent = rotate90(minus(curveEnd, circleCenter));
        const anchorEnd = lineIntersection(sideStart, sideDirection, curveEnd, circleTangent) || circleSegmentIntersection;
        const anchorStart = div(plus(curveStart, times(anchorEnd, 2)), 3);
        return Cubic.fromPoints(curveStart, anchorStart, anchorEnd, curveEnd);
    }
}
