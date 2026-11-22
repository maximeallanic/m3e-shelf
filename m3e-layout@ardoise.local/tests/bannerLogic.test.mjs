// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the banners' placement and of the shelf's background state: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {POPUP_GAP, bubbleLift, bubbleTopOf, slideFrom} from '../bannerLogic.js';
import {coversShelf} from '../maximizedLogic.js';

test('Chromium keeps 8 between popups and a bubble (kMarginBetweenPopups on ChromeOS)', () => {
    assert.equal(POPUP_GAP, 8);
});

test('no bubble: the banner stays where it rests', () => {
    assert.equal(bubbleLift({binBottom: 1026, bubbleTop: null}), 0);
});

test('a bubble that stops short of the banner moves nothing', () => {
    assert.equal(bubbleLift({binBottom: 600, bubbleTop: 700}), 0);
});

test('a bubble under the banner lifts it to a gap above the bubble', () => {
    assert.equal(bubbleLift({binBottom: 1026, bubbleTop: 700}), 692 - 1026);
});

test('the topmost of several bubbles counts', () => {
    assert.equal(bubbleTopOf([null, 700, 650]), 650);
    assert.equal(bubbleTopOf([null, null]), null);
});

test('the slide comes from the anchored edge: right in LTR, left in RTL', () => {
    assert.equal(slideFrom({width: 360, rtl: false}), 360);
    assert.equal(slideFrom({width: 360, rtl: true}), -360);
});

const win = over => ({normal: true, primary: true, showing: true, minimized: false, fullscreen: false,
    maximizedH: false, maximizedV: false, ...over});

test('the shelf is square only under a maximized or fullscreen window on the primary monitor', () => {
    assert.equal(coversShelf([]), false);
    assert.equal(coversShelf([win({})]), false);
    assert.equal(coversShelf([win({maximizedH: true})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true})]), true);
    assert.equal(coversShelf([win({fullscreen: true})]), true);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, minimized: true})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, primary: false})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, normal: false})]), false);
});
