// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the status bubble's height: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {LIST_MIN, barToRaise, contentLimit, foldHeight, listMax} from '../statusBubbleLogic.js';

test('the list takes what the other cards leave', () => {
    assert.equal(listMax({available: 800, others: 560}), 240);
});

test('the list never shrinks below its minimum, the overflow is the Shell\'s scrolling', () => {
    assert.equal(listMax({available: 600, others: 560}), LIST_MIN);
    assert.equal(listMax({available: 100, others: 560}), LIST_MIN);
});

test('no bound on the card: the list is not bounded either', () => {
    assert.equal(listMax({available: null, others: 560}), null);
    assert.equal(listMax({available: -1, others: 560}), null);
    assert.equal(listMax({available: Number.NaN, others: 560}), null);
});

test('fractions are floored: a bubble never exceeds its bound by a rounding', () => {
    assert.equal(listMax({available: 700.9, others: 400.2}), 300);
});

test('content limit: a gap above the shelf and a gap at the top, less the popup chrome', () => {
    assert.equal(contentLimit({workAreaHeight: 940, gap: 8, chrome: 40}), 884);
});

import {childOpacity, clamp01, collapsedBottom, dragAmount, heightAt, settle} from '../statusBubbleLogic.js';

test('the quick settings are as tall as the collapsed one at 0, the expanded one at 1, linearly between', () => {
    assert.equal(heightAt({collapsed: 200, expanded: 500, amount: 0}), 200);
    assert.equal(heightAt({collapsed: 200, expanded: 500, amount: 1}), 500);
    assert.equal(heightAt({collapsed: 200, expanded: 500, amount: 0.5}), 350);
    assert.equal(heightAt({collapsed: 200, expanded: 500, amount: 1.4}), 500);
    assert.equal(clamp01(-1), 0);
});

test('the collapsed form ends under the first row of tiles, and keeps what lies above it (header, sliders)', () => {
    const items = [{y: 0, bottom: 56, tile: false}, {y: 64, bottom: 116, tile: false}, {y: 124, bottom: 180, tile: true},
        {y: 124, bottom: 180, tile: true}, {y: 188, bottom: 244, tile: true}, {y: 252, bottom: 308, tile: true}];
    assert.equal(collapsedBottom(items), 180);
    assert.equal(collapsedBottom([{y: 0, bottom: 56, tile: false}]), 56);
    assert.equal(collapsedBottom([]), 0);
});

test('a tile fades as the visible height crosses it, wholly there above, gone under', () => {
    assert.equal(childOpacity({y: 188, bottom: 244, visible: 180}), 0);
    assert.equal(childOpacity({y: 188, bottom: 244, visible: 216}), 0.5);
    assert.equal(childOpacity({y: 188, bottom: 244, visible: 244}), 1);
    assert.equal(childOpacity({y: 124, bottom: 180, visible: 400}), 1);
});

test('a drag up expands, a drag down collapses, over the range between the two forms', () => {
    assert.equal(dragAmount({from: 0, startY: 500, y: 400, range: 200}), 0.5);
    assert.equal(dragAmount({from: 0, startY: 500, y: 100, range: 200}), 1);
    assert.equal(dragAmount({from: 1, startY: 500, y: 600, range: 200}), 0.5);
    assert.equal(dragAmount({from: 1, startY: 500, y: 900, range: 200}), 0);
    assert.equal(dragAmount({from: 1, startY: 500, y: 100, range: 0}), 1);
});

test('a release settles on the nearer end, a fling on its direction', () => {
    assert.equal(settle({amount: 0.4}), 0);
    assert.equal(settle({amount: 0.6}), 1);
    assert.equal(settle({amount: 0.4, velocity: -800}), 1);
    assert.equal(settle({amount: 0.9, velocity: 800}), 0);
    assert.equal(settle({amount: 0.4, velocity: -100}), 0);
});

test('the list takes the room the collapsed form frees, and the card keeps its height while the quick settings slide', () => {
    const available = 982, collapsed = 108, expanded = 380;
    const at = amount => listMax({available, others: heightAt({collapsed, expanded, amount})});
    assert.equal(at(0), 874);   // collapsed: the list fills the card
    assert.equal(at(1), 602);   // expanded: what the whole grid leaves
    for (const amount of [0, 0.25, 0.5, 0.75, 1])
        assert.equal(at(amount) + heightAt({collapsed, expanded, amount}), available);
});

test('the list folds its height from natural to nothing (never unfixed on the way)', () => {
    assert.equal(foldHeight({natural: 60, amount: 1}), 60);
    assert.equal(foldHeight({natural: 60, amount: 0.5}), 30);
    assert.equal(foldHeight({natural: 60, amount: 0}), 0);
    assert.equal(foldHeight({natural: 60, amount: -0.2}), 0);
    assert.equal(foldHeight({natural: 60.4, amount: 0.25}), 15);
});

test('the list\'s scroll bar is raised above the content the Shell adds after it', () => {
    const hbar = {}, vbar = {}, view = {};
    assert.equal(barToRaise([hbar, vbar, view], vbar), vbar);
});

test('a bar already painted last, or not in the view, is left alone', () => {
    const vbar = {}, view = {};
    assert.equal(barToRaise([view, vbar], vbar), null);
    assert.equal(barToRaise([view], vbar), null);
    assert.equal(barToRaise([], null), null);
});
