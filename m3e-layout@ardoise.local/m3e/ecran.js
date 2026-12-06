// Screens a container transform may show itself on (pure, no gi: tested by tests/test_ecran.js).
//
// MDC's container transform fits the end content to the start by width or by height, so its clip can be several times
// taller or wider than both frames in between (a maximized 5120x1392 window shrinking to 1410x1017: the clip is up to 2400 px
// high while content is scaled 2.3x). On a single screen the excess is off-screen and nobody sees it; with another monitor
// laid out next to it, the clip crosses the monitor edge and the window is seen travelling over the neighbour (2026-12-06,
// docs/etat/rapports/2026-12-06-fix-chrome-demarrage.md). A transform only concerns the screens that hold its start and
// its end: the clip is cut to their bounding box.

// Rectangles {x, y, l, h} (or {x, y, width, height}) of `ecrans` that contain the centre of one of `rects`.
export function ecransConcernes(rects, ecrans) {
    const concernes = [];
    for (const e of ecrans) {
        const el = e.l ?? e.width, eh = e.h ?? e.height;
        for (const r of rects) {
            const cx = r.x + (r.l ?? r.width) / 2, cy = r.y + (r.h ?? r.height) / 2;
            if (cx >= e.x && cx < e.x + el && cy >= e.y && cy < e.y + eh) {
                concernes.push({x: e.x, y: e.y, l: el, h: eh});
                break;
            }
        }
    }
    return concernes;
}

// `z` {x, y, l, h} cut to the bounding box of `ecrans`; z itself when there is no screen to cut it to (the geometry is not known).
export function rognerAuxEcrans(z, ecrans) {
    if (ecrans.length === 0)
        return z;
    const x0 = Math.min(...ecrans.map(e => e.x)), y0 = Math.min(...ecrans.map(e => e.y));
    const x1 = Math.max(...ecrans.map(e => e.x + e.l)), y1 = Math.max(...ecrans.map(e => e.y + e.h));
    const x = Math.max(z.x, x0), y = Math.max(z.y, y0);
    return {x, y, l: Math.max(0, Math.min(z.x + z.l, x1) - x), h: Math.max(0, Math.min(z.y + z.h, y1) - y)};
}
