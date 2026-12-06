// Shape catalogue of the theme and the sequences built from it. The shapes are data (the `shape.polygon.*` tokens of
// the contract); this module turns a definition into a normalized RoundedPolygon.
//
// The vertex expansion of a "custom" definition (repeat and mirror the points around the centre) is a port of the
// customPolygon/doRepeat helpers of androidx.compose.material3 MaterialShapes.kt (material3 1.5.0-rc01), Apache
// License 2.0, Copyright 2024 The Android Open Source Project; the LoadingIndicator scale factor is a port of its
// calculateScaleFactor (LoadingIndicator.kt). Definitions and their provenance: contract/tokens/shape.json.

import {CornerRounding} from './arrondi.js';
import {Morph} from './morph.js';
import {circle, rectangle, star} from './polygones-base.js';
import {polygonFromVertices} from './polygone.js';
import {point} from './geometrie.js';

// Token key of a catalogue name: the contract writes 'soft-burst', the generated tokens tree 'softBurst'.
export const shapeKey = name => name.replace(/-(\w)/g, (_m, c) => c.toUpperCase());

const toRadians = degrees => degrees / 360 * 2 * Math.PI;

function rotateDegrees(p, degrees, center) {
    const a = toRadians(degrees);
    const ox = p.x - center.x;
    const oy = p.y - center.y;
    return point(ox * Math.cos(a) - oy * Math.sin(a) + center.x, ox * Math.sin(a) + oy * Math.cos(a) + center.y);
}

// The points of a custom definition repeated `reps` times around `center`; with `mirroring`, every other repetition is
// reflected (so reps counts the mirrored pairs). Each point: {x, y, rounding}.
function repeatPoints(points, reps, center, mirroring) {
    const out = [];
    if (mirroring) {
        const angles = points.map(p => Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI);
        const distances = points.map(p => Math.hypot(p.x - center.x, p.y - center.y));
        const actualReps = reps * 2;
        const sectionAngle = 360 / actualReps;
        for (let it = 0; it < actualReps; it++) {
            for (let index = 0; index < points.length; index++) {
                const i = it % 2 === 0 ? index : points.length - 1 - index;
                if (i > 0 || it % 2 === 0) {
                    const a = toRadians(sectionAngle * it +
                        (it % 2 === 0 ? angles[i] : sectionAngle - angles[i] + 2 * angles[0]));
                    out.push({x: Math.cos(a) * distances[i] + center.x, y: Math.sin(a) * distances[i] + center.y,
                        rounding: points[i].rounding});
                }
            }
        }
    } else {
        const np = points.length;
        for (let it = 0; it < np * reps; it++) {
            const p = rotateDegrees(points[it % np], Math.trunc(it / np) * 360 / reps, center);
            out.push({x: p.x, y: p.y, rounding: points[it % np].rounding});
        }
    }
    return out;
}

function customPolygon(def) {
    const center = point(0.5, 0.5);
    const base = def.points.map(([x, y, radius, smoothing]) => ({x, y, rounding: new CornerRounding(radius, smoothing)}));
    const points = repeatPoints(base, def.reps, center, def.mirroring);
    const vertices = [];
    for (const p of points)
        vertices.push(p.x, p.y);
    return polygonFromVertices(vertices, {perVertexRounding: points.map(p => p.rounding), centerX: center.x,
        centerY: center.y});
}

function basePolygon(def) {
    switch (def.kind) {
    case 'circle':
        return circle({numVertices: def.vertices});
    case 'rectangle':
        return rectangle({width: def.width, height: def.height,
            rounding: new CornerRounding(def.cornerRadius, def.smoothing)});
    case 'star':
        return star(def.vertices, {innerRadius: def.innerRadius,
            rounding: new CornerRounding(def.cornerRadius, def.smoothing)});
    case 'custom':
        return customPolygon(def);
    default:
        throw new Error(`unknown shape kind ${def.kind}`);
    }
}

// Point mapping of one {scale: [sx, sy]} or {rotate: degrees} step (about the origin, like a Compose Matrix).
function stepTransform(step) {
    if (step.rotate !== undefined) {
        const a = toRadians(step.rotate);
        const c = Math.cos(a);
        const s = Math.sin(a);
        return (x, y) => point(c * x - s * y, s * x + c * y);
    }
    if (step.scale)
        return (x, y) => point(x * step.scale[0], y * step.scale[1]);
    throw new Error(`unknown shape transform ${JSON.stringify(step)}`);
}

// The normalized RoundedPolygon of one `shape.polygon.*` definition.
export function buildShape(def) {
    let polygon = basePolygon(def);
    for (const step of def.transforms || [])
        polygon = polygon.transformed(stepTransform(step));
    return polygon.normalized();
}

// Catalogue {key: RoundedPolygon} of a definitions object (TOKENS.shape.polygon), built on first use of each shape.
export class Catalogue {
    constructor(definitions) {
        this.definitions = definitions;
        this.cache = new Map();
    }

    // Shape by catalogue name ('cookie-9') or token key ('cookie9').
    shape(name) {
        const key = this.definitions[name] ? name : shapeKey(name);
        if (!this.definitions[key])
            throw new Error(`unknown shape ${name}`);
        if (!this.cache.has(key))
            this.cache.set(key, buildShape(this.definitions[key]));
        return this.cache.get(key);
    }

    names() { return Object.keys(this.definitions); }

    // Morph from one catalogue shape to another.
    morph(from, to) { return new Morph(this.shape(from), this.shape(to)); }

    // The loop of morphs of a shape sequence (LoadingIndicator): one per consecutive pair, plus last -> first when
    // `circular`.
    morphSequence(names, circular = true) {
        const morphs = [];
        for (let i = 0; i < names.length; i++) {
            if (i + 1 < names.length)
                morphs.push(this.morph(names[i], names[i + 1]));
            else if (circular)
                morphs.push(this.morph(names[i], names[0]));
        }
        return morphs;
    }

    // Uniform scale that keeps every shape of the sequence inside its box while it rotates
    // (LoadingIndicator calculateScaleFactor): the smallest, over the shapes, of the larger of the two ratios between
    // the bounds of the shape and the square that holds it at any angle.
    sequenceScale(names) {
        let scale = 1;
        for (const name of names) {
            const polygon = this.shape(name);
            const b = polygon.calculateBounds();
            const m = polygon.calculateMaxBounds();
            scale = Math.min(scale, Math.max((b[2] - b[0]) / (m[2] - m[0]), (b[3] - b[1]) / (m[3] - m[1])));
        }
        return scale;
    }
}
