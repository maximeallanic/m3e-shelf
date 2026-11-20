// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Run: node --test m3e-launcher@ardoise.local/tests/test_geometry.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {bubbleRect, fullscreenColumns} from '../geometry.js';

const work = {x: 0, y: 0, width: 1410, height: 892};      // shelf (48) already removed
const button = {x: 8, y: 892, width: 48, height: 48};

test('bubble sits above a bottom-left button', () => {
    const {rect, pivot} = bubbleRect({work, source: button, width: 488, height: 640, margin: 8});
    assert.deepEqual(rect, {x: 8, y: 892 - 640 - 8, width: 488, height: 640});
    assert.equal(pivot.y, 1);
    assert.ok(pivot.x >= 0 && pivot.x <= 1);
});

test('bubble shrinks to the work area', () => {
    const {rect} = bubbleRect({work: {...work, height: 500}, source: button, width: 488, height: 640, margin: 8});
    assert.equal(rect.height, 484);
    assert.equal(rect.y, 8);
});

test('no source: bottom-left, bottom-right in RTL', () => {
    assert.equal(bubbleRect({work, source: null, width: 488, height: 640, margin: 8}).rect.x, 8);
    assert.equal(bubbleRect({work, source: null, width: 488, height: 640, margin: 8, rtl: true}).rect.x, 1410 - 488 - 8);
});

test('button at the top: bubble hangs below', () => {
    const {rect, pivot} = bubbleRect({work, source: {x: 8, y: 0, width: 48, height: 32}, width: 488, height: 640, margin: 8});
    assert.equal(rect.y, 8);
    assert.equal(pivot.y, 0);
});

test('columns', () => {
    assert.equal(fullscreenColumns(1410, 128), 8);
    assert.equal(fullscreenColumns(700, 128), 4);
    assert.equal(fullscreenColumns(900, 128), 6);
});
