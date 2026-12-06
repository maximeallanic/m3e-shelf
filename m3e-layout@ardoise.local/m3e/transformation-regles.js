// Pure rules of the container transform of a panel that grows out of a widget that stays in place (spec 2026-11-17
// morphing § 3.3, lot M4): when it runs, where its clip starts, when the content comes in. No GI import (unit-tested).
import {progression} from './ressort.js';

// The transform runs only with animations on, the user's key on, and no reduced-motion request. Reduced motion keeps
// the caller's own path: it already puts the geometry at its target at once and only fades (the spec's "fade alone").
export const transformationPermise = ({reglage, animations, reduit}) => Boolean(reglage && animations && !reduit);

// Horizontal start of the clip: the span of the widget the panel grows out of, in the panel's own frame, kept inside
// the panel. Rectangles {x, l} in the same coordinates. null when the span is empty (the clip would start closed):
// the caller then grows the corners only.
export function zoneDepart(source, panneau) {
    const gauche = Math.min(Math.max(source.x - panneau.x, 0), panneau.l);
    const droite = Math.min(Math.max(source.x + source.l - panneau.x, 0), panneau.l);
    return droite - gauche > 0 ? {gauche, largeur: droite - gauche} : null;
}

// Time (ms) at which a spring that goes from 0 to 1 has covered the fraction `seuil` of its travel: the moment the
// content's fade starts, MDC's thresholds being measured on the spatial progress (fade-in-start = 0.35), not on time.
// Bisection on the spring's own progress curve (monotone up to its first overshoot, which comes after 0.35).
export function instantProgression(ressort, seuil, horizonMs = 2000) {
    if (seuil <= 0)
        return 0;
    let bas = 0, haut = horizonMs;
    for (let i = 0; i < 24; i++) {
        const milieu = (bas + haut) / 2;
        if (progression(ressort, -1, 0, milieu) < seuil)
            bas = milieu;
        else
            haut = milieu;
    }
    return Math.round(haut);
}
