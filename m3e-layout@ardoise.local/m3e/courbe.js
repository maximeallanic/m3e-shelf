// Fixed-duration easing curves (Android: PathInterpolator, cubic-bezier), without any GI import.
// Counterpart of ressort.js for the motions Android sets by duration and curve and not by spring (notification
// banner, MDC switch, app launch…).
//
// A curve is a sequence of cubic segments from (0, 0) to (1, 1), each given by its four absolute points
// [x0, y0, x1, y1, x2, y2, x3, y3], x increasing from one segment to the next: a CSS cubic-bezier (x1, y1, x2, y2) is a
// single segment from (0, 0) to (1, 1); Material's "emphasized" path (PathInterpolator) has two.
//
//   valeur(courbe, x)            → y        (x clamped to [0, 1])
//   pente(courbe, x)             → dy/dx
//   etatCourbe(mouvement, x0, t) → {x, v}   remaining displacement and velocity, like etat() of ressort.js
//   mouvement = {courbe, duree} (duree in ms); courbe = name in COURBES (tokens.js) or {segments}.

import {COURBES} from './tokens.js';

export function resoudreCourbe(courbe) {
    if (typeof courbe === 'string') {
        const c = COURBES[courbe];
        if (!c)
            throw new Error(`courbe inconnue : ${courbe}`);
        return c;
    }
    if (!courbe || !Array.isArray(courbe.segments) || courbe.segments.length === 0)
        throw new Error('courbe : segments attendus');
    return courbe;
}

const coord = (a0, a1, a2, a3, t) => {
    const u = 1 - t;
    return u * u * u * a0 + 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t * a3;
};

const derivee = (a0, a1, a2, a3, t) => {
    const u = 1 - t;
    return 3 * u * u * (a1 - a0) + 6 * u * t * (a2 - a1) + 3 * t * t * (a3 - a2);
};

// Parameter t of the segment for abscissa x (Newton, bisection if Newton leaves the interval).
function parametre(s, x) {
    const [x0, , x1, , x2, , x3] = s;
    let bas = 0, haut = 1;
    let t = (x - x0) / (x3 - x0);
    for (let i = 0; i < 50; i++) {
        const f = coord(x0, x1, x2, x3, t) - x;
        if (Math.abs(f) < 1e-12)
            break;
        if (f > 0)
            haut = t;
        else
            bas = t;
        const d = derivee(x0, x1, x2, x3, t);
        const suivant = d !== 0 ? t - f / d : NaN;
        t = suivant > bas && suivant < haut ? suivant : (bas + haut) / 2;
    }
    return t;
}

function segmentDe(c, x) {
    for (const s of c.segments) {
        if (x <= s[6])
            return s;
    }
    return c.segments[c.segments.length - 1];
}

export function valeur(courbe, x) {
    const c = resoudreCourbe(courbe);
    if (x <= 0)
        return 0;
    if (x >= 1)
        return 1;
    const s = segmentDe(c, x);
    return coord(s[1], s[3], s[5], s[7], parametre(s, x));
}

export function pente(courbe, x) {
    const c = resoudreCourbe(courbe);
    const xb = Math.min(1, Math.max(0, x));
    const s = segmentDe(c, xb);
    const t = parametre(s, xb);
    const dx = derivee(s[0], s[2], s[4], s[6], t);
    const dy = derivee(s[1], s[3], s[5], s[7], t);
    if (dx === 0)
        return dy === 0 ? 0 : Infinity;
    return dy / dx;
}

// Fixed-duration motion started from x0 (gap to the target): x(t) = x0 · (1 − y(t / duree)), velocity in units per
// second. After the duration: settled (x = 0, v = 0).
export function etatCourbe({courbe, duree}, x0, tMs) {
    if (!(duree > 0) || tMs >= duree)
        return {x: 0, v: 0};
    const f = Math.max(0, tMs) / duree;
    return {x: x0 * (1 - valeur(courbe, f)), v: -x0 * pente(courbe, f) * 1000 / duree};
}

// Is the motion fixed-duration ({courbe, duree}) rather than a spring?
export const estCourbe = m => !!m && typeof m === 'object' && 'courbe' in m;
