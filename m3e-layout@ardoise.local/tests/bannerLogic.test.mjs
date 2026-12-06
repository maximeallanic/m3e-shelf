// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the banners' placement and of the shelf's background state: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {POPUP_GAP, bubbleLift, osdObstacle, osdRise, slideFrom} from '../bannerLogic.js';
import {coversShelf, isSnapped, touchedEdges} from '../maximizedLogic.js';

test('Chromium keeps 8 between popups and a bubble (kMarginBetweenPopups on ChromeOS)', () => {
    assert.equal(POPUP_GAP, 8);
});

test('no obstacle: the banner stays where it rests', () => {
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [null, null]}), 0);
});

test('a bubble as tall as the screen cannot lift the banner off it', () => {
    assert.equal(bubbleLift({binBottom: 1026, binTop: 900, minTop: 0, obstacles: [{top: 20, gap: POPUP_GAP}]}), -900);
    assert.equal(bubbleLift({binBottom: 1026, binTop: 900, minTop: 0, obstacles: [{top: 700, gap: POPUP_GAP}]}), -334);
});

test('an obstacle that stops short of the banner moves nothing', () => {
    assert.equal(bubbleLift({binBottom: 600, obstacles: [{top: 700, gap: POPUP_GAP}]}), 0);
});

test('a bubble under the banner lifts it to a gap above the bubble', () => {
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [{top: 700, gap: POPUP_GAP}]}), 692 - 1026);
});

test('the shelf at the work area\'s bottom moves nothing, a hotseat above it lifts the banner over it', () => {
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [{top: 1032, gap: 6}]}), 0);
    assert.equal(bubbleLift({binBottom: 1074, obstacles: [{top: 1024, gap: 6}]}), -56);
});

test('the highest obstacle decides', () => {
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [{top: 1024, gap: 6}, {top: 700, gap: 8}]}), 692 - 1026);
});

test('the slide comes from the anchored edge: right in LTR, left in RTL', () => {
    assert.equal(slideFrom({width: 360, rtl: false}), 360);
    assert.equal(slideFrom({width: 360, rtl: true}), -360);
});

const win = over => ({normal: true, onShelfMonitor: true, showing: true, minimized: false, fullscreen: false,
    maximizedH: false, maximizedV: false, snapped: false, ...over});

test('the shelf is square only under a maximized or fullscreen window on the primary monitor', () => {
    assert.equal(coversShelf([]), false);
    assert.equal(coversShelf([win({})]), false);
    assert.equal(coversShelf([win({maximizedH: true})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true})]), true);
    assert.equal(coversShelf([win({fullscreen: true})]), true);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, minimized: true})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, onShelfMonitor: false})]), false);
    assert.equal(coversShelf([win({maximizedH: true, maximizedV: true, normal: false})]), false);
});

test('a shelf reaching a monitor edge is square on that side; one clear of both edges keeps its round corners', () => {
    const monitor = {x: 0, width: 1410};
    assert.deepEqual(touchedEdges({x: 0, width: 1410}, monitor), {left: true, right: true});
    assert.deepEqual(touchedEdges({x: 0, width: 800}, monitor), {left: true, right: false});
    assert.deepEqual(touchedEdges({x: 610, width: 800}, monitor), {left: false, right: true});
    assert.deepEqual(touchedEdges({x: 100, width: 1000}, monitor), {left: false, right: false});
    // a second monitor on the right: the edges are the monitor's own
    assert.deepEqual(touchedEdges({x: 1410, width: 1920}, {x: 1410, width: 1920}), {left: true, right: true});
});

test('an OSD box is an obstacle POPUP_GAP above its top edge; none shown, none', () => {
    assert.deepEqual(osdObstacle(940), {top: 940, gap: POPUP_GAP});
    assert.equal(osdObstacle(null), null);
    assert.equal(osdObstacle(NaN), null);
});

test('ChromeOS order from the bottom: shelf, OSD, banner', () => {
    // Shelf top at 1032, the OSD's box between 972 and 1026 (clear of the shelf by 6), a banner resting at 1026.
    const shelf = {top: 1032, gap: 6};
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [shelf, null]}), 0);
    assert.equal(bubbleLift({binBottom: 1026, obstacles: [shelf, osdObstacle(972)]}), 972 - 8 - 1026);
});

test('the OSD rises over the shelf by the same rule as a banner; nothing under it, nothing to clear', () => {
    assert.equal(osdRise({restBottom: 1074, shelfTop: 1024, gap: 6}), 56);
    assert.equal(osdRise({restBottom: 1026, shelfTop: 1032, gap: 6}), 0);
    assert.equal(osdRise({restBottom: 1074, shelfTop: null, gap: 6}), 0);
});

test('a snapped window covers the shelf as a maximized one does (ChromeOS clamshell), a minimized or other-monitor one does not', () => {
    assert.equal(coversShelf([win({snapped: true})]), true);
    assert.equal(coversShelf([win({snapped: true, minimized: true})]), false);
    assert.equal(coversShelf([win({snapped: true, onShelfMonitor: false})]), false);
    assert.equal(coversShelf([win({snapped: true, showing: false})]), false);
    assert.equal(coversShelf([win({}), win({fullscreen: true, minimized: true}), win({maximizedH: true, maximizedV: true})]), true);
});

test('a window is snapped when it spans the work area\'s height and is flush with one side only', () => {
    const area = {x: 0, y: 0, width: 1410, height: 890};
    assert.equal(isSnapped({x: 0, y: 0, width: 705, height: 890}, area), true);
    assert.equal(isSnapped({x: 705, y: 0, width: 705, height: 890}, area), true);
    assert.equal(isSnapped({x: 0, y: 0, width: 1410, height: 890}, area), false);   // the whole area: maximized, not snapped
    assert.equal(isSnapped({x: 0, y: 0, width: 705, height: 440}, area), false);    // a quarter
    assert.equal(isSnapped({x: 300, y: 0, width: 600, height: 890}, area), false);  // full height but floating between the sides
    assert.equal(isSnapped({x: 0, y: 40, width: 705, height: 700}, area), false);
    assert.equal(isSnapped({x: 1, y: 1, width: 704, height: 889}, area), true);     // frame rounding
});
