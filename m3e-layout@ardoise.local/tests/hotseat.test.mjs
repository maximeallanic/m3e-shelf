// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the hotseat: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {bandHeight, flipTransform, growSlide, isHome, moved, remember} from '../flipLogic.js';
import {HOTSEAT_SIZE, hotseatElements, hotseatPreset, restoreEntries, snapshotOf} from '../hotseatPreset.js';

const shelf = {x: 0, y: 1032, width: 1920, height: 48};
const hotseat = {x: 0, y: 1008, width: 1920, height: 72};

test('a shelf growing from the bottom edge slides up by its extra height, top edge first where it was', () => {
    assert.deepEqual(growSlide(shelf, hotseat), {x: 0, y: 24});
    assert.deepEqual(growSlide(hotseat, shelf), {x: 0, y: -24});
});

test('an icon is shown where it was: same centre, old size', () => {
    const was = {x: 100, y: 1038, width: 36, height: 36};
    const now = {x: 100, y: 1014, width: 54, height: 54};
    const t = flipTransform(was, now);
    assert.equal(t.scale_x, 36 / 54);
    assert.equal(t.translation_y, (1038 + 18) - (1014 + 27));
    // the slide of the shelf is not counted twice
    assert.equal(flipTransform(was, now, {x: 0, y: 24}).translation_y, t.translation_y - 24);
});

test('a zero-size element does not divide by zero', () => {
    const t = flipTransform({x: 0, y: 0, width: 10, height: 10}, {x: 0, y: 0, width: 0, height: 0});
    assert.equal(t.scale_x, 1);
});

test('sub-pixel changes are not worth a spring', () => {
    assert.equal(moved(shelf, {...shelf, y: shelf.y + 0.2}), false);
    assert.equal(moved(shelf, hotseat), true);
});

test('the band the live shelf shows through the capture covers both shelves', () => {
    assert.equal(bandHeight(shelf, hotseat, {y: 0, height: 1080}), 72);
    assert.equal(bandHeight(hotseat, shelf, {y: 0, height: 1080}), 72);
});

const elements = JSON.stringify({0: [{element: 'showAppsButton', visible: true, position: 'stackedTL'},
    {element: 'taskbar', visible: true, position: 'centerMonitor'}]});

test('the hotseat hides the launcher button only', () => {
    const out = JSON.parse(hotseatElements(elements))[0];
    assert.equal(out[0].visible, false);
    assert.equal(out[1].visible, true);
});

test('the preset keys the size by monitor and snapshot/restore round-trips', () => {
    const current = () => elements;
    const preset = hotseatPreset(current, 1);
    assert.equal(preset['panel-sizes'][1], JSON.stringify({1: HOTSEAT_SIZE}));
    assert.equal(preset.intellihide[1], true);
    const stored = {intellihide: ['b', false], 'panel-sizes': ['s', '{}'], 'panel-element-positions': ['s', elements],
        unknown: ['b', true]};
    const snap = snapshotOf(preset, k => stored[k]);
    assert.equal(Object.keys(snap).length, Object.keys(preset).length);
    assert.deepEqual(restoreEntries({...snap, unknown: ['b', true]}, preset).map(([k]) => k).sort(), Object.keys(preset).sort());
    assert.deepEqual(restoreEntries(null, preset), []);
});

test('the hotseat has no background over the overview or an empty desktop, only over a shown window', () => {
    assert.equal(isHome({overviewVisible: true, windows: [{normal: true, minimized: false}]}), true);
    assert.equal(isHome({overviewVisible: false, windows: []}), true);
    assert.equal(isHome({overviewVisible: false, windows: [{normal: true, minimized: true}, {normal: false, minimized: false}]}), true);
    assert.equal(isHome({overviewVisible: false, windows: [{normal: true, minimized: false}]}), false);
});

test('an actor destroyed during the morph is forgotten, never put back', () => {
    const table = new Map();
    const handlers = [];
    const actor = {connect: (_signal, fn) => handlers.push(fn)};
    remember(table, actor, [0.5, 0.5]);
    remember(table, actor, [0, 0]);
    assert.deepEqual([...table.values()], [[0.5, 0.5]]);
    handlers[0]();
    assert.equal(table.size, 0);
});
