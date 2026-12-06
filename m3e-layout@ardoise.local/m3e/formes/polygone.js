// RoundedPolygon: a closed shape made of corners (rounded by CornerRounding) and straight edges, kept as a list of
// features and of cubic Béziers. Shapes are built from vertices; see polygones-base.js for circle, rectangle and star.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (RoundedPolygon.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project.

import {RoundedCorner, UNROUNDED} from './arrondi.js';
import {Cubic} from './cubique.js';
import {DISTANCE_EPSILON, FLOAT_MAX, FLOAT_MIN, convex, distance, distanceSquared, point, radialToCartesian} from './geometrie.js';
import {Corner, Edge} from './traits.js';

function calculateCenter(vertices) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < vertices.length; i += 2) {
        x += vertices[i];
        y += vertices[i + 1];
    }
    return point(x / (vertices.length / 2), y / (vertices.length / 2));
}

// The cubics of the outline: those of the features in order, without the zero-length ones, closed on the first
// anchor. A first feature of three cubics (a rounded corner) is split in two so the outline starts mid-corner.
function outlineCubics(features, center) {
    const result = [];
    let firstCubic = null;
    let lastCubic = null;
    let firstSplitStart = null;
    let firstSplitEnd = null;
    if (features.length > 0 && features[0].cubics.length === 3) {
        const [start, end] = features[0].cubics[1].split(0.5);
        firstSplitStart = [features[0].cubics[0], start];
        firstSplitEnd = [end, features[0].cubics[2]];
    }
    for (let i = 0; i <= features.length; i++) {
        let featureCubics;
        if (i === 0 && firstSplitEnd)
            featureCubics = firstSplitEnd;
        else if (i === features.length) {
            if (!firstSplitStart)
                break;
            featureCubics = firstSplitStart;
        } else {
            featureCubics = features[i].cubics;
        }
        for (const cubic of featureCubics) {
            if (!cubic.zeroLength()) {
                if (lastCubic)
                    result.push(lastCubic);
                lastCubic = cubic;
                if (!firstCubic)
                    firstCubic = cubic;
            } else if (lastCubic) {
                const copy = new Cubic(lastCubic.points.slice());
                copy.points[6] = cubic.anchor1X;
                copy.points[7] = cubic.anchor1Y;
                lastCubic = copy;
            }
        }
    }
    if (lastCubic && firstCubic) {
        result.push(new Cubic([lastCubic.anchor0X, lastCubic.anchor0Y, lastCubic.control0X, lastCubic.control0Y,
            lastCubic.control1X, lastCubic.control1Y, firstCubic.anchor0X, firstCubic.anchor0Y]));
    } else {
        result.push(Cubic.empty(center.x, center.y));
    }
    return result;
}

export class RoundedPolygon {
    // `features`: Corner/Edge list in outline order; `center`: {x, y}. Use the factory functions below.
    constructor(features, center) {
        this.features = features;
        this.center = center;
        this.cubics = outlineCubics(features, center);
        let prev = this.cubics[this.cubics.length - 1];
        for (const cubic of this.cubics) {
            if (Math.abs(cubic.anchor0X - prev.anchor1X) > DISTANCE_EPSILON ||
                Math.abs(cubic.anchor0Y - prev.anchor1Y) > DISTANCE_EPSILON)
                throw new Error('RoundedPolygon must be contiguous, with the anchor points of all curves matching ' +
                    'the anchor points of the preceding and succeeding cubics');
            prev = cubic;
        }
    }

    get centerX() { return this.center.x; }
    get centerY() { return this.center.y; }

    // Polygon whose points went through `f(x, y) -> {x, y}`.
    transformed(f) {
        return new RoundedPolygon(this.features.map(feature => feature.transformed(f)), f(this.center.x, this.center.y));
    }

    // The polygon scaled into the unit square (bounds: its approximate box, centred on the shorter side).
    normalized() {
        const bounds = this.calculateBounds();
        const width = bounds[2] - bounds[0];
        const height = bounds[3] - bounds[1];
        const side = Math.max(width, height);
        const offsetX = (side - width) / 2 - bounds[0];
        const offsetY = (side - height) / 2 - bounds[1];
        return this.transformed((x, y) => point((x + offsetX) / side, (y + offsetY) / side));
    }

    // Square around the centre that holds the shape whatever its rotation: [minX, minY, maxX, maxY].
    calculateMaxBounds() {
        let maxDistSquared = 0;
        for (const cubic of this.cubics) {
            const anchorDistance = distanceSquared(cubic.anchor0X - this.center.x, cubic.anchor0Y - this.center.y);
            const middle = cubic.pointOnCurve(0.5);
            const middleDistance = distanceSquared(middle.x - this.center.x, middle.y - this.center.y);
            maxDistSquared = Math.max(maxDistSquared, anchorDistance, middleDistance);
        }
        const d = Math.sqrt(maxDistSquared);
        return [this.center.x - d, this.center.y - d, this.center.x + d, this.center.y + d];
    }

    // [minX, minY, maxX, maxY]; `approximate` (the default) uses the control-point boxes, exact solves the curves.
    calculateBounds(approximate = true) {
        let minX = FLOAT_MAX;
        let minY = FLOAT_MAX;
        let maxX = FLOAT_MIN;
        let maxY = FLOAT_MIN;
        for (const cubic of this.cubics) {
            const b = cubic.calculateBounds(approximate);
            minX = Math.min(minX, b[0]);
            minY = Math.min(minY, b[1]);
            maxX = Math.max(maxX, b[2]);
            maxY = Math.max(maxY, b[3]);
        }
        return [minX, minY, maxX, maxY];
    }
}

// Polygon through `vertices` (flat [x0, y0, x1, y1, ...]) with the same rounding on every vertex, or
// `perVertexRounding` (one CornerRounding per vertex). Centre: the mean of the vertices unless given.
export function polygonFromVertices(vertices, {rounding = UNROUNDED, perVertexRounding = null, centerX = null,
    centerY = null} = {}) {
    if (vertices.length < 6)
        throw new Error('Polygons must have at least 3 vertices');
    if (vertices.length % 2 === 1)
        throw new Error('The vertices array should have even size');
    if (perVertexRounding && perVertexRounding.length * 2 !== vertices.length)
        throw new Error('perVertexRounding list should be either null or the same size as the number of ' +
            'vertices (vertices.length / 2)');
    const n = vertices.length / 2;
    const vertex = i => point(vertices[i * 2], vertices[i * 2 + 1]);
    const corners = [];
    const roundedCorners = [];
    for (let i = 0; i < n; i++) {
        const vtxRounding = perVertexRounding ? perVertexRounding[i] : rounding;
        roundedCorners.push(new RoundedCorner(vertex((i + n - 1) % n), vertex(i), vertex((i + 1) % n), vtxRounding));
    }
    // For each side, how much each end may cut (the sides shared by two corners can not give more than their length).
    const cutAdjusts = [];
    for (let ix = 0; ix < n; ix++) {
        const a = roundedCorners[ix];
        const b = roundedCorners[(ix + 1) % n];
        const expectedRoundCut = a.expectedRoundCut + b.expectedRoundCut;
        const expectedCut = a.expectedCut + b.expectedCut;
        const sideSize = distance(vertices[ix * 2] - vertices[((ix + 1) % n) * 2],
            vertices[ix * 2 + 1] - vertices[((ix + 1) % n) * 2 + 1]);
        if (expectedRoundCut > sideSize)
            cutAdjusts.push([sideSize / expectedRoundCut, 0]);
        else if (expectedCut > sideSize)
            cutAdjusts.push([1, (sideSize - expectedRoundCut) / (expectedCut - expectedRoundCut)]);
        else
            cutAdjusts.push([1, 1]);
    }
    for (let i = 0; i < n; i++) {
        const allowedCuts = [];
        for (let delta = 0; delta <= 1; delta++) {
            const [roundCutRatio, cutRatio] = cutAdjusts[(i + n - 1 + delta) % n];
            allowedCuts.push(roundedCorners[i].expectedRoundCut * roundCutRatio +
                (roundedCorners[i].expectedCut - roundedCorners[i].expectedRoundCut) * cutRatio);
        }
        corners.push(roundedCorners[i].getCubics(allowedCuts[0], allowedCuts[1]));
    }
    const features = [];
    for (let i = 0; i < n; i++) {
        const isConvex = convex(vertex((i + n - 1) % n), vertex(i), vertex((i + 1) % n));
        features.push(new Corner(corners[i], isConvex));
        const last = corners[i][corners[i].length - 1];
        const nextFirst = corners[(i + 1) % n][0];
        features.push(new Edge([Cubic.straightLine(last.anchor1X, last.anchor1Y, nextFirst.anchor0X, nextFirst.anchor0Y)]));
    }
    const center = centerX === null || centerY === null ? calculateCenter(vertices) : point(centerX, centerY);
    return new RoundedPolygon(features, center);
}

// Regular polygon of `numVertices` vertices on a circle of `radius`.
export function polygonFromNumVertices(numVertices, {radius = 1, centerX = 0, centerY = 0, rounding = UNROUNDED,
    perVertexRounding = null} = {}) {
    const vertices = new Array(numVertices * 2);
    for (let i = 0; i < numVertices; i++) {
        const v = radialToCartesian(radius, Math.PI / numVertices * 2 * i, point(centerX, centerY));
        vertices[i * 2] = v.x;
        vertices[i * 2 + 1] = v.y;
    }
    return polygonFromVertices(vertices, {rounding, perVertexRounding, centerX, centerY});
}
