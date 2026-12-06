// M3E transition motifs (spec §6), built on animer().
//
//   containerTransform(depart, arrivee, {rayonDepart, rayonArrivee, masquerDepart, garderCoins, contenu, retour, fin})
//   axePartage(sortant, entrant, axe 'x'|'y'|'z', sens 1|-1, {fin})
//   fonduEnchaine(sortant, entrant, {fin})
//   fondu(acteur, entree, {origine: {x, y}, pivot: {x, y}, fin})
//   morphCoins(acteur, rayon, {ressort, fin})
//   progressionFenetre(p, {debut, fin}, ressort) → [0, 1]   (pure function, rule 2 of motif.js)
// Each starts towards 'fin' and returns a Motif {cible('debut'|'fin', {fin}), stop(), finir(),
// suiviTemps(), enCours}. Global stop (disable()): toutArreter() of animer.js.
// cible(sens, {fin}) (C, 2026-10-04): `fin` replaces the motif's end callback for this
// segment and the following ones (one motif serves to minimize then to restore).
// Numeric parameters: MOTIFS (tokens.js) only.
// Shared mechanics (master travel, windows, takeover, ownership of actors): motif.js; container transform:
// conteneur.js.

import {coins, NOM_COINS} from './coins.js';
import {MOTIFS} from './tokens.js';
import {CENTRE, Motif, _diagnosticMotifs, enMouvement, fenetreOpacite, lineaire, poserPivot} from './motif.js';
import {_departsCaches} from './conteneur.js';

export {progressionFenetre} from './motif.js';
export {containerTransform} from './conteneur.js';

// Diagnostics for the bench: active motifs, owned actors, hidden starts.
export function _diagnostic() {
    return {..._diagnosticMotifs(), departs_caches: _departsCaches()};
}

// --- autres motifs -------------------------------------------------------------------

// Shared axis (MaterialSharedAxis): X/Y slide of glissement_px, Z scale
// (pivot in the centre); the outgoing one fades on fonduSortant, the incoming one appears
// on fonduEntrant. sens 1 = forward (slide to the left / up,
// the incoming one grows from entrantDepart), -1 = back.
export function axePartage(sortant, entrant, axe, sens, {fin} = {}) {
    const A = MOTIFS.axePartage;
    if (sens !== 1 && sens !== -1)
        throw new Error(`sens inconnu : ${sens}`);
    const vivant = enMouvement(entrant);
    let liste;
    if (axe === 'z') {
        const {entrantDepart, sortantFin} = A.echelleZ;
        const [eDe, sA] = sens > 0 ? [entrantDepart, sortantFin] : [sortantFin, entrantDepart];
        poserPivot(sortant, CENTRE, CENTRE);
        poserPivot(entrant, CENTRE, CENTRE);
        liste = [
            {acteur: sortant, a: {scale_x: sA, scale_y: sA}},
            {acteur: entrant, de: {scale_x: eDe, scale_y: eDe}},
        ];
    } else if (axe === 'x' || axe === 'y') {
        const prop = `translation_${axe}`;
        const g = A.glissement_px * sens;
        liste = [{acteur: sortant, a: {[prop]: -g}}, {acteur: entrant, de: {[prop]: g}}];
    } else {
        throw new Error(`axe inconnu : ${axe}`);
    }
    const E = A.ressortEffets;
    const motif = new Motif({
        acteurs: [sortant, entrant],
        pilote: entrant,
        ressort: A.ressortSpatial,
        geometrie: lineaire(liste),
        fenetres: {
            fin: [
                fenetreOpacite(sortant, 0, A.fonduSortant, E),
                fenetreOpacite(entrant, 255, A.fonduEntrant, E),
            ],
            debut: [
                fenetreOpacite(entrant, 0, A.fonduSortant, E),
                fenetreOpacite(sortant, 255, A.fonduEntrant, E),
            ],
        },
        fin,
    });
    if (!vivant)
        entrant.opacity = 0;
    return motif.cible('fin');
}

// Fade through (MaterialFadeThrough): the outgoing one fades on [0, partSortie],
// then the incoming one appears on [partSortie, 1] growing from echelleEntree.
export function fonduEnchaine(sortant, entrant, {fin} = {}) {
    const F = MOTIFS.fonduEnchaine;
    const avant = {debut: 0, fin: F.partSortie}, apres = {debut: F.partSortie, fin: 1};
    const E = F.ressortEffets;
    const vivant = enMouvement(entrant);
    poserPivot(entrant, CENTRE, CENTRE);
    const motif = new Motif({
        acteurs: [sortant, entrant],
        pilote: entrant,
        ressort: F.ressortSpatial,
        geometrie: lineaire([
            {acteur: sortant},
            {acteur: entrant, de: {scale_x: F.echelleEntree, scale_y: F.echelleEntree}},
        ]),
        fenetres: {
            fin: [fenetreOpacite(sortant, 0, avant, E), fenetreOpacite(entrant, 255, apres, E)],
            debut: [fenetreOpacite(entrant, 0, avant, E), fenetreOpacite(sortant, 255, apres, E)],
        },
        fin,
    });
    if (!vivant)
        entrant.opacity = 0;
    return motif.cible('fin');
}

// Fade (MaterialFade). Entry: scale echelleEntree → 1 from `origine` (local
// px, centre by default) and opacity on [0, fonduEntrantFin]; reversed,
// the opacity falls back on the same window with the exit spring. Exit:
// opacity → 0 with ressortSortie, without scale (sortieSansEchelle); reversed,
// opacity → 255 with ressortEntreeEffets.
// `pivot` (C, 2026-10-04): origin in the actor's normalized coordinates (0..1),
// takes precedence over `origine`; useful when the size is not allocated yet.
export function fondu(acteur, entree, {origine, pivot, fin} = {}) {
    const F = MOTIFS.fondu;
    const l = acteur.width, h = acteur.height;
    const vivant = enMouvement(acteur);
    if (pivot)
        poserPivot(acteur, pivot.x, pivot.y);
    else if (origine)
        poserPivot(acteur, l > 0 ? origine.x / l : 0, h > 0 ? origine.y / h : 0);
    else
        poserPivot(acteur, CENTRE, CENTRE);
    const fenetre = {debut: 0, fin: F.fonduEntrantFin};
    let motif;
    if (entree) {
        motif = new Motif({
            acteurs: [acteur],
            pilote: acteur,
            ressort: F.ressortEntree,
            geometrie: lineaire([{acteur, de: {scale_x: F.echelleEntree, scale_y: F.echelleEntree}}]),
            fenetres: {
                fin: [fenetreOpacite(acteur, 255, fenetre, F.ressortEntreeEffets)],
                debut: [fenetreOpacite(acteur, 0, fenetre, F.ressortSortie)],
            },
            fin,
        });
        if (!vivant)
            acteur.opacity = 0;
    } else {
        motif = new Motif({
            acteurs: [acteur],
            pilote: F.sortieSansEchelle ? null : acteur,
            ressort: F.ressortEntree,
            geometrie: F.sortieSansEchelle ? null
                : lineaire([{acteur, de: {scale_x: 1, scale_y: 1},
                    a: {scale_x: F.echelleEntree, scale_y: F.echelleEntree}}]),
            libres: {
                fin: [{acteur, cibles: {opacity: 0}, ressort: F.ressortSortie}],
                debut: [{acteur, cibles: {opacity: 255}, ressort: F.ressortEntreeEffets}],
            },
            fin,
        });
    }
    return motif.cible('fin');
}

// Shape morphing: corner radius (CoinsArrondis) towards `rayon`, spring
// MOTIFS.morphCoins.ressort by default; reversed, back to the start radius.
// The corner effect (created if missing) STAYS on the actor after the motif: the
// morphed radius is a lasting state the caller owns (pressed
// button, active tile); up to it to remove it if it wishes.
export function morphCoins(acteur, rayon, {ressort, fin} = {}) {
    const effet = coins(acteur);
    const de = effet.rayon;
    const chemin = `@effects.${NOM_COINS}.rayon`;
    const r = ressort ?? MOTIFS.morphCoins.ressort;
    const motif = new Motif({
        acteurs: [acteur],
        libres: {
            fin: [{acteur, cibles: {[chemin]: rayon}, ressort: r}],
            debut: [{acteur, cibles: {[chemin]: de}, ressort: r}],
        },
        fin,
    });
    return motif.cible('fin');
}
