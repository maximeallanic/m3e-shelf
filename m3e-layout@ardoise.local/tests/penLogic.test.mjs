// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the pen menu's ring and of the long press: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {EDGE, ITEM_SIZE, MAX_WIDTH, MIN_WIDTH, RING_RADIUS, RING_RADIUS_MAX, STEADY_WIDTH, labelPosition, minStep, nextIndex, pressureFromAxes, ringLayout, strokeWidth} from '../penLogic.js';
import {LONG_PRESS_MS, LongPressTracker, SLOP_PX} from '../../src/penTracker.js';

const screen = {x: 0, y: 0, width: 1410, height: 940};
const inside = (p, b = screen) => p.x - ITEM_SIZE / 2 >= b.x + EDGE - 1e-6 && p.x + ITEM_SIZE / 2 <= b.x + b.width - EDGE + 1e-6
    && p.y - ITEM_SIZE / 2 >= b.y + EDGE - 1e-6 && p.y + ITEM_SIZE / 2 <= b.y + b.height - EDGE + 1e-6;
const apart = items => items.every((a, i) => items.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= ITEM_SIZE + 8 - 1e-6));

test('in the open, six items make a ring around the press point, the first at the top', () => {
    const l = ringLayout({center: {x: 700, y: 450}, count: 6, bounds: screen});
    assert.equal(l.kind, 'ring');
    assert.deepEqual(l.center, {x: 700, y: 450});
    assert.ok(Math.abs(l.items[0].x - 700) < 1e-6 && Math.abs(l.items[0].y - (450 - RING_RADIUS)) < 1e-6);
    for (const p of l.items)
        assert.ok(Math.abs(Math.hypot(p.x - 700, p.y - 450) - RING_RADIUS) < 1e-6);
    assert.ok(l.items[1].x > 700, 'clockwise in LTR');
    assert.ok(apart(l.items));
});

test('right to left mirrors the order: the second item is on the left', () => {
    const l = ringLayout({center: {x: 700, y: 450}, count: 6, bounds: screen, rtl: true});
    assert.ok(Math.abs(l.items[0].x - 700) < 1e-6);
    assert.ok(l.items[1].x < 700);
});

test('at the shelf corner the ring becomes a fan inside the monitor, items apart', () => {
    for (const rtl of [false, true]) {
        const l = ringLayout({center: {x: 24, y: 916}, count: 6, bounds: screen, rtl});
        assert.equal(l.kind, 'fan');
        assert.ok(l.items.every(p => inside(p)), JSON.stringify(l.items));
        assert.ok(apart(l.items));
    }
});

test('the ring never moves: its centre is the launcher button, on every shelf side, position and direction', () => {
    // A shelf along the bottom, one at the left, one at the right, one at the top; the button at the corner or further along.
    const spots = [];
    for (const bx of [24, 28, 40, 700, 1386])
        spots.push({x: bx, y: 912}, {x: bx, y: 28}, {x: 28, y: bx % 940}, {x: 1382, y: bx % 940});
    for (const rtl of [false, true])
        for (const c of spots) {
            const l = ringLayout({center: c, count: 6, bounds: screen, rtl});
            assert.deepEqual(l.center, c, JSON.stringify(c));
            assert.ok(l.items.every(p => inside(p)) && apart(l.items), JSON.stringify(c));
            // Every item stands on the circle around the button, whole or in part.
            for (const p of l.items)
                assert.ok(Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - l.radius) < 1e-6, JSON.stringify(c));
        }
});

test('a bottom-left launcher opens a quarter-circle fan up and to the right, centred on the button', () => {
    for (const rtl of [false, true]) {
        const c = {x: 24, y: 916};
        const l = ringLayout({center: c, count: 6, bounds: screen, rtl});
        assert.equal(l.kind, 'fan');
        assert.ok(l.radius > RING_RADIUS, 'the circle grew so that the arc holds six items');
        for (const p of l.items) {
            assert.ok(p.x > c.x && p.y < c.y + 1e-6, `item ${JSON.stringify(p)} is up and to the right of the button`);
            assert.ok(Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - l.radius) < 1e-6);
        }
    }
});

test('where the whole circle fits the radius stays the token, and at an edge it only grows as far as needed', () => {
    assert.equal(ringLayout({center: {x: 700, y: 450}, count: 6, bounds: screen}).radius, RING_RADIUS);
    const edge = ringLayout({center: {x: 700, y: 916}, count: 6, bounds: screen});
    assert.ok(edge.radius >= RING_RADIUS && edge.radius < RING_RADIUS_MAX);
    const smaller = ringLayout({center: {x: 700, y: 916}, count: 6, bounds: screen, radius: edge.radius - 4});
    assert.ok(smaller.radius >= edge.radius - 4);
});

test('a fan keeps the order from the left end to the right end in LTR, and the reverse in RTL', () => {
    const ltr = ringLayout({center: {x: 700, y: 930}, count: 6, bounds: screen});
    assert.ok(ltr.items[0].x < ltr.items[5].x);
    const rtl = ringLayout({center: {x: 700, y: 930}, count: 6, bounds: screen, rtl: true});
    assert.ok(rtl.items[0].x > rtl.items[5].x);
});

test('every corner and edge of several monitors keeps all items inside', () => {
    const monitors = [screen, {x: 1410, y: 0, width: 1920, height: 1080}, {x: 0, y: 0, width: 600, height: 960}, {x: 0, y: 0, width: 960, height: 600}];
    for (const b of monitors)
        for (const fx of [0, 0.01, 0.5, 0.99, 1])
            for (const fy of [0, 0.01, 0.5, 0.99, 1])
                for (const count of [1, 3, 6]) {
                    const l = ringLayout({center: {x: b.x + fx * b.width, y: b.y + fy * b.height}, count, bounds: b});
                    assert.ok(l.items.every(p => inside(p, b)), `${JSON.stringify(b)} ${fx},${fy} n=${count}`);
                    assert.ok(apart(l.items), `apart ${JSON.stringify(b)} ${fx},${fy} n=${count}`);
                }
});

test('neighbours at 60 degrees on the ring are clear of each other by the item gap', () => {
    assert.ok(minStep() < 60);
});

test('keyboard: arrows follow the order, mirrored for Left and Right in RTL', () => {
    assert.equal(nextIndex(0, 'Right', 6), 1);
    assert.equal(nextIndex(0, 'Left', 6), 5);
    assert.equal(nextIndex(0, 'Left', 6, true), 1);
    assert.equal(nextIndex(2, 'Down', 6, true), 3);
    assert.equal(nextIndex(3, 'Home', 6), 0);
    assert.equal(nextIndex(3, 'End', 6), 5);
    assert.equal(nextIndex(3, 'x', 6), 3);
});

const fakeTimers = () => {
    const t = {id: 0, fn: null, ms: 0, set(ms, fn) { t.ms = ms; t.fn = fn; return ++t.id; }, clear() { t.fn = null; }};
    return t;
};

test('long press: fires after the delay when the pen stays, and the release is then swallowed', () => {
    const timers = fakeTimers();
    const seen = [];
    const tr = new LongPressTracker({timers, onLongPress: (x, y) => seen.push([x, y])});
    assert.equal(LONG_PRESS_MS, 500);
    tr.press(10, 20);
    assert.equal(timers.ms, 500);
    tr.move(10 + SLOP_PX, 20);
    timers.fn();
    assert.deepEqual(seen, [[10, 20]]);
    assert.equal(tr.release(), true);
});

test('long press: a release before the delay is a plain tap, a drag beyond the slop cancels', () => {
    const timers = fakeTimers();
    let fired = 0;
    const tr = new LongPressTracker({timers, onLongPress: () => fired++});
    tr.press(0, 0);
    assert.equal(tr.release(), false);
    assert.equal(timers.fn, null);
    tr.press(0, 0);
    tr.move(SLOP_PX + 1, 0);
    assert.equal(timers.fn, null);
    assert.equal(fired, 0);
});

test('ink: pressure sets the width, no pressure a steady line', () => {
    assert.equal(strokeWidth(0), MIN_WIDTH);
    assert.equal(strokeWidth(1), MAX_WIDTH);
    assert.equal(strokeWidth(2), MAX_WIDTH);
    assert.equal(strokeWidth(null), STEADY_WIDTH);
});

test('a label stands outward of its item and never leaves the monitor', () => {
    const size = {width: 160, height: 28};
    const c = {x: 700, y: 450};
    const top = labelPosition({center: c, item: {x: 700, y: 354}, size, bounds: screen});
    assert.ok(top.y + size.height < 354 - ITEM_SIZE / 2 + 1e-6);
    for (const item of [{x: 20, y: 20}, {x: 1400, y: 930}, {x: 5, y: 930}]) {
        const p = labelPosition({center: c, item, size, bounds: screen});
        assert.ok(p.x >= EDGE && p.x + size.width <= screen.width - EDGE && p.y >= EDGE && p.y + size.height <= screen.height - EDGE);
    }
});

const PRESSURE = 3;   // Clutter.InputAxis.PRESSURE

test('pressure comes out of the axes array, clamped to 0..1', () => {
    const axes = [0, 10, 20, 0.5, 0, 0, 0, 0, 0, 0];
    assert.equal(pressureFromAxes(axes, PRESSURE), 0.5);
    assert.equal(pressureFromAxes(new Float64Array([0, 0, 0, 1.7]), PRESSURE), 1);
    assert.equal(pressureFromAxes([0, 0, 0, -0.2], PRESSURE), 0);
});

test('no pressure when the event has no readable axes, so the ink keeps its steady width', () => {
    for (const bad of [null, undefined, 4.2, 'axes', {}, [], [1, 10], [0, 0, 0, NaN], [0, 0, 0, 'x']])
        assert.equal(pressureFromAxes(bad, PRESSURE), null, String(bad));
    assert.equal(strokeWidth(pressureFromAxes(null, PRESSURE)), STEADY_WIDTH);
});

test('a tool without a pressure axis gives none, whatever its zero-filled array says', () => {
    assert.equal(pressureFromAxes([0, 0, 0, 0], PRESSURE, false), null);
    assert.equal(pressureFromAxes([0, 0, 0, 0], PRESSURE, true), 0);
});
