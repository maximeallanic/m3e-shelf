// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// The hold rule of a file above a shelf icon, with a fake timer (no Shell, no display):
//   gjs -m tests/fileHover.test.js     (or: node tests/fileHover.test.js)
import {FILE_HOVER_MS, FileHover} from '../src/fileHover.js';

let failed = 0;
const check = (name, got, want) => {
    if (got !== want) {
        failed++;
        console.error(`FAIL ${name}: got ${got}, want ${want}`);
    } else {
        console.log(`ok   ${name}`);
    }
};

const make = () => {
    const log = [];
    const timers = {pending: null, set(ms, fn) { this.pending = {ms, fn}; return 7; }, clear() { this.pending = null; }};
    const hover = new FileHover({timers, onEnter: () => log.push('enter'), onHold: () => log.push('hold'), onLeave: () => log.push('leave')});
    return {log, timers, hover};
};

{
    const {log, timers, hover} = make();
    hover.motion();
    check('entering marks the icon at once', log.join(), 'enter');
    check('the hold waits FILE_HOVER_MS', timers.pending.ms, FILE_HOVER_MS);
    hover.motion();
    hover.motion();
    check('more motion over the same icon changes nothing', log.join(), 'enter');
    timers.pending.fn();
    check('the application comes forward only at the hold', log.join(), 'enter,hold');
    hover.leave();
    check('leaving removes the layer', log.join(), 'enter,hold,leave');
}
{
    const {log, timers, hover} = make();
    hover.motion();
    hover.leave();
    check('a pass over the icon never brings the application forward', log.join(), 'enter,leave');
    check('the pending hold is cancelled', timers.pending, null);
    hover.leave();
    check('leaving twice is harmless', log.join(), 'enter,leave');
}
{
    const {log, hover} = make();
    hover.leave();
    check('leaving an icon never entered is harmless', log.length, 0);
    hover.motion();
    hover.leave();
    hover.motion();
    check('a second visit enters again', log.join(), 'enter,leave,enter');
}
if (failed) {
    console.error(`${failed} failed`);
    throw new Error('fileHover tests failed');
}
