// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Run: node --test m3e-launcher@ardoise.local/tests/test_layout_model.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {anchorForIndex, bestFolderName, createFolder, dropOn, intoFolder, isFolder, locate, moveInFolder, moveInGrid,
    outOfFolder, pagesFor, plan} from '../layoutModel.js';

const folder = (apps, extra = {}) => ({apps, categories: [], excluded: [], name: 'F', translate: false, ...extra});
const base = () => ({
    order: ['a.desktop', 'b.desktop', 'F1', 'c.desktop', 'F2'],
    folders: {F1: folder(['x.desktop', 'y.desktop', 'z.desktop']), F2: folder(['w.desktop'], {categories: ['Office']})},
});

test('moveInGrid reorders before an anchor, or last', () => {
    const s = moveInGrid(base(), 'c.desktop', 'a.desktop');
    assert.deepEqual(s.order, ['c.desktop', 'a.desktop', 'b.desktop', 'F1', 'F2']);
    assert.deepEqual(moveInGrid(base(), 'a.desktop').order, ['b.desktop', 'F1', 'c.desktop', 'F2', 'a.desktop']);
    assert.deepEqual(moveInGrid(base(), 'F1', 'a.desktop').order, ['F1', 'a.desktop', 'b.desktop', 'c.desktop', 'F2']);
});

test('edits do not mutate their input', () => {
    const s = base();
    const copy = structuredClone(s);
    moveInGrid(s, 'a.desktop', 'F2');
    intoFolder(s, 'a.desktop', 'F1');
    outOfFolder(s, 'x.desktop', null);
    assert.deepEqual(s, copy);
});

test('intoFolder takes an app from the grid, appends or inserts, and lifts the exclusion', () => {
    const s0 = base();
    s0.folders.F2.excluded = ['a.desktop'];
    const s = intoFolder(s0, 'a.desktop', 'F2');
    assert.deepEqual(s.order, ['b.desktop', 'F1', 'c.desktop', 'F2']);
    assert.deepEqual(s.folders.F2.apps, ['w.desktop', 'a.desktop']);
    assert.deepEqual(s.folders.F2.excluded, []);
    assert.deepEqual(intoFolder(base(), 'a.desktop', 'F1', 'y.desktop').folders.F1.apps,
        ['x.desktop', 'a.desktop', 'y.desktop', 'z.desktop']);
});

test('intoFolder from another folder removes the source folder when it empties', () => {
    const s = intoFolder(base(), 'w.desktop', 'F1');
    assert.ok(!isFolder(s, 'F2'));
    assert.deepEqual(s.order, ['a.desktop', 'b.desktop', 'F1', 'c.desktop']);
    assert.equal(s.folders.F1.apps.at(-1), 'w.desktop');
});

test('intoFolder refuses a folder, itself, an unknown folder', () => {
    assert.deepEqual(intoFolder(base(), 'F1', 'F2'), base());
    assert.deepEqual(intoFolder(base(), 'F1', 'F1'), base());
    assert.deepEqual(intoFolder(base(), 'a.desktop', 'nope'), base());
});

test('moveInFolder reorders inside a folder', () => {
    const s = moveInFolder(base(), 'F1', 'z.desktop', 'x.desktop');
    assert.deepEqual(s.folders.F1.apps, ['z.desktop', 'x.desktop', 'y.desktop']);
    assert.deepEqual(moveInFolder(base(), 'F1', 'x.desktop').folders.F1.apps, ['y.desktop', 'z.desktop', 'x.desktop']);
});

test('outOfFolder puts the app in the grid at the anchor and keeps the folder', () => {
    const s = outOfFolder(base(), 'y.desktop', 'c.desktop');
    assert.deepEqual(s.order, ['a.desktop', 'b.desktop', 'F1', 'y.desktop', 'c.desktop', 'F2']);
    assert.deepEqual(s.folders.F1.apps, ['x.desktop', 'z.desktop']);
});

test('outOfFolder of the last app deletes the folder; an anchor on that folder puts the app in its place', () => {
    const s = outOfFolder(base(), 'w.desktop', 'F2');
    assert.ok(!isFolder(s, 'F2'));
    assert.deepEqual(s.order, ['a.desktop', 'b.desktop', 'F1', 'c.desktop', 'w.desktop']);
    const t = outOfFolder(base(), 'w.desktop', 'c.desktop');
    assert.deepEqual(t.order, ['a.desktop', 'b.desktop', 'F1', 'w.desktop', 'c.desktop']);
});

test('outOfFolder of an app of the grid does nothing', () => {
    assert.deepEqual(outOfFolder(base(), 'a.desktop', null), base());
});

test('createFolder: the folder takes the target\'s place with [target, dragged]', () => {
    const s = createFolder(base(), 'a.desktop', 'c.desktop', 'new1', 'Apps');
    assert.deepEqual(s.order, ['new1', 'b.desktop', 'F1', 'F2']);
    assert.deepEqual(s.folders.new1, {apps: ['a.desktop', 'c.desktop'], categories: [], excluded: [], name: 'Apps', translate: false});
});

test('createFolder with a dragged app from a folder; the source folder goes when emptied', () => {
    const s = createFolder(base(), 'a.desktop', 'w.desktop', 'new1', 'N');
    assert.ok(!isFolder(s, 'F2'));
    assert.deepEqual(s.folders.new1.apps, ['a.desktop', 'w.desktop']);
    assert.deepEqual(s.order, ['new1', 'b.desktop', 'F1', 'c.desktop']);
});

test('createFolder refuses folders and itself', () => {
    assert.deepEqual(createFolder(base(), 'a.desktop', 'a.desktop', 'n', 'N'), base());
    assert.deepEqual(createFolder(base(), 'F1', 'a.desktop', 'n', 'N'), base());
    assert.deepEqual(createFolder(base(), 'a.desktop', 'F1', 'n', 'N'), base());
});

test('dropOn: app on app makes a folder, app on folder fills it', () => {
    assert.ok(isFolder(dropOn(base(), 'a.desktop', 'b.desktop', {id: 'n', name: 'N'}), 'n'));
    assert.equal(dropOn(base(), 'a.desktop', 'F1', {id: 'n', name: 'N'}).folders.F1.apps.at(-1), 'a.desktop');
});

test('locate', () => {
    assert.deepEqual(locate(base(), 'b.desktop'), {where: 'grid', index: 1});
    assert.deepEqual(locate(base(), 'y.desktop'), {where: 'folder', folder: 'F1', index: 1});
    assert.equal(locate(base(), 'zz'), null);
});

test('anchorForIndex', () => {
    const order = ['a', 'b', 'c', 'd'];
    assert.equal(anchorForIndex(order, 'a', 2), 'd');      // a ends at index 2: before d
    assert.equal(anchorForIndex(order, 'a', 3), null);     // last
    assert.equal(anchorForIndex(order, 'd', 0), 'a');
    assert.equal(anchorForIndex(order, 'c', -5), 'a');
    assert.equal(anchorForIndex(order, 'a', 99), null);
});

test('bestFolderName: a category shared by every app, translated; else the fallback', () => {
    const cats = {a: ['Office', 'Utility'], b: ['Utility', 'Graphics'], c: ['Game']};
    const names = {'Utility.directory': 'Utilitaires'};
    const tr = d => names[d] ?? null;
    assert.equal(bestFolderName(['a', 'b'], x => cats[x], tr, 'Unnamed Folder'), 'Utilitaires');
    assert.equal(bestFolderName(['a', 'c'], x => cats[x], tr, 'Unnamed Folder'), 'Unnamed Folder');
    assert.equal(bestFolderName(['b', 'a'], x => cats[x], () => null, '無題'), '無題');
});

test('pagesFor keeps the saved page sizes, the last page takes the rest', () => {
    assert.deepEqual(pagesFor(['a', 'b', 'c'], []), [{a: 0, b: 1, c: 2}]);
    assert.deepEqual(pagesFor(['a', 'b', 'c', 'd', 'e'], [2, 2]), [{a: 0, b: 1}, {c: 0, d: 1, e: 2}]);
    assert.deepEqual(pagesFor(['a'], [2, 2]), [{a: 0}]);   // empty trailing pages are dropped
    assert.deepEqual(pagesFor([], []), [{}]);
});

test('plan: a move writes the layout only', () => {
    const before = base();
    const p = plan(before, moveInGrid(before, 'a.desktop', 'F2'));
    assert.deepEqual(p.folders, {});
    assert.deepEqual(p.removed, []);
    assert.equal(p.children, null);
    assert.deepEqual(p.layout, [{'b.desktop': 0, F1: 1, 'c.desktop': 2, 'a.desktop': 3, F2: 4}]);
});

test('plan: a new folder is created and appended to folder-children', () => {
    const before = base();
    const p = plan(before, createFolder(before, 'a.desktop', 'b.desktop', 'new1', 'N'), {children: ['F1', 'F2']});
    assert.deepEqual(Object.keys(p.folders), ['new1']);
    assert.equal(p.folders.new1.created, true);
    assert.deepEqual(p.folders.new1.apps, ['a.desktop', 'b.desktop']);
    assert.deepEqual(p.children, ['F1', 'F2', 'new1']);
});

test('plan: leaving a category based folder excludes the app, entering lifts it', () => {
    const before = base();
    before.folders.F2.apps = ['w.desktop', 'v.desktop'];
    const out = plan(before, outOfFolder(before, 'v.desktop', null));
    assert.deepEqual(out.folders.F2.apps, ['w.desktop']);
    assert.deepEqual(out.folders.F2.excluded, ['v.desktop']);
    const plain = plan(base(), outOfFolder(base(), 'y.desktop', null));
    assert.deepEqual(plain.folders.F1.excluded, []);   // an explicit folder has no category to refill it
    const back = base();
    back.folders.F2.excluded = ['a.desktop'];
    const into = plan(back, intoFolder(back, 'a.desktop', 'F2'));
    assert.deepEqual(into.folders.F2.excluded, []);
});

test('plan: an emptied folder is removed from folder-children', () => {
    const before = base();
    const p = plan(before, outOfFolder(before, 'w.desktop', null), {children: ['F1', 'F2']});
    assert.deepEqual(p.removed, ['F2']);
    assert.deepEqual(p.children, ['F1']);
    assert.ok(!('F2' in p.folders));
});

test('round trip: the layout of a plan reads back as the new order', () => {
    const before = base();
    const after = dropOn(moveInGrid(before, 'c.desktop', 'a.desktop'), 'b.desktop', 'F1', {id: 'n', name: 'N'});
    const p = plan(before, after, {pageSizes: [3, 5], children: ['F1', 'F2']});
    const order = p.layout.flatMap(page => Object.entries(page).sort((x, y) => x[1] - y[1]).map(([id]) => id));
    assert.deepEqual(order, after.order);
    for (const [id, f] of Object.entries(p.folders))
        assert.deepEqual(after.folders[id].apps, f.apps);
});
