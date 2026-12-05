// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Where a dragged tile is over a grid of homogeneous cells filled in reading order (buildGrid in tiles.js). Pure functions, no
// GNOME import: unit-tested with node. Positions are in the grid's own coordinates (stage point through
// transform_stage_point). A grid is `g` = {columns, tileWidth, tileHeight, columnGap, rowGap, rtl, iconSize, iconCentreY}.
//
// The model follows the Shell's grid and ChromeOS's (ash/app_list/views/apps_grid_view.cc): over the edge of a cell the
// dragged icon takes that cell and the others make room (reorder, after kReorderDelay); over the icon itself, an app makes
// a folder and a folder takes the app in (DragPointIsOverItem: the icon's circle, folder_bubble_radius).

// Timings. Reorder: ash/app_list/views/apps_grid_view.cc kReorderDelay = 120 ms. Folder: the Shell's own grid shows the
// folder preview after 500 ms over an icon (appDisplay.js FolderIcon._setHoveringByDnd), ChromeOS after five reorder delays
// (600 ms, the reorder timer started with kReorderDelay * 5); the Shell's 500 ms is kept (F-f3-13).
export const REORDER_DELAY = 120;
export const FOLDER_DELAY = 500;
// ash/app_list/views/app_list_item_view.cc: a touch drag starts after a 300 ms long press, a mouse drag after 200 ms
// (the Shell's DND uses its own 200 ms threshold, appDisplay.js AppViewItem).
export const DRAG_DELAY_TOUCH = 300;
export const DRAG_DELAY_MOUSE = 200;

// Origin of cell `index` (logical, reading order) in the grid; in RTL the columns are mirrored (tiles.js buildGrid).
export function cellOrigin(index, g) {
    const column = index % g.columns;
    const visual = g.rtl ? g.columns - 1 - column : column;
    return {x: visual * (g.tileWidth + (g.columnGap ?? 0)), y: Math.floor(index / g.columns) * (g.tileHeight + (g.rowGap ?? 0))};
}

// The cell under (x, y) among `count` tiles, and the zone of the cell: 'on' the icon, else 'before' / 'after' by the half
// of the cell the point is in, in reading order (so mirrored in RTL). A point beyond the last tile is 'after' the last one.
export function hit(x, y, g, count) {
    if (count === 0)
        return {index: -1, zone: 'after'};
    const pitchX = g.tileWidth + (g.columnGap ?? 0);
    const pitchY = g.tileHeight + (g.rowGap ?? 0);
    const rows = Math.ceil(count / g.columns);
    const row = Math.max(0, Math.min(rows - 1, Math.floor(y / pitchY)));
    const visual = Math.max(0, Math.min(g.columns - 1, Math.floor(x / pitchX)));
    const column = g.rtl ? g.columns - 1 - visual : visual;
    let index = row * g.columns + column;
    if (index > count - 1)
        return {index: count - 1, zone: 'after'};
    const origin = cellOrigin(index, g);
    const lx = x - origin.x - g.tileWidth / 2;
    const ly = y - origin.y - (g.iconCentreY ?? g.tileHeight / 2);
    const radius = (g.iconSize ?? g.tileWidth / 2) / 2;
    if (lx * lx + ly * ly <= radius * radius)
        return {index, zone: 'on'};
    const left = lx < 0;
    return {index, zone: left !== !!g.rtl ? 'before' : 'after'};
}

// `list` with the item at `from` moved to index `to` (a new array).
export function moved(list, from, to) {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
    return next;
}

// The state of one drag over a grid, between pointer events. `now` is a clock in ms. It says what to do next:
//   {reorder: index}   the dragged tile has stayed REORDER_DELAY over the same cell: move it there;
//   {folder: index}    the pointer has rested FOLDER_DELAY over the icon of cell `index`: show it as a drop target;
// Both are given once per resting place; null otherwise. `at`: the cell the dragged tile occupies now.
export class Hover {
    constructor() {
        this._key = null;
        this._since = 0;
        this._fired = false;
    }

    reset() {
        this._key = null;
        this._fired = false;
    }

    // `over` = hit() result; `at` = cell the dragged tile is in; null `over` when the pointer is outside the grid.
    update(over, at, now) {
        if (!over || over.index < 0 || (over.index === at && over.zone !== 'on')) {
            this.reset();
            return null;
        }
        const key = `${over.index}:${over.zone === 'on' ? 'on' : 'edge'}`;
        if (key !== this._key) {
            this._key = key;
            this._since = now;
            this._fired = false;
            return null;
        }
        if (this._fired)
            return null;
        if (over.zone === 'on') {
            if (over.index === at || now - this._since < FOLDER_DELAY)
                return null;
            this._fired = true;
            return {folder: over.index};
        }
        if (now - this._since < REORDER_DELAY)
            return null;
        this._fired = true;
        return {reorder: over.index};
    }
}
