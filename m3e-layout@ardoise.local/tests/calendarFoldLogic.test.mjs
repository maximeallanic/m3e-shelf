// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the calendar's fold: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {foldDelta, foldNeeded, weekRow} from '../calendarFoldLogic.js';

test('room enough for the month and the list: no fold', () => {
    assert.equal(foldNeeded({available: 1000, calendar: 450, rest: 330, min: 120}), false);
});

test('the list would fall under its minimum: fold', () => {
    assert.equal(foldNeeded({available: 880, calendar: 450, rest: 330, min: 120}), true);
});

test('exactly the minimum is room enough', () => {
    assert.equal(foldNeeded({available: 900, calendar: 450, rest: 330, min: 120}), false);
});

test('no bound on the card: the threshold is the available height only, never folded without one', () => {
    assert.equal(foldNeeded({available: null, calendar: 450, rest: 330, min: 120}), false);
    assert.equal(foldNeeded({available: Number.NaN, calendar: 450, rest: 330, min: 120}), false);
});

test('the week row of a date, whatever the day the weeks start on', () => {
    const same = (a, b) => a === b;
    const days = Array.from({length: 42}, (_, i) => i);   // the grid is the Shell's: first day of the week first
    assert.equal(weekRow(days, 0, same), 0);
    assert.equal(weekRow(days, 6, same), 0);
    assert.equal(weekRow(days, 7, same), 1);
    assert.equal(weekRow(days, 41, same), 5);
    assert.equal(weekRow(days, 99, same), -1);
});

test('the fold takes off every row but one', () => {
    assert.equal(foldDelta({rows: 6, rowHeight: 48}), 240);
    assert.equal(foldDelta({rows: 1, rowHeight: 48}), 0);
});
