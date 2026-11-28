// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The tiles of the quick settings in the status bubble's collapsed form (statusBubbleExpand.js). Collapsed, the bubble shows one row of
// tiles one column wide, the icon alone, as Android's collapsed Quick Settings does (QuickQuickSettings.kt: the first tiles of the same
// layout, one column each); expanded, the tiles have the width the grid gave them, two columns for the ones with a label, and the ones
// that do not fit the first row are hidden. The grid is never given another layout: it keeps the one of the expanded form, and each tile
// is moved into its collapsed pose (statusBubbleLogic.js: collapsedPlan, tilePose), the way Android's tiles are shared elements moved
// from one scene to the other:
//   - the position and the width follow the expanded amount (the bubble's own motion, so that the tiles and the card grow together);
//   - what the label's room used to hold (the title and subtitle, the menu button of a tile with a menu, the tiles of the hidden rows)
//     follows `effects`, a second quantity that goes to its end on its own spring (statusBubbleExpand.js) and follows the finger in a drag.
// A tile's width is its own (set_width, its start aligned in the cell the layout gave it: the layout is not asked again); the grid's
// layout reads nothing of it. Nothing of the Shell's tile is replaced: every override is given back by release().
import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';

import {collapsedPlan, hiddenWhenCollapsed, iconShift, tilePose} from './statusBubbleLogic.js';

const SMALL_CLASS = 'm3e-small-tile';   // qsSmall.js: an icon tile already (its title box is hidden)

// First descendant of `actor` that carries the style class.
function byClass(actor, name) {
    for (const child of actor.get_children()) {
        if (child.has_style_class_name?.(name))
            return child;
        const found = byClass(child, name);
        if (found)
            return found;
    }
    return null;
}

const rtlOf = actor => actor.get_text_direction() === Clutter.TextDirection.RTL;

export class CollapsedTiles {
    // `grid`: the quick settings' grid; `isTile`: what a tile is among its children.
    // `onChange`: called when a tile of the grid appears, goes or is added or removed (the poses are then out of date).
    // `control`: the expand control, a tile kept last in the grid that has its place in the collapsed row (collapsedPlan).
    constructor(grid, isTile, onChange, control = null) {
        this._grid = grid;
        this._control = control;
        this._isTile = isTile;
        this._onChange = onChange;
        this._tiles = [];
        this._writing = false;
        this._watched = new Map();   // actor → [grid's signal ids on it]
        this._gridIds = [grid.connect('child-added', (_g, a) => { this._watch(a); onChange(); }),
            grid.connect('child-removed', (_g, a) => { this._unwatch(a); onChange(); })];
        grid.get_children().forEach(a => this._watch(a));
    }

    _watch(actor) {
        if (this._isTile(actor) && !this._watched.has(actor))
            this._watched.set(actor, actor.connect('notify::visible', () => this._onChange()));
    }

    _unwatch(actor) {
        if (this._watched.has(actor))
            actor.disconnect(this._watched.get(actor));
        this._watched.delete(actor);
    }

    destroy() {
        this.release();
        this._gridIds.forEach(id => this._grid.disconnect(id));
        for (const actor of [...this._watched.keys()])
            this._unwatch(actor);
    }

    // The tiles and their two poses, read once the grid is laid out whole (no override, no clip on its height). Returns what the
    // expanded form's height measure needs: the items of the grid with the tiles at their collapsed place.
    measure() {
        this.release();
        const grid = this._grid;
        const layout = grid.layout_manager;
        const rtl = rtlOf(grid);
        const children = grid.get_children().filter(c => c.visible && c !== layout._overlay);
        const tiles = children.filter(this._isTile);
        const boxes = tiles.map(t => ({x: t.x, y: t.y, w: t.width, h: t.height}));
        const plan = collapsedPlan({expanded: boxes, gridW: grid.width, columns: layout.n_columns,
            spacing: {column: layout.column_spacing, row: layout.row_spacing}, rtl,
            control: tiles.length > 0 && tiles.at(-1) === this._control});
        this._rtl = rtl;
        this._tiles = tiles.map((actor, i) => this._describe(actor, boxes[i], plan[i], rtl));
        for (const t of this._tiles) {
            t.ids = [t.actor.connect('notify::translation-x', () => this._written(t.actor)),
                t.actor.connect('destroy', () => { this._tiles = this._tiles.filter(x => x !== t); })];
        }
        const others = children.filter(c => !this._isTile(c)).map(c => ({y: c.y, bottom: c.y + c.height, tile: false}));
        return others.concat(plan.map(p => ({y: p.y, bottom: p.y + p.h, tile: true})));
    }

    _describe(actor, expanded, collapsed, rtl) {
        const small = actor.has_style_class_name(SMALL_CLASS);
        const icon = byClass(actor, 'quick-toggle-icon');
        const title = byClass(actor, 'quick-toggle-title')?.get_parent() ?? null;
        const origin = new Graphene.Point3D({x: 0, y: 0, z: 0});
        const at = icon?.apply_relative_transform_to_point(actor, origin);
        const pad = at ? (rtl ? expanded.w - (at.x + icon.width) : at.x) : 0;
        return {actor, expanded, collapsed, hidden: hiddenWhenCollapsed(collapsed),
            // Only a tile that is wider expanded than collapsed narrows, and shows its title again; an icon tile keeps its width.
            narrows: !small && actor !== this._control && expanded.w > collapsed.w + 0.5, icon, iconW: icon?.width ?? 0, pad,
            title: small ? null : title, menuButton: byClass(actor, 'quick-toggle-menu-button'),
            clip: actor.clip_to_allocation, align: actor.x_align, menuButtonShown: byClass(actor, 'quick-toggle-menu-button')?.visible,
            pose: null, ids: []};
    }

    get count() {
        return this._tiles.length;
    }

    // Puts every tile in its pose between the collapsed and the expanded forms: `amount` for the geometry, `effects` for what fades.
    pose(amount, effects) {
        this._writing = true;
        try {
            for (const t of this._tiles)
                this._poseOne(t, amount, effects);
        } finally {
            this._writing = false;
        }
    }

    _poseOne(t, amount, effects) {
        const {actor} = t;
        const p = tilePose({collapsed: t.collapsed, expanded: t.expanded, amount, rtl: this._rtl});
        t.pose = {dx: p.dx, effects};
        if (t.narrows) {
            actor.x_align = Clutter.ActorAlign.START;
            actor.clip_to_allocation = true;
            actor.set_width(Math.round(p.width));
        }
        actor.translation_x = p.dx + this._bounce(actor);
        actor.translation_y = p.dy;
        actor.opacity = t.hidden ? Math.round(255 * effects) : 255;
        if (!t.narrows)
            return;
        if (t.icon)
            t.icon.translation_x = iconShift({width: p.width, iconW: t.iconW, pad: t.pad, effects, rtl: this._rtl});
        if (t.title)
            t.title.opacity = Math.round(255 * effects);
        if (t.menuButton) {
            t.menuButton.visible = t.menuButtonShown && effects > 0;
            t.menuButton.opacity = Math.round(255 * effects);
        }
    }

    // The press bounce (m3e-motion, tuiles.js) writes the tile's translation_x itself, and puts it back to 0 when it ends: its share
    // is kept on top of the pose.
    _bounce(actor) {
        const r = actor._m3eRebond;
        return r && (Math.abs(r.g) > 0 || Math.abs(r.d) > 0) ? -r.g : 0;
    }

    // Something else wrote a tile's translation_x (the press bounce): the pose is put back under it.
    _written(actor) {
        if (this._writing)
            return;
        const t = this._tiles.find(x => x.actor === actor);
        if (!t?.pose)
            return;
        const want = t.pose.dx + this._bounce(actor);
        if (Math.abs(actor.translation_x - want) < 0.01)
            return;
        this._writing = true;
        actor.translation_x = want;
        this._writing = false;
    }

    // Every tile as the Shell made it, the poses kept (expanded form at rest).
    rest() {
        for (const t of this._tiles) {
            const {actor} = t;
            t.pose = null;
            actor.set_width(-1);
            actor.x_align = t.align;
            actor.clip_to_allocation = t.clip;
            actor.translation_x = this._bounce(actor);
            actor.translation_y = 0;
            actor.opacity = 255;
            t.title?.set({opacity: 255});
            t.icon?.set({translation_x: 0});
            t.menuButton?.set({visible: t.menuButtonShown, opacity: 255});
        }
    }

    // Everything given back and forgotten.
    release() {
        this.rest();
        for (const t of this._tiles)
            t.ids.forEach(id => t.actor.disconnect(id));
        this._tiles = [];
    }

    // The tiles the poses were measured for, to tell whether the grid still has them.
    sameTiles() {
        const now = this._grid.get_children().filter(c => c.visible && this._isTile(c));
        return now.length === this._tiles.length && now.every((a, i) => a === this._tiles[i].actor);
    }
}
