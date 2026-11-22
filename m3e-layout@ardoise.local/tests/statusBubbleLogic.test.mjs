// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the status bubble's height: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {LIST_MIN, contentLimit, listMax} from '../statusBubbleLogic.js';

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
