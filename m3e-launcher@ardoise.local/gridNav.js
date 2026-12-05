// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Keyboard navigation helpers of the launcher's grids (panel.js): which tile is `rows` rows away, and scrolling a tile into view.

// Index of the tile `rows` rows above (negative) or below the tile at `index`, nearest to its column; the first selection of
// an arrow key lands on the first tile. null when there is no row that way.
export function verticalIndex(tiles, index, rows) {
    if (index < 0)
        return 0;
    const from = tiles[index];
    const centre = a => {
        const [x, y] = a.get_transformed_position();
        return [x + a.width / 2, y + a.height / 2];
    };
    const [fx, fy] = centre(from);
    const rowH = from.height || 1;
    const sign = Math.sign(rows);
    const rowsOf = new Map();
    tiles.forEach((t, i) => {
        const [cx, cy] = centre(t);
        const dy = Math.round((cy - fy) / rowH);
        if (dy === 0 || Math.sign(dy) !== sign)
            return;
        const list = rowsOf.get(dy) ?? [];
        list.push([Math.abs(cx - fx), i]);
        rowsOf.set(dy, list);
    });
    const distances = [...rowsOf.keys()].sort((a, b) => Math.abs(a) - Math.abs(b));
    if (distances.length === 0)
        return null;
    const row = distances[Math.min(Math.abs(rows), distances.length) - 1];
    return rowsOf.get(row).sort((a, b) => a[0] - b[0])[0][1];
}

export function ensureVisible(scroll, actor) {
    const adj = scroll.vadjustment;
    const box = actor.get_allocation_box();
    let y = box.y1;
    for (let p = actor.get_parent(); p && p !== scroll.get_child(); p = p.get_parent())
        y += p.get_allocation_box().y1;
    const top = y, bottom = y + (box.y2 - box.y1);
    if (top < adj.value)
        adj.value = top - 8;
    else if (bottom > adj.value + adj.page_size)
        adj.value = bottom - adj.page_size + 8;
}
