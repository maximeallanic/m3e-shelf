// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Which entry a monitor reads (src/monitorEntry.js), no Shell:   gjs -m tests/monitorEntry.test.js
import {monitorEntry} from '../src/monitorEntry.js';

let failed = 0;
const check = (name, got, want) => {
    if (got !== want) {
        failed++;
        console.error(`FAIL ${name}: got ${got}, want ${want}`);
    } else {
        console.log(`ok   ${name}`);
    }
};

const CHROMEOS = 'chromeos', DEFAULTS = 'defaults';
const read = (entries, o) => monitorEntry(entries, {fallback: DEFAULTS, ...o});

check('own id', read({'BOE-1': CHROMEOS}, {id: 'BOE-1', index: 0, sync: true}), CHROMEOS);
check('index key', read({0: CHROMEOS}, {id: 'BOE-1', index: 0, sync: true}), CHROMEOS);
check('id known by the monitor list', read({'PHL-9': CHROMEOS}, {id: undefined, index: 1, availableId: 'PHL-9', sync: false}), CHROMEOS);
// The 2026-12-05 case: the preset's index key was turned into the laptop panel's id, the dock's monitor has none.
check('new monitor, synced: the shared entry', read({'BOE-1': CHROMEOS}, {id: 'PHL-9', index: 0, sync: true}), CHROMEOS);
check('new monitor, not synced: the defaults', read({'BOE-1': CHROMEOS}, {id: 'PHL-9', index: 0, sync: false}), DEFAULTS);
check('no entry at all', read({}, {id: 'PHL-9', index: 0, sync: true}), DEFAULTS);
check('own entry wins over the shared one', read({'BOE-1': CHROMEOS, 'PHL-9': 'own'}, {id: 'PHL-9', index: 1, sync: true}), 'own');
if (failed)
    throw new Error(`${failed} check(s) failed`);
