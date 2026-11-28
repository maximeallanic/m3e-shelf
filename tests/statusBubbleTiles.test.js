// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Pure rules of the collapsed form's tiles (statusBubbleLogic.js), no Shell, no display:
//   gjs -m tests/statusBubbleTiles.test.js
import {collapsedPlan, hiddenWhenCollapsed, iconShift, leadOf, tilePose} from '../m3e-layout@ardoise.local/statusBubbleLogic.js';

let failed = 0;
const same = (name, got, want) => {
    const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
    if (a !== b) {
        failed++;
        printerr(`FAIL ${name}: got ${a}, want ${b}`);
    } else {
        print(`ok   ${name}`);
    }
};

const spacing = {column: 12, row: 12};
// The bench's grid: 408 px, four columns of 93, one icon tile then large tiles (two columns, 198).
const expanded = [{x: 0, y: 52, w: 93, h: 56}, {x: 105, y: 52, w: 198, h: 56}, {x: 0, y: 120, w: 198, h: 56},
    {x: 210, y: 120, w: 198, h: 56}, {x: 0, y: 188, w: 198, h: 56}];
const plan = collapsedPlan({expanded, gridW: 408, columns: 4, spacing});
same('collapsed: one column wide each, four to a row', plan.map(p => [p.x, p.y, p.w, p.row]),
    [[0, 52, 93, 0], [105, 52, 93, 0], [210, 52, 93, 0], [315, 52, 93, 0], [0, 120, 93, 1]]);
same('collapsed: the first row stays shown, the next is hidden', plan.map(hiddenWhenCollapsed), [false, false, false, false, true]);
const rtl = collapsedPlan({expanded, gridW: 408, columns: 4, spacing, rtl: true});
same('collapsed, right-to-left: the rows are mirrored', rtl.map(p => p.x), [315, 210, 105, 0, 315]);
same('collapsed: no tile, no plan', collapsedPlan({expanded: [], gridW: 408, columns: 4, spacing}), []);
// The expand control is the last box of the grid: it takes the last column of the first row, the tiles fill the others.
const withControl = expanded.concat([{x: 0, y: 256, w: 93, h: 56}]);
const planC = collapsedPlan({expanded: withControl, gridW: 408, columns: 4, spacing, control: true});
same('control: last column of the first row, three tiles before it, the rest hidden below',
    planC.map(p => [p.x, p.y, p.row]), [[0, 52, 0], [105, 52, 0], [210, 52, 0], [0, 120, 1], [105, 120, 1], [315, 52, 0]]);
same('control: never hidden', planC.map(hiddenWhenCollapsed), [false, false, false, true, true, false]);
same('control: fewer tiles than columns, it still keeps the last column',
    collapsedPlan({expanded: expanded.slice(0, 1).concat([{x: 0, y: 120, w: 93, h: 56}]), gridW: 408, columns: 4, spacing, control: true}).map(p => [p.x, p.row]),
    [[0, 0], [315, 0]]);
same('control: alone', collapsedPlan({expanded: [{x: 0, y: 52, w: 93, h: 56}], gridW: 408, columns: 4, spacing, control: true}).map(p => [p.x, p.row]), [[315, 0]]);
same('control, right-to-left: the last column is the left one', collapsedPlan({expanded: withControl, gridW: 408, columns: 4, spacing, rtl: true, control: true}).map(p => p.x),
    [315, 210, 105, 315, 210, 0]);
same('control: the pose at 1 is the expanded box', tilePose({collapsed: planC[5], expanded: withControl[5], amount: 1}), {dx: 0, dy: 0, width: 93});
same('control: the pose at 0 is the last column of the first row', tilePose({collapsed: planC[5], expanded: withControl[5], amount: 0}), {dx: 315, dy: -204, width: 93});
same('lead: left edge, or right edge when mirrored', [leadOf(expanded[1], false), leadOf(expanded[1], true)], [105, 303]);

same('pose at 0 is the collapsed box', tilePose({collapsed: plan[3], expanded: expanded[3], amount: 0}), {dx: 105, dy: -68, width: 93});
same('pose at 1 is the expanded box', tilePose({collapsed: plan[3], expanded: expanded[3], amount: 1}), {dx: 0, dy: 0, width: 198});
same('pose half way', tilePose({collapsed: plan[3], expanded: expanded[3], amount: 0.5}), {dx: 52.5, dy: -34, width: 145.5});
same('pose is clamped', tilePose({collapsed: plan[3], expanded: expanded[3], amount: 7}).width, 198);
// Right-to-left: the layout puts the cell at the right, the tile stays at the right edge of it, the lead is the right edge.
const rtlExpanded = {x: 210, y: 120, w: 198, h: 56};
same('pose, right-to-left: the lead edge (the right one) travels to the left', tilePose({collapsed: rtl[3], expanded: rtlExpanded, amount: 0, rtl: true}).dx, 93 - 408);

same('icon: centred at the collapsed width, in place when expanded',
    [iconShift({width: 93, iconW: 24, pad: 6, effects: 0}), iconShift({width: 198, iconW: 24, pad: 6, effects: 1})], [28.5, 0]);
same('icon: mirrored in right-to-left', iconShift({width: 93, iconW: 24, pad: 6, effects: 0, rtl: true}), -28.5);
same('icon: follows the effects', iconShift({width: 93, iconW: 24, pad: 6, effects: 0.5}), 14.25);

if (failed > 0)
    imports.system.exit(1);
