// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// The lifetime async routines check after each await, and the laser trail's pruning: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {Lifetime} from '../lifetime.js';
import {pruneTrail} from '../penLogic.js';

// The shape of LayoutSwitch._startupLayout: a wait, then creation guarded by the lifetime.
async function startup(lifetime, wait, created) {
    await wait;
    if (lifetime.alive)
        created.push('hotseat');
}

test('a routine that resumes after disable() creates nothing', async () => {
    const lifetime = new Lifetime();
    const created = [];
    let ready;
    const run = startup(lifetime, new Promise(r => { ready = r; }), created);
    lifetime.end();          // disable() during _shelfReady()
    ready();
    await run;
    assert.deepEqual(created, []);
});

test('a routine that resumes while enabled creates its objects', async () => {
    const lifetime = new Lifetime();
    const created = [];
    await startup(lifetime, Promise.resolve(), created);
    assert.deepEqual(created, ['hotseat']);
});

test('a new enable() gets a fresh lifetime, the old one stays ended', () => {
    const first = new Lifetime();
    first.end();
    const second = new Lifetime();
    assert.equal(first.alive, false);
    assert.equal(second.alive, true);
});

test('pruneTrail drops the old points in place and keeps the array', () => {
    const points = [{t: 0}, {t: 100}, {t: 900}, {t: 1000}];
    const same = pruneTrail(points, 1000, 800);
    assert.equal(same, points);
    assert.deepEqual(points.map(p => p.t), [900, 1000]);
    pruneTrail(points, 5000, 800);
    assert.equal(points.length, 0);
});
