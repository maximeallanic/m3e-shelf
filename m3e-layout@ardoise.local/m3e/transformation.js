// Container transform of a panel that unrolls under a widget that stays where it is (spec 2026-11-17 morphing § 3.3,
// lot M4: quick settings tile → its sub-panel). Above conteneur.js' family (same tokens, same corner effect), but not
// its clone mechanics: here the widget it comes from stays visible, so there is no start snapshot to hide and no
// second content layer, and the vertical growth is the layout's own (the host animates the panel's height, the rows
// under it and the card around it follow). What this module animates is the other half of the box, on the same
// DefaultSpatial spring (tokens motion.container-transform.box):
//   - the clip of the panel (CoinsArrondis): from the span of the source widget to the whole panel, never scaling the
//     content, so no line of text reflows during the motion;
//   - its four corners: from the source's radius to the panel's.
// The panel's own content fades in from 35 % of the spatial progress (fade-in-start): delaiContenu().
// Interruption (open during a close and the reverse) is animer()'s retarget with the displayed value and velocity.
// The panel's background is the opaque `surface.menu` of its style: nothing here makes it translucent or blurs behind it.
import {animer} from './animer.js';
import {NOM_COINS, coins} from './coins.js';
import {instantProgression} from './transformation-regles.js';
import {RESSORTS, TOKENS} from './tokens.js';

const CT = TOKENS.motion.containerTransform;
const prop = nom => `@effects.${NOM_COINS}.${nom}`;

// Delay of the panel content's fade, in ms from the start of the opening.
export const delaiContenu = () => instantProgression(RESSORTS.DefaultSpatial, CT.fadeInStart);

// Panels carrying the clip of a transform: retirer() removes the effect from those only (never one another module added).
const marques = new WeakSet();

// The caller calls retirer() once the host's own motion (the panel's height) is over too, so the clip never leaves the
// panel's bottom corners square while the last pixels of height settle.
// Unrolling: `depart` {zone: {gauche, largeur}|null, rayon}, `arrivee` {largeur, rayon}; `neuf`: the panel was folded,
// the clip starts from `depart` (otherwise the displayed clip is kept and retargeted, with its velocity).
export function ouvrir(panneau, {depart, arrivee, neuf, fin}) {
    const effet = coins(panneau);
    marques.add(panneau);
    if (neuf) {
        effet.haut = 0;
        effet.rayon = depart.rayon;
        effet.gauche = depart.zone?.gauche ?? 0;
        effet.largeur = depart.zone?.largeur ?? arrivee.largeur;
    }
    return animer(panneau, {
        [prop('gauche')]: 0,
        [prop('largeur')]: arrivee.largeur,
        [prop('rayon')]: arrivee.rayon,
    }, {ressort: 'DefaultSpatial', fin});
}

// Folding, the reverse path on DefaultEffects (a clip must not overshoot below zero width): back to the source's span
// and radius; `fin` is called once the clip is at rest.
export function fermer(panneau, {depart, arrivee, fin}) {
    const effet = coins(panneau);
    marques.add(panneau);
    if (effet.largeur < 0) {
        // Nothing displayed yet (a panel at rest): start from the whole panel and its own corners.
        effet.haut = 0;
        effet.gauche = 0;
        effet.largeur = arrivee.largeur;
        effet.rayon = arrivee.rayon;
    }
    return animer(panneau, {
        [prop('gauche')]: depart.zone?.gauche ?? 0,
        [prop('largeur')]: depart.zone?.largeur ?? arrivee.largeur,
        [prop('rayon')]: depart.rayon,
    }, {ressort: 'DefaultEffects', fin});
}

// Gives the panel back without any trace of the transform (end, stop, deactivation).
export function retirer(panneau) {
    if (!marques.delete(panneau))
        return;
    const effet = panneau.get_effect(NOM_COINS);
    if (effet)
        panneau.remove_effect(effet);
}
