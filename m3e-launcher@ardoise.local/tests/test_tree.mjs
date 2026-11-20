// Run: node --test m3e-launcher@ardoise.local/tests/test_tree.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {findDescendant} from '../tree.js';

const node = (name, ...kids) => ({name, get_children: () => kids});

test('finds a nested descendant by predicate, depth first', () => {
    const target = node('scroll');
    const root = node('view', node('a', node('b', target)), node('scroll2'));
    assert.equal(findDescendant(root, n => n.name.startsWith('scroll')), target);
});

test('null when absent, root itself is not matched', () => {
    const root = node('view', node('a'));
    assert.equal(findDescendant(root, n => n.name === 'view'), null);
    assert.equal(findDescendant(root, n => n.name === 'zzz'), null);
});
