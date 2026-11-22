// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// The watch of the actors a morph depends on: node --test m3e-layout@ardoise.local/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import {DestroyWatch} from '../destroyWatch.js';
import {flipTransform, moved} from '../flipLogic.js';

// A stand-in for an actor: connect/disconnect, and destroy() that emits 'destroy'. Using a destroyed actor throws, as GJS.
class FakeActor {
    constructor() {
        this.handlers = new Map();
        this.next = 1;
        this.destroyed = false;
    }

    connect(_signal, fn) {
        this._use();
        this.handlers.set(this.next, fn);
        return this.next++;
    }

    disconnect(id) {
        this._use();
        this.handlers.delete(id);
    }

    destroy() {
        const handlers = [...this.handlers.values()];
        this.destroyed = true;
        handlers.forEach(fn => fn());
    }

    _use() {
        if (this.destroyed)
            throw new Error('Object St.BoxLayout has been already disposed');
    }
}

test('the watch is alive until one of its actors is destroyed, and says so once', () => {
    const [a, b] = [new FakeActor(), new FakeActor()];
    const watch = new DestroyWatch([a, b]);
    let calls = 0;
    watch.onDead(() => calls++);
    assert.equal(watch.alive, true);
    b.destroy();
    assert.equal(watch.alive, false);
    a.destroy();
    assert.equal(calls, 1);
});

test('a destroyed actor is never touched again: the watch is released without disconnecting it', () => {
    const [a, b] = [new FakeActor(), new FakeActor()];
    const watch = new DestroyWatch([a, b]);
    a.destroy();
    assert.doesNotThrow(() => watch.release());
    assert.equal(b.handlers.size, 0, 'the live actor is let go');
});

test('a watch released by its owner leaves no handler and never reports', () => {
    const a = new FakeActor();
    const watch = new DestroyWatch([a]);
    let called = false;
    watch.onDead(() => (called = true));
    watch.release();
    a.destroy();
    assert.equal(called, false);
    assert.equal(a.handlers.size, 0);
});

test('a callback registered after the death runs at once', () => {
    const a = new FakeActor();
    const watch = new DestroyWatch([a]);
    a.destroy();
    let called = false;
    watch.onDead(() => (called = true));
    assert.equal(called, true);
});

test('a rect that is not a number gives the identity, never a NaN transform', () => {
    const was = {x: 0, y: 0, width: 10, height: 10};
    const t = flipTransform(was, {x: NaN, y: 0, width: 10, height: Infinity});
    assert.deepEqual(t, {scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0});
    assert.equal(moved(was, {x: NaN, y: 0, width: 10, height: 10}), false);
});
