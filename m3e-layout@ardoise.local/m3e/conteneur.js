// M3E container transform (MDC's MaterialContainerTransform) on the mechanics of motif.js, and its Android
// app launch variant (Launcher3: position by duration and curve, icon corners towards the window's,
// opacity driven by time). Split from motifs.js on 2026-10-05.

import Clutter from 'gi://Clutter';

import {coins, NOM_COINS} from './coins.js';
import {ecransConcernes, rognerAuxEcrans} from './ecran.js';
import {MOTIFS} from './tokens.js';
import {CENTRE, Motif, ORIGINE, bordsRect, ecartBords, fenetreOpacite, melange} from './motif.js';

// Starts hidden by containerTransform: actor → {n, opaciteOrigine, idDestroy}.
// Several motifs can start from the same actor (icon launched again during its own
// opening): the first hides it and records the original opacity, the last
// restores it. Actor destroyed: entry forgotten.
const departsCaches = new Map();

function cacherDepart(acteur) {
    let e = departsCaches.get(acteur);
    if (!e) {
        e = {n: 0, opaciteOrigine: acteur.opacity, idDestroy: 0};
        e.idDestroy = acteur.connect('destroy', () => departsCaches.delete(acteur));
        departsCaches.set(acteur, e);
    }
    e.n++;
    acteur.opacity = 0;
}

function relacherDepart(acteur) {
    const e = departsCaches.get(acteur);
    if (!e || --e.n > 0)
        return;
    departsCaches.delete(acteur);
    acteur.disconnect(e.idDestroy);
    acteur.opacity = e.opaciteOrigine;
}

// Destruction of the container transform starts, tracked for the whole life of
// the actor (a single handler per actor): an idle motif between two
// segments thus knows its start is dead (no clone of a destroyed actor
// at the next cible('debut'); fix carried over from A).
const mortsSuivis = new WeakMap();

function suivreMort(acteur) {
    let e = mortsSuivis.get(acteur);
    if (!e) {
        e = {mort: false};
        mortsSuivis.set(acteur, e);
        acteur.connect('destroy', () => {
            e.mort = true;
        });
    }
    return e;
}


// --- container transform -----------------------------------------------------------

// The monitors' rectangles in stage pixels (none when the display is not there, e.g. a unit test).
function ecransDuBureau() {
    const display = global.display;
    if (!display)
        return [];
    const liste = [];
    for (let i = 0; i < display.get_n_monitors(); i++) {
        const g = display.get_monitor_geometry(i);
        liste.push({x: g.x, y: g.y, l: g.width, h: g.height});
    }
    return liste;
}

function rectangle(r) {
    if (r instanceof Clutter.Actor) {
        const b = r.get_transformed_extents();
        const e = {x: b.origin.x, y: b.origin.y, l: b.size.width, h: b.size.height};
        if ([e.x, e.y, e.l, e.h].every(Number.isFinite) && e.l > 0 && e.h > 0)
            return e;
        // Actor not allocated yet (set just before, e.g. snapshot of a window, C): position and size fixed,
        // in the parent's frame (allocated), without a scale of its own.
        const [px, py] = r.get_parent()?.get_transformed_position() ?? [0, 0];
        return {x: px + r.x, y: py + r.y, l: r.width, h: r.height};
    }
    return {x: r.x, y: r.y, l: r.width, h: r.height};
}

// MDC geometry (MaterialContainerTransform.updateProgress, AUTO fit,
// linear path) as a function of u and w (scale mask, 0 → 1):
//  - path point: top centre, from that of the start r0 to that of the end r1;
//  - AUTO fit (the end fitted in width on the start is at least
//    as high as it → by the width, otherwise by the height): the fitted
//    dimension goes linearly from r0 to r1; each content keeps its proportions
//    (uniform scales sa, sd), centred horizontally, stuck to the top;
//  - container (union of the masked bounds): the other dimension goes from that of the
//    start to that of the end according to w; it is the clip area.
function cadresConteneur(r0, r1, parLargeur, u, w) {
    const cx = melange(r0.x + CENTRE * r0.l, r1.x + CENTRE * r1.l, u);
    const haut = melange(r0.y, r1.y, u);
    let sa, sd;
    if (parLargeur) {
        const l = melange(r0.l, r1.l, u);
        sa = l / r1.l;
        sd = l / r0.l;
    } else {
        const h = melange(r0.h, r1.h, u);
        sa = h / r1.h;
        sd = h / r0.h;
    }
    const A = {l: r1.l * sa, h: r1.h * sa}, D = {l: r0.l * sd, h: r0.h * sd};
    A.x = cx - CENTRE * A.l;
    D.x = cx - CENTRE * D.l;
    A.y = D.y = haut;
    const z = parLargeur ? {l: A.l, h: melange(D.h, A.h, w)} : {l: melange(D.l, A.l, w), h: A.h};
    z.x = cx - CENTRE * z.l;
    z.y = haut;
    return {A, D, z, sa, sd};
}

// Places an actor (pivot 0,0, uniform scale s) so that its local point
// `decalage` (corner of the content, local px) is at c (stage px), and its clip
// area z (stage px), inset by `retrait` px.
function placer(acteur, effet, base, c, s, z, retrait = 0, decalage = ORIGINE) {
    acteur.translation_x = c.x - decalage.x * s - base.x;
    acteur.translation_y = c.y - decalage.y * s - base.y;
    acteur.scale_x = s;
    acteur.scale_y = s;
    if (s > 0) {
        effet.gauche = (z.x + retrait - c.x) / s + decalage.x;
        effet.haut = (z.y + retrait - c.y) / s + decalage.y;
        effet.largeur = Math.max(0, z.l - retrait - retrait) / s;
        effet.hauteur = Math.max(0, z.h - retrait - retrait) / s;
    }
}

// `arrivee` (already at its final place, in a parent) starts from the bounds of `depart`
// according to MOTIFS.containerTransform (fade mode IN, AUTO fit):
//  - content of the end at uniform scale, clipped by the container (area of
//    CoinsArrondis) that deforms from the start to the end, radius from rayonDepart to
//    rayonArrivee (on-screen px); opacity of the end on fonduEntrant;
//  - if `depart` is an actor: a Clutter.Clone of it, under the end, follows the
//    same u (same bounds, fit scale, same clip) and stays opaque
//    (mode IN); the original is hidden (opacity 0, masquerDepart, like
//    MDC's onTransitionStart) then restored at the end, on stop or on
//    destruction; the clone is then destroyed. Bounds only: no clone.
//  - the CoinsArrondis effect the motif added to the end is removed at the end
//    (except garderCoins); an effect already present is kept, settings restored.
// Options added by C (2026-10-04):
//  - `contenu` {x, y, l, h}: rectangle of the content in the end (local px),
//    by default the whole actor. The end bounds and the clip are those of the
//    content (window: frame without the CSD shadows). What sticks out of the content is
//    clipped during the motif.
//  - `retour`: the motif starts set at the end (end in place, opaque, end
//    radius) and goes towards 'debut' (minimize: window → icon). cible('fin')
//    brings it back afterwards (restore).
//  - `lancement` (2026-10-05): Android app launch variant (Launcher3): {mouvement, opacite}.
//    `mouvement` ({courbe, duree}) drives the master travel instead of the Spatial spring; the radius and the scale
//    mask follow the progress linearly over the whole travel; the end's opacity is no longer a
//    progress window but a free animation driven by time (`opacite`: {courbe, duree, retard}).
//    The return (cible('debut')) keeps MDC's windows.
export function containerTransform(depart, arrivee, {rayonDepart, rayonArrivee, masquerDepart = true,
    garderCoins = false, contenu = null, retour = false, lancement = null, fin} = {}) {
    const C = MOTIFS.containerTransform;
    if (C.mode !== 'IN')
        throw new Error(`mode de fondu non géré : ${C.mode}`);
    if (C.ajustement !== 'AUTO')
        throw new Error(`ajustement non géré : ${C.ajustement}`);
    const parent = arrivee.get_parent();
    if (!parent)
        throw new Error('containerTransform : l’arrivée doit avoir un parent');
    const estActeur = depart instanceof Clutter.Actor;
    const suiviDepart = estActeur ? suivreMort(depart) : null;
    const r0 = rectangle(depart);
    const [ox, oy] = parent.get_transformed_position();
    const zc = contenu ? {x: contenu.x, y: contenu.y} : ORIGINE;
    const r1 = {x: ox + arrivee.x + zc.x, y: oy + arrivee.y + zc.y,
        l: contenu?.l ?? arrivee.width, h: contenu?.h ?? arrivee.height};
    // Where the transform may be seen: the screens of its start and of its end (see ecran.js).
    const ecrans = ecransConcernes([r0, r1], ecransDuBureau());
    const base = {x: ox + arrivee.x, y: oy + arrivee.y}, baseClone = {x: ox, y: oy};
    // FIT_MODE_AUTO (entry): height of the end fitted to the width of the start.
    const parLargeur = r1.h * r0.l / r1.l >= r0.h;
    const dejaCoins = arrivee.get_effect(NOM_COINS);
    const rD = rayonDepart ?? (typeof depart.rayon === 'number' ? depart.rayon : 0);
    const rA = rayonArrivee ?? dejaCoins?.rayon ?? 0;
    const etat = {w: 0, rayon: rD, effetA: null, ajoute: false, sauve: null,
        clone: null, effetC: null, cache: false, departVivant: true, idDepart: 0};

    const ecrireRayon = v => {
        etat.rayon = v;
        if (etat.effetA)
            etat.effetA.rayon = v;
        if (etat.effetC)
            etat.effetC.rayon = v;
    };
    const cadres = u => cadresConteneur(r0, r1, parLargeur, u, etat.w);
    const geometrie = {
        longueur: Math.max(ecartBords(bordsRect(r0), bordsRect(r1)),
            ecartBords(bordsRect(cadres(0).A), bordsRect(cadres(1).A))),
        ecrire: (u, morts = null) => {
            if (morts?.has(arrivee))
                return;
            const {A, D, z: zBrut, sa, sd} = cadres(u);
            const z = rognerAuxEcrans(zBrut, ecrans);
            if (etat.effetA)
                placer(arrivee, etat.effetA, base, A, sa, z, 0, zc);
            if (etat.clone && etat.effetC)
                // Clip of the clone inset by 1 px: its smoothed edge stays under the
                // solid part of the end (otherwise two stacked smoothed edges
                // leave a thin line of the start's colour).
                placer(etat.clone, etat.effetC, baseClone, D, sd, z, 1);
        },
    };
    const lireW = () => etat.w, ecrireW = v => { etat.w = v; };
    const TOUT = {debut: 0, fin: 1};
    const finMdc = [
        fenetreOpacite(arrivee, 255, C.fonduEntrant, C.ressortEffets),
        {lire: () => etat.rayon, ecrire: ecrireRayon, vers: rA, seuils: C.masqueForme, ressort: C.ressortSpatial},
        {lire: lireW, ecrire: ecrireW, vers: 1, seuils: C.masqueEchelle},
    ];
    const finLancement = () => [
        {lire: () => etat.rayon, ecrire: ecrireRayon, vers: rA, seuils: TOUT},
        {lire: lireW, ecrire: ecrireW, vers: 1, seuils: TOUT},
    ];
    const o = lancement?.opacite;
    const motif = new Motif({
        acteurs: [arrivee],
        pilote: arrivee,
        ressort: lancement?.mouvement ?? C.ressortSpatial,
        geometrie,
        libres: lancement ? {
            fin: [{acteur: arrivee, cibles: {opacity: 255}, retard: o.retard ?? 0,
                ressort: {courbe: o.courbe, duree: o.duree}}],
        } : {},
        fenetres: {
            fin: lancement ? finLancement() : finMdc,
            debut: [
                fenetreOpacite(arrivee, 0, C.fonduRetour, C.ressortEffets),
                {lire: () => etat.rayon, ecrire: ecrireRayon, vers: rD, seuils: C.masqueFormeRetour,
                    ressort: C.ressortSpatial},
                {lire: lireW, ecrire: ecrireW, vers: 0, seuils: C.masqueEchelleRetour},
            ],
        },
        preparer: () => {
            etat.ajoute = !arrivee.get_effect(NOM_COINS);
            etat.effetA = coins(arrivee);
            const e = etat.effetA;
            etat.sauve = {compense: e.compense, gauche: e.gauche, haut: e.haut,
                largeur: e.largeur, hauteur: e.hauteur, rayon: e.rayon};
            e.compense = true;
            e.rayon = etat.rayon;
            arrivee.set_pivot_point(0, 0);
            // Start dead while the motif was idle (between two segments).
            if (suiviDepart?.mort)
                etat.departVivant = false;
            // Destruction of the start tracked only while the motif is active
            // (disconnected by liberer).
            if (estActeur && etat.departVivant && !etat.idDepart) {
                etat.idDepart = depart.connect('destroy', () => {
                    etat.idDepart = 0; // disconnected by the destruction
                    etat.departVivant = false;
                    etat.cache = false; // departsCaches entry forgotten with the actor
                    etat.clone?.destroy();
                });
            }
            if (estActeur && etat.departVivant) {
                const clone = new Clutter.Clone({source: depart, x: 0, y: 0});
                clone.set_pivot_point(0, 0);
                parent.insert_child_below(clone, arrivee);
                etat.clone = clone;
                etat.effetC = coins(clone);
                etat.effetC.compense = true;
                etat.effetC.rayon = etat.rayon;
                clone.connect('destroy', () => {
                    etat.clone = null;
                    etat.effetC = null;
                });
                if (masquerDepart) {
                    cacherDepart(depart);
                    etat.cache = true;
                }
            }
        },
        liberer: detruit => {
            etat.clone?.destroy();
            if (etat.cache && etat.departVivant)
                relacherDepart(depart);
            etat.cache = false;
            if (etat.idDepart)
                depart.disconnect(etat.idDepart);
            etat.idDepart = 0;
            const e = etat.effetA;
            etat.effetA = null;
            // End destroyed: its effect goes with it.
            if (!e || detruit)
                return;
            if (etat.ajoute && !garderCoins) {
                arrivee.remove_effect(e);
            } else {
                const s = etat.sauve;
                e.compense = s.compense;
                e.gauche = s.gauche;
                e.haut = s.haut;
                e.largeur = s.largeur;
                e.hauteur = s.hauteur;
                if (etat.ajoute)
                    e.rayon = etat.rayon;
            }
        },
        fin,
    });
    motif._etatConteneur = etat; // banc : clone, effets
    if (retour) {
        // Set at the end: end in place (u = 1), container at its bounds,
        // end radius; the current opacity is kept.
        etat.w = 1;
        etat.rayon = rA;
        motif._parcours = geometrie.longueur;
        return motif.cible('debut');
    }
    arrivee.opacity = 0;
    return motif.cible('fin');
}

// Diagnostics for the bench: hidden starts.
export const _departsCaches = () => departsCaches.size;
