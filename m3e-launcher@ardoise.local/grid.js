// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The launcher's grid: `columns` homogeneous cells filled in reading order. Clutter.GridLayout does not mirror its columns
// in a right-to-left direction (the Shell's own icon grid mirrors them itself): the tiles are placed by the grid's
// direction, and again when the direction changes (a grid is made before its parent gives it the session's direction).
//
// `reorder(next)` puts the tiles in a new order while a tile is dragged: each tile that changes cell slides from its old
// cell to its new one on the M3E spatial spring (FLIP: the tile is laid out at its new cell with a translation that puts it
// back where it was, and the translation is animated to 0), so the others make room as the dragged tile moves.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {cellOrigin} from './dropTarget.js';
import {animate} from './motion.js';

export function buildGrid(tiles, columns, {columnGap = 0, rowGap = 0, iconSize = 0} = {}) {
    const layout = new Clutter.GridLayout({row_homogeneous: true, column_homogeneous: true,
        orientation: Clutter.Orientation.HORIZONTAL, column_spacing: columnGap, row_spacing: rowGap});
    const grid = new St.Widget({layout_manager: layout, x_align: Clutter.ActorAlign.START,
        style_class: 'icon-grid m3e-launcher-grid'});
    let cells = [...tiles];
    let placed = null;
    const isRtl = () => grid.get_text_direction() === Clutter.TextDirection.RTL;
    const place = () => {
        const rtl = isRtl();
        if (rtl === placed)
            return;
        placed = rtl;
        cells.forEach((tile, i) => {
            if (tile.get_parent() === grid)
                grid.remove_child(tile);
            const column = i % columns;
            layout.attach(tile, rtl ? columns - 1 - column : column, Math.floor(i / columns), 1, 1);
        });
    };
    place();
    grid.connect('notify::text-direction', place);

    // The tiles in grid order (a copy).
    grid.tiles = () => [...cells];

    // What dropTarget.js needs to find a cell under a point; `iconCentreY` is read from the first tile's icon when it is laid out.
    grid.geometry = () => {
        // A tile at rest: not the dragged one (scaled down) nor one sliding to its cell.
        const first = cells.find(t => t.mapped && t.width > 0 && t.scale_x === 1 && t.translation_x === 0 && t.translation_y === 0) ??
            cells.find(t => t.width > 0) ?? cells[0];
        const icon = first?.icon?.icon;
        let iconCentreY;
        if (icon?.mapped) {
            const [, tileY] = first.get_transformed_position();
            const [, iconY] = icon.get_transformed_position();
            const [, iconH] = icon.get_transformed_size();
            iconCentreY = iconY - tileY + iconH / 2;
        }
        return {columns, tileWidth: first?.width ?? 0, tileHeight: first?.height ?? 0, columnGap, rowGap,
            rtl: isRtl(), iconSize, iconCentreY};
    };

    grid.reorder = (next, {animated = true} = {}) => {
        const was = new Map(cells.map((tile, i) => [tile, i]));
        for (const tile of cells) {
            if (!next.includes(tile) && tile.get_parent() === grid)
                grid.remove_child(tile);
        }
        cells = [...next];
        placed = null;
        place();
        if (!animated)
            return;
        const g = grid.geometry();
        cells.forEach((tile, i) => {
            const from = was.get(tile);
            if (from === undefined || from === i)
                return;
            const a = cellOrigin(from, g), b = cellOrigin(i, g);
            tile.set({translation_x: tile.translation_x + a.x - b.x, translation_y: tile.translation_y + a.y - b.y});
            animate(tile, {translation_x: 0, translation_y: 0}, {spring: 'Default', reduced: 'entree'});
        });
    };
    return grid;
}
