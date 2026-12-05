// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Drag and drop in the launcher: reorder the tiles, drop an app on another to make a folder, on a folder to put it in,
// drag one out of an open folder back to the grid. The drag itself is the Shell's (dnd.js: the tiles are the Shell's
// AppIcon, or follow its protocol, and announce themselves through Main.overview's item-drag signals, like in the
// overview's grid); the decisions are layoutModel.js's and dropTarget.js's (pure, tested); the data is the Shell's own
// (layoutStore.js writes app-picker-layout and app-folders). This file is the glue: it watches the pointer, previews the
// new order by sliding the tiles (grid.js reorder), and commits on drop.
//
// ChromeOS reference (ash/app_list/views/apps_grid_view.cc): the others make room after kReorderDelay, an icon rested on
// another one becomes a drop target (folder), dragging out of an open folder closes it and drops in the grid.
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Hover, hit, moved} from './dropTarget.js';
import {anchorForIndex, dropOn, isFolder, moveInFolder, moveInGrid, outOfFolder} from './layoutModel.js';
import {playHaptic} from './motion.js';
import {arranged, dragContext, restore} from './arrangement.js';

const TICK = 40;          // ms between two looks at a pointer that rests
const SCROLL_EDGE = 48;   // px from the top or bottom of the grid where it scrolls under the dragged tile
const SCROLL_STEP = 14;   // px per tick

const contains = (r, x, y) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

export function stageRect(actor) {
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return {x, y, width, height};
}

export class LauncherDrag {
    // `panel`: the LauncherPanel (it answers dragContext(), gridActor access and arranged(); see panel.js).
    constructor(panel, store) {
        this._panel = panel;
        this._store = store;
        this._drag = null;
        this._monitor = null;
        this._timer = 0;
        Main.overview.connectObject(
            'item-drag-begin', (_o, source) => this._begin(source),
            'item-drag-cancelled', (_o, source) => this._cancelled(source),
            'item-drag-end', (_o, source) => this._end(source),
            this);
    }

    destroy() {
        Main.overview.disconnectObject(this);
        this._stop();
        this._drag = null;
    }

    // True while a tile is dragged (the panel keeps a closed folder's tiles alive until it ends).
    get active() {
        return this._drag !== null;
    }

    // --- the Shell's drop target protocol (this object is the `_delegate` of the panel and of the folder's overlay) ----

    handleDragOver(source) {
        return this._drag?.source === source ? DND.DragMotionResult.MOVE_DROP : DND.DragMotionResult.CONTINUE;
    }

    acceptDrop(source) {
        const d = this._drag;
        if (!d || d.source !== source)
            return false;
        const over = this._over();
        if (!over)
            return false; // dropped outside the grid: the drag is cancelled and the tile goes back
        const before = d.state;
        const after = this._outcome(d, over);
        if (after !== before)
            this._store.write(before, after);
        d.committed = after;
        return true;
    }

    // What the drop makes of the state: a folder (dropped on an app), the app in a folder, or the new order of the preview.
    _outcome(d, over) {
        const target = this._targetOf(d, over);
        const state = d.state;
        if (target) {
            const folder = isFolder(state, target.id) ? null : this._store.newFolder([target.app, d.source.app]);
            return dropOn(state, d.id, target.id, folder);
        }
        const at = d.list.indexOf(d.dragTile);
        const anchor = d.list[at + 1]?.id ?? null;
        if (d.folder !== null && d.grid === this._panel.folderGrid())
            return moveInFolder(state, d.folder, d.id, anchor);
        return d.from === 'folder' ? outOfFolder(state, d.id, anchor) : moveInGrid(state, d.id, anchor);
    }

    // The tile the pointer is over the icon of (a drop on it makes or fills a folder), for an app being dragged.
    _targetOf(d, over) {
        if (over.zone !== 'on' || d.isFolder)
            return null;
        const tile = d.list[over.index];
        return tile && tile !== d.dragTile && !tile.isGhost ? tile : null;
    }

    // --- a drag ---------------------------------------------------------------------------------------------------------

    _begin(source) {
        const context = dragContext(this._panel, source);
        if (!context)
            return;
        playHaptic('touche');
        const list = context.grid.tiles();
        this._drag = {
            source, id: source.id, isFolder: source instanceof St.Button && !source.app,
            grid: context.grid, folder: context.folder, from: context.folder ? 'folder' : 'grid',
            list, initial: [...list], dragTile: source, ghost: null, hover: new Hover(), over: null, target: null,
            committed: null, cancelled: false, state: this._store.state(this._panel.entries),
        };
        this._ptr = null;
        this._monitor = {dragMotion: event => this._motion(event)};
        DND.addDragMonitor(this._monitor);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK, () => {
            this._step();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _motion(event) {
        if (this._drag?.source !== event.source)
            return DND.DragMotionResult.CONTINUE;
        this._ptr = {x: event.x, y: event.y};
        this._follow();
        this._step();
        return DND.DragMotionResult.CONTINUE;
    }

    // An app dragged out of the open folder: when the pointer leaves the folder's card the folder closes and the app
    // goes on in the grid, as a gap that the others make room around (a ghost of its size, in the grid after the folder).
    _follow() {
        const d = this._drag;
        const overlay = this._panel.folderOverlay();
        if (!overlay || d.from !== 'folder' || d.ghost)
            return;
        if (contains(stageRect(overlay.card), this._ptr.x, this._ptr.y))
            return;
        const main = this._panel.mainGrid();
        const ghost = new St.Widget({width: d.source.width, height: d.source.height, opacity: 0});
        ghost.id = d.id;
        ghost.isGhost = true;
        const list = main.tiles();
        list.splice(list.findIndex(t => t.id === d.folder) + 1, 0, ghost);
        main.reorder(list);
        Object.assign(d, {ghost, grid: main, list, dragTile: ghost, initial: d.initial});
        this._panel.fadeFolderOut('Fast');
    }

    // The cell under the pointer in the active grid, null when the pointer is outside the part of it that is shown.
    _over() {
        const d = this._drag;
        if (!d || !this._ptr)
            return null;
        const view = d.grid === this._panel.folderGrid() ? this._panel.folderOverlay()?.scroll : this._panel.scroll;
        if (!view || !contains(stageRect(view), this._ptr.x, this._ptr.y))
            return null;
        const [ok, x, y] = d.grid.transform_stage_point(this._ptr.x, this._ptr.y);
        if (!ok)
            return null;
        const over = hit(x, y, d.grid.geometry(), d.list.length);
        // A folder cannot go into a folder: over an icon it keeps reordering.
        return d.isFolder && over.zone === 'on' ? {...over, zone: 'before'} : over;
    }

    // Called on motion and every TICK: lets the delays elapse, scrolls near the edge, applies what is due.
    _step() {
        const d = this._drag;
        if (!d)
            return;
        const over = this._over();
        d.over = over;
        this._autoScroll();
        const act = d.hover.update(over, d.list.indexOf(d.dragTile), GLib.get_monotonic_time() / 1000);
        const target = over && !d.isFolder && over.zone === 'on' ? d.list[over.index] : null;
        if (d.target && d.target !== target)
            this._mark(null);
        if (!act)
            return;
        if (act.reorder !== undefined) {
            d.list = moved(d.list, d.list.indexOf(d.dragTile), act.reorder);
            d.grid.reorder(d.list);
            d.hover.reset();
        } else if (target && !target.isGhost && target !== d.dragTile) {
            this._mark(target);
            playHaptic('ancrage-arme');
        }
    }

    _mark(tile) {
        const d = this._drag;
        d.target?.setDropTarget?.(false);
        d.target = tile;
        tile?.setDropTarget?.(true);
    }

    // The page edge scroll of the Shell's grid, for a scrolled grid: near the top or bottom the grid moves under the tile.
    _autoScroll() {
        const d = this._drag;
        const view = d.grid === this._panel.folderGrid() ? this._panel.folderOverlay()?.scroll : this._panel.scroll;
        if (!view || !this._ptr)
            return;
        const box = stageRect(view);
        if (!contains(box, this._ptr.x, this._ptr.y))
            return;
        const adj = view.vadjustment;
        if (this._ptr.y < box.y + SCROLL_EDGE)
            adj.value = Math.max(0, adj.value - SCROLL_STEP);
        else if (this._ptr.y > box.y + box.height - SCROLL_EDGE)
            adj.value = Math.min(adj.upper - adj.page_size, adj.value + SCROLL_STEP);
    }

    _cancelled(source) {
        if (this._drag?.source === source)
            this._drag.cancelled = true;
    }

    // The drag is over (dropped, or cancelled and the tile is back): the preview becomes the arrangement, or is undone.
    _end(source) {
        const d = this._drag;
        if (!d || d.source !== source)
            return;
        this._stop();
        this._mark(null);
        this._drag = null;
        if (d.committed)
            arranged(this._panel, d);
        else
            restore(this._panel, d);
        this._panel.releaseClosedFolder();
    }

    _stop() {
        if (this._monitor)
            DND.removeDragMonitor(this._monitor);
        this._monitor = null;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    // --- keyboard: Ctrl + arrow moves the selected tile one cell (the Shell's grid has no keyboard way to arrange) ------

    // Moves tile `tile` of grid `grid` by `delta` cells in reading order and saves it. Returns the new list or null.
    moveByKey(grid, folder, tile, delta) {
        const list = grid.tiles();
        const from = list.indexOf(tile);
        const to = Math.max(0, Math.min(list.length - 1, from + delta));
        if (from < 0 || to === from)
            return null;
        const before = this._store.state(this._panel.entries);
        const anchor = anchorForIndex(list.map(t => t.id), tile.id, to);
        const after = folder ? moveInFolder(before, folder, tile.id, anchor) : moveInGrid(before, tile.id, anchor);
        if (after === before)
            return null;
        this._store.write(before, after);
        const next = moved(list, from, to);
        grid.reorder(next);
        return next;
    }
}

