// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Run: node --test m3e-launcher@ardoise.local/tests/test_geometry.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {bubbleRect, fullscreenColumns} from '../geometry.js';
import {BUBBLE, bubbleSize} from '../metrics.js';

const work = {x: 0, y: 0, width: 1410, height: 892};      // shelf (48) already removed
const button = {x: 8, y: 892, width: 48, height: 48};

test('bubble sits above the shelf at the work area\'s left edge', () => {
    const {rect, pivot} = bubbleRect({work, source: {...button, x: 300}, width: 640, height: 688, margin: 8});
    assert.deepEqual(rect, {x: 8, y: 892 - 688 - 8, width: 640, height: 688});
    assert.equal(pivot.y, 1);
    assert.ok(pivot.x >= 0 && pivot.x <= 1);
});

test('bubble shrinks to the work area', () => {
    const {rect} = bubbleRect({work: {...work, height: 500}, source: button, width: 640, height: 688, margin: 8});
    assert.equal(rect.height, 484);
    assert.equal(rect.y, 8);
});

test('no source: bottom-left, bottom-right in RTL', () => {
    assert.equal(bubbleRect({work, source: null, width: 640, height: 688, margin: 8}).rect.x, 8);
    assert.equal(bubbleRect({work, source: null, width: 640, height: 688, margin: 8, rtl: true}).rect.x, 1410 - 640 - 8);
});

test('button at the top: bubble hangs below', () => {
    const {rect, pivot} = bubbleRect({work, source: {x: 8, y: 0, width: 48, height: 32}, width: 640, height: 688, margin: 8});
    assert.equal(rect.y, 8);
    assert.equal(pivot.y, 0);
});

test('columns', () => {
    assert.equal(fullscreenColumns(1410, 128), 8);
    assert.equal(fullscreenColumns(700, 128), 4);
    assert.equal(fullscreenColumns(900, 128), 6);
});

test('bubble size: 640 wide from 1200, 544 under; 688 high unless the work area is short', () => {
    assert.deepEqual(bubbleSize({width: 1410, height: 892}, 48), {width: 640, height: 688});
    assert.deepEqual(bubbleSize({width: 1100, height: 892}, 48), {width: 544, height: 688});
    assert.deepEqual(bubbleSize({width: 1410, height: 700}, 48), {width: 640, height: 636});
    assert.equal(BUBBLE.columns * BUBBLE.tileWidth <= BUBBLE.width - 2 * BUBBLE.sectionGap, true);
});

test('the folder blur is Launcher3\'s 20 dp scaled to the grid\'s icon', async () => {
    const {FOLDER, folderBlur} = await import('../metrics.js');
    assert.equal(FOLDER.blurRadius, 20);
    assert.equal(folderBlur(182 / 3), 20);   // the phone's icon
    assert.equal(folderBlur(BUBBLE.tileIcon), 16);
    assert.equal(folderBlur(64), 21);         // full screen tiles
});
