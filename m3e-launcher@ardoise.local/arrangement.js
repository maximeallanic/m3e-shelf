// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// What the panel does with the outcome of an arranging drag (launcherDrag.js) or of a Ctrl + arrow key: which tile and which
// grid the drag started in, how the panel adopts the new order without rebuilding the tiles (the dragged tile is settling at its
// new cell: a rebuild would make them all pop), when a rebuild is due (a folder was made, filled or emptied), and how a
// cancelled drag is undone. Functions of the panel rather than methods, to keep panel.js (search, pages, keys) small: they use
// its private tile lists on purpose.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

// Tells assistive technology that a tile can be moved, and how without a pointer.
export function describe(tile) {
    tile.get_accessible()?.set_description(_('Drag, or press Ctrl and an arrow key, to move'));
}

// Where the dragged `source` lives: {grid, folder} (folder: the open folder's id, or null for the main grid), or null.
export function dragContext(panel, source) {
    if (panel.mainGrid()?.tiles().includes(source))
        return {grid: panel.mainGrid(), folder: null};
    const overlay = panel.folderOverlay();
    if (overlay?.tiles.includes(source))
        return {grid: overlay.grid, folder: panel._folder.entry.id};
    return null;
}

// The grid's tile lists after `list` became the order of `grid` (the recent row's tiles stay before the grid's).
function adoptOrder(panel, grid, list) {
    if (grid === panel.mainGrid()) {
        const recent = panel._mainTiles.filter(t => !panel._gridTiles.includes(t));
        panel._gridTiles = list;
        panel._mainTiles = [...recent, ...list];
        if (!panel._folder)
            panel._tiles = panel._mainTiles;
    } else {
        panel._folder.overlay.setTiles(list);
        panel._tiles = list;
    }
}

const sameFolders = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The drag `d` was dropped and written. A change of order alone is adopted in place; anything that touched a folder rebuilds
// (once the Shell has finished the drop: the next idle).
export function arranged(panel, d) {
    panel._entries = panel._model.entries();
    const orderOnly = sameFolders(d.state.folders, d.committed.folders) && !d.ghost;
    if (orderOnly && d.grid === panel.mainGrid()) {
        adoptOrder(panel, d.grid, d.list);
    } else if (!d.ghost && d.grid === panel.folderGrid() && d.committed.folders[d.folder]) {
        adoptOrder(panel, d.grid, d.list);   // the folder tile's preview is redrawn when the folder closes (panel._folderGone)
    } else {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            panel.rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }
}

// The drag ended without a drop: the grid goes back to the order it had.
export function restore(panel, d) {
    if (d.ghost) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            panel.rebuild();
            return GLib.SOURCE_REMOVE;
        });
        return;
    }
    if (d.grid.tiles().some((t, i) => t !== d.initial[i]))
        d.grid.reorder(d.initial);
}

// Ctrl + arrow: the selected tile moves one cell (Left/Right) or one row (Up/Down), mirrored in a right-to-left layout.
// Returns true when the key was taken. The grid's own selection keys (no Ctrl) are the panel's.
export function keyMove(panel, drag, symbol, state) {
    if (!(state & Clutter.ModifierType.CONTROL_MASK) || panel._index < 0 || !panel._model.store.writable)
        return false;
    const grid = panel.folderGrid() ?? panel.mainGrid();
    const tile = panel._tiles[panel._index];
    if (!grid || !tile || !grid.tiles().includes(tile))
        return false;
    const rtl = panel.get_text_direction() === Clutter.TextDirection.RTL;
    const columns = grid.geometry().columns;
    const delta = {
        [Clutter.KEY_Left]: rtl ? 1 : -1, [Clutter.KEY_Right]: rtl ? -1 : 1,
        [Clutter.KEY_Up]: -columns, [Clutter.KEY_Down]: columns,
    }[symbol];
    if (delta === undefined)
        return false;
    const next = drag.moveByKey(grid, panel._folder?.entry.id ?? null, tile, delta);
    if (!next)
        return true;
    panel._entries = panel._model.entries();
    adoptOrder(panel, grid, next);
    panel._index = panel._tiles.indexOf(tile);
    return true;
}
