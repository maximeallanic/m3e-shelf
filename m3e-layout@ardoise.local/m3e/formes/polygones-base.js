// Basic shapes: circle, rectangle, star.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (Shapes.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project.

import {CornerRounding, UNROUNDED} from './arrondi.js';
import {radialToCartesian} from './geometrie.js';
import {polygonFromNumVertices, polygonFromVertices} from './polygone.js';

// Circle approximated by a polygon of `numVertices` vertices rounded to the circle.
export function circle({numVertices = 8, radius = 1, centerX = 0, centerY = 0} = {}) {
    if (numVertices < 3)
        throw new Error('Circle must have at least three vertices');
    const theta = Math.PI / numVertices;
    return polygonFromNumVertices(numVertices, {radius: radius / Math.cos(theta), centerX, centerY,
        rounding: new CornerRounding(radius)});
}

export function rectangle({width = 2, height = 2, rounding = UNROUNDED, perVertexRounding = null, centerX = 0,
    centerY = 0} = {}) {
    const left = centerX - width / 2;
    const top = centerY - height / 2;
    const right = centerX + width / 2;
    const bottom = centerY + height / 2;
    return polygonFromVertices([right, bottom, left, bottom, left, top, right, top],
        {rounding, perVertexRounding, centerX, centerY});
}

function starVertices(numVerticesPerRadius, radius, innerRadius, centerX, centerY) {
    const result = new Array(numVerticesPerRadius * 4);
    let k = 0;
    for (let i = 0; i < numVerticesPerRadius; i++) {
        let v = radialToCartesian(radius, Math.PI / numVerticesPerRadius * 2 * i);
        result[k++] = v.x + centerX;
        result[k++] = v.y + centerY;
        v = radialToCartesian(innerRadius, Math.PI / numVerticesPerRadius * (2 * i + 1));
        result[k++] = v.x + centerX;
        result[k++] = v.y + centerY;
    }
    return result;
}

// Star of `numVerticesPerRadius` outer points; the inner vertices sit at `innerRadius` and may be rounded apart.
export function star(numVerticesPerRadius, {radius = 1, innerRadius = 0.5, rounding = UNROUNDED, innerRounding = null,
    perVertexRounding = null, centerX = 0, centerY = 0} = {}) {
    if (radius <= 0 || innerRadius <= 0)
        throw new Error('Star radii must both be greater than 0');
    if (innerRadius >= radius)
        throw new Error('innerRadius must be less than radius');
    let perVertex = perVertexRounding;
    if (!perVertex && innerRounding) {
        perVertex = [];
        for (let i = 0; i < numVerticesPerRadius; i++)
            perVertex.push(rounding, innerRounding);
    }
    return polygonFromVertices(starVertices(numVerticesPerRadius, radius, innerRadius, centerX, centerY),
        {rounding, perVertexRounding: perVertex, centerX, centerY});
}
