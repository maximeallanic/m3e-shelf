// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the shelf's notification indicators: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {ICONS_MIN_DISPLAY, MAX_COUNT, MAX_ICONS, accessibleName, formatNumber, joinList, localeTag, plan} from '../notificationLogic.js';

const n = (id, extra = {}) => ({id, resident: false, critical: false, ...extra});
const many = k => Array.from({length: k}, (_, i) => n(`n${i}`));
const wide = {quiet: false, longSide: 1410};

test('Chromium shows at most 2 icons, counts to 9 and switches to the plus above (constants)', () => {
    assert.equal(MAX_ICONS, 2);
    assert.equal(MAX_COUNT, 9);
    assert.equal(ICONS_MIN_DISPLAY, 768);
});

test('no notification: nothing shows', () => {
    assert.deepEqual(plan({notifications: [], ...wide}), {dnd: false, icons: [], counter: null});
});

test('ordinary notifications give a counter of the total and no icon', () => {
    const p = plan({notifications: many(3), ...wide});
    assert.equal(p.icons.length, 0);
    assert.deepEqual(p.counter, {value: 3, plus: false, total: 3});
});

test('the counter caps at 9: ten and more show the plus', () => {
    assert.deepEqual(plan({notifications: many(9), ...wide}).counter, {value: 9, plus: false, total: 9});
    assert.deepEqual(plan({notifications: many(10), ...wide}).counter, {value: 10, plus: true, total: 10});
    assert.deepEqual(plan({notifications: many(250), ...wide}).counter, {value: 10, plus: true, total: 250});
});

test('a resident or critical notification gets an icon; the counter counts the others', () => {
    const list = [n('a'), n('b', {resident: true}), n('c'), n('d', {critical: true})];
    const p = plan({notifications: list, ...wide});
    assert.deepEqual(p.icons.map(i => i.id), ['b', 'd']);
    assert.deepEqual(p.counter, {value: 2, plus: false, total: 2});
});

test('only the two newest qualifying notifications get icons, the newest last', () => {
    const list = [n('a', {resident: true}), n('b', {resident: true}), n('c', {resident: true})];
    const p = plan({notifications: list, ...wide});
    assert.deepEqual(p.icons.map(i => i.id), ['b', 'c']);
    assert.deepEqual(p.counter, {value: 1, plus: false, total: 1});
});

test('icons only: no counter when nothing else is left', () => {
    const p = plan({notifications: [n('a', {resident: true})], ...wide});
    assert.equal(p.icons.length, 1);
    assert.equal(p.counter, null);
});

test('a small display shows the total as a counter and no icon', () => {
    const p = plan({notifications: [n('a', {resident: true}), n('b')], quiet: false, longSide: 700});
    assert.equal(p.icons.length, 0);
    assert.deepEqual(p.counter, {value: 2, plus: false, total: 2});
});

test('do not disturb shows its icon and neither icons nor counter', () => {
    assert.deepEqual(plan({notifications: many(4), quiet: true, longSide: 1410}), {dnd: true, icons: [], counter: null});
});

test('locale tags come from the environment name, never a fixed language', () => {
    assert.equal(localeTag('fr_FR.UTF-8'), 'fr-FR');
    assert.equal(localeTag('ar_EG.UTF-8@x'), 'ar-EG');
    assert.equal(localeTag('C'), undefined);
    assert.equal(localeTag(undefined), undefined);
});

test('digits are the locale\'s', () => {
    assert.equal(formatNumber(3, 'en'), '3');
    assert.equal(formatNumber(3, 'ar-EG'), '٣');
    assert.equal(formatNumber(3, 'hi-IN-u-nu-deva'), '३');
    assert.equal(formatNumber(3, 'not a tag !!'), formatNumber(3));
});

const t = {gettext: s => s, ngettext: (one, other, k) => (k === 1 ? one : other)};

test('the accessible name states the count with the catalog\'s plural, in the locale\'s digits', () => {
    assert.equal(accessibleName(plan({notifications: many(1), ...wide}), [], t, 'en'), '1 notification');
    assert.equal(accessibleName(plan({notifications: many(3), ...wide}), [], t, 'en'), '3 notifications');
    assert.equal(accessibleName(plan({notifications: many(3), ...wide}), [], t, 'ar-EG'), '٣ notifications');
    assert.equal(accessibleName(plan({notifications: many(0), ...wide}), [], t, 'en'), '');
    assert.equal(accessibleName({dnd: true, icons: [], counter: null}, [], t, 'en'), 'Do not disturb');
});

test('with icons, their titles and the count of the others are named', () => {
    const state = plan({notifications: [n('a', {resident: true}), n('b'), n('c')], ...wide});
    assert.equal(accessibleName(state, ['Recording'], t, 'en'), '1 important notification, Recording, and 2 other notifications');
    assert.equal(joinList(['x', '', 'y'], 'en'), 'x and y');
});
