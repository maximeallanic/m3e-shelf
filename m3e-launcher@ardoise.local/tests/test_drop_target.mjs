// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Run: node --test m3e-launcher@ardoise.local/tests/test_drop_target.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {FOLDER_DELAY, Hover, REORDER_DELAY, cellOrigin, hit, moved} from '../dropTarget.js';

const g = {columns: 5, tileWidth: 80, tileHeight: 88, columnGap: 10, rowGap: 16, rtl: false, iconSize: 48, iconCentreY: 32};

test('cellOrigin in reading order, mirrored in RTL', () => {
    assert.deepEqual(cellOrigin(0, g), {x: 0, y: 0});
    assert.deepEqual(cellOrigin(6, g), {x: 90, y: 104});
    assert.deepEqual(cellOrigin(0, {...g, rtl: true}), {x: 360, y: 0});
    assert.deepEqual(cellOrigin(4, {...g, rtl: true}), {x: 0, y: 0});
});

test('hit: the icon is "on", the sides of the cell are before / after', () => {
    assert.deepEqual(hit(40, 32, g, 12), {index: 0, zone: 'on'});
    assert.deepEqual(hit(8, 60, g, 12), {index: 0, zone: 'before'});
    assert.deepEqual(hit(75, 60, g, 12), {index: 0, zone: 'after'});
    assert.deepEqual(hit(90 + 40, 104 + 32, g, 12), {index: 6, zone: 'on'});
});

test('hit in RTL: the same cell is mirrored, and so are before / after', () => {
    const r = {...g, rtl: true};
    assert.deepEqual(hit(360 + 40, 32, r, 12), {index: 0, zone: 'on'});
    assert.deepEqual(hit(360 + 75, 60, r, 12), {index: 0, zone: 'before'});
    assert.deepEqual(hit(360 + 5, 60, r, 12), {index: 0, zone: 'after'});
});

test('hit clamps outside the grid: beyond the last tile is after it, above the first stays on row 0', () => {
    assert.deepEqual(hit(2000, 2000, g, 12), {index: 11, zone: 'after'});
    assert.equal(hit(-30, -30, g, 12).index, 0);
    assert.deepEqual(hit(400, 104 + 100, g, 7), {index: 6, zone: 'after'});   // row 1 holds two tiles only
    assert.equal(hit(10, 10, g, 0).index, -1);
});

test('moved', () => {
    assert.deepEqual(moved(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
    assert.deepEqual(moved(['a', 'b', 'c', 'd'], 3, 0), ['d', 'a', 'b', 'c']);
    assert.deepEqual(moved(['a', 'b'], 0, 9), ['b', 'a']);
});

test('Hover: an edge fires a reorder after the delay, once', () => {
    const h = new Hover();
    const over = {index: 3, zone: 'before'};
    assert.equal(h.update(over, 0, 1000), null);
    assert.equal(h.update(over, 0, 1000 + REORDER_DELAY - 1), null);
    assert.deepEqual(h.update(over, 0, 1000 + REORDER_DELAY), {reorder: 3});
    assert.equal(h.update(over, 0, 5000), null);
});

test('Hover: the icon of another tile fires the folder state after its delay, not a reorder', () => {
    const h = new Hover();
    const over = {index: 3, zone: 'on'};
    h.update(over, 0, 0);
    assert.equal(h.update(over, 0, REORDER_DELAY + 10), null);
    assert.deepEqual(h.update(over, 0, FOLDER_DELAY), {folder: 3});
});

test('Hover: moving to another place restarts the delay; over itself or outside resets', () => {
    const h = new Hover();
    h.update({index: 3, zone: 'before'}, 0, 0);
    assert.equal(h.update({index: 4, zone: 'before'}, 0, REORDER_DELAY), null);
    assert.deepEqual(h.update({index: 4, zone: 'before'}, 0, 2 * REORDER_DELAY), {reorder: 4});
    assert.equal(h.update({index: 0, zone: 'before'}, 0, 1000), null);   // over its own cell
    assert.equal(h.update(null, 0, 1100), null);
    assert.equal(h.update({index: 4, zone: 'before'}, 0, 1200), null);   // restarted
});

test('Hover: the dragged tile\'s own icon is never a folder target', () => {
    const h = new Hover();
    h.update({index: 2, zone: 'on'}, 2, 0);
    assert.equal(h.update({index: 2, zone: 'on'}, 2, FOLDER_DELAY * 2), null);
});
