// Animation track of the base: one property of an actor, one segment driven frame by frame (Clutter.Timeline attached
// to the actor, `new-frame` → value set), by a spring (ressort.js) or by a fixed-duration curve (courbe.js).
// Split from animer.js (registry, Animation, API) on 2026-10-05, when the Android curves were added.
//
// Property access: actor properties, `@effects.<name>.<prop>`, virtual properties `@v.<name>`
// (proprieteVirtuelle), colours (progress clamped to [0, 1] mixed between two Cogl.Colors).
// Curve: starts from the displayed value, without velocity (like a resumed Android ValueAnimator); its
// instantaneous velocity is returned by etat(), so that a spring that takes over a curve keeps the displayed velocity.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import St from 'gi://St';

import {etat, duree} from './ressort.js';
import {estCourbe, etatCourbe} from './courbe.js';
import {melangeComposantes} from './oklab.js';
import {SEUILS} from './tokens.js';
import {cibleValide} from './cible.js';

const EFFET = /^@effects\.([^.]+)\.(.+)$/;
const VIRTUELLE = /^@v\.(.+)$/;
const COULEUR = /(^|_)colou?r$/;

// '@…' paths (effects, virtual properties) kept as they are.
export const normaliser = prop => prop.startsWith('@') ? prop : prop.replace(/-/g, '_');
export const estCouleur = prop => !prop.startsWith('@') && COULEUR.test(normaliser(prop));

// Virtual properties: actor → Map<name, {lire, ecrire, fondu}>.
const virtuelles = new WeakMap();

// `fondu`: the quantity moves nothing on screen (progress of a fade or of a colour, time of a choreography
// whose write cancels its own translations); it goes on under reduced motion (see _natureDe).
export function proprieteVirtuelle(acteur, nom, {lire, ecrire, fondu = false}) {
    if (typeof lire !== 'function' || typeof ecrire !== 'function')
        throw new Error('proprieteVirtuelle : lire et ecrire attendus');
    let m = virtuelles.get(acteur);
    if (!m)
        virtuelles.set(acteur, m = new Map());
    m.set(nom, {lire, ecrire, fondu});
    return `@v.${nom}`;
}

// --- reduced motion (GNOME 51) ------------------------------------------------
// org.gnome.desktop.a11y.interface reduced-motion = 'reduce', read through St.Settings at every start of a track, as
// the Shell 51 does at each of its transitions (windowManager.js, boxpointer.js, screenShield.js, unlockDialog.js:
// fades and durations kept, no scale, no translation). This function is the one reading of it: every animation is
// made of tracks, and every track starts in Piste.lancer(), where a motion is put at its target at once (same path as
// animations switched off: value written, fin() called as for a finished animation) while a fade runs; Animation.cible()
// (animer.js) asks it too, to give a surface that only moves the replacement fade of its `fonduSiReduit` option.
export const mouvementReduit = () => St.ReducedMotion !== undefined &&
    St.Settings.get().reduced_motion === St.ReducedMotion.REDUCE;

// 'fondu' (opacity, a colour, a virtual property declared so) or 'mouvement' (everything that moves, resizes or
// reshapes: positions, sizes, scales, rotations, effect properties, virtual properties by default — the progress of
// a pattern or of a layout drives positions).
export function _natureDe(prop, fonduDeclare = false) {
    const p = normaliser(prop);
    if (VIRTUELLE.test(p))
        return fonduDeclare ? 'fondu' : 'mouvement';
    return p === 'opacity' || estCouleur(p) ? 'fondu' : 'mouvement';
}

// Nature of `prop` on `acteur`, a virtual property counting as a fade when it was declared so.
export const natureDe = (acteur, prop) =>
    _natureDe(prop, virtuelles.get(acteur)?.get(VIRTUELLE.exec(prop)?.[1])?.fondu);

// Removes the property; an animation running on it keeps writing into
// the void (neutral access): stop it first if needed.
export function retirerPropriete(acteur, nom) {
    virtuelles.get(acteur)?.delete(nom);
}

// Kind of a target value: a colour (CSS string or Cogl.Color-like {red, green, blue, alpha}) or a number. The kind of
// the VALUE decides the colour threshold, not the name of the property: a colour animated through a property that is
// not called `…color` (an accent, a virtual track, an effect field) still ends on the colour's own threshold.
export const genreDeValeur = valeur =>
    typeof valeur === 'string' || (valeur !== null && typeof valeur === 'object' && 'red' in valeur)
        ? 'couleur' : 'nombre';

// Threshold of a property for an animation: `seuil` option (number or table), otherwise _seuilDe(prop, valeur).
export function seuilOption(prop, seuil, valeur) {
    if (typeof seuil === 'number')
        return seuil;
    if (seuil && typeof seuil === 'object') {
        const s = seuil[prop] ?? seuil[normaliser(prop)];
        if (typeof s === 'number')
            return s;
    }
    return _seuilDe(prop, valeur);
}

// Visibility threshold of a number-valued actor property, by the unit it is expressed in. GObject has no unit on a
// ParamSpec (opacity is a guchar, a scale a double like a position), so the unit of an ACTOR property is a table;
// everything else (effect fields, virtual tracks) is in px unless the value is a colour.
const UNITE_ACTEUR = [
    [/^opacity$/, SEUILS.unite * 255],
    [/^scale_/, SEUILS.unite],
    [/^rotation_angle_/, SEUILS.degre],
];

// Visibility threshold of a property (in its units); `valeur` (optional): the target, whose kind is the first criterion.
export function _seuilDe(prop, valeur) {
    if (valeur !== undefined && genreDeValeur(valeur) === 'couleur')
        return SEUILS.unite; // normalized progress
    const p = normaliser(prop);
    if (p.startsWith('@'))
        return SEUILS.px;
    for (const [motif, seuil] of UNITE_ACTEUR) {
        if (motif.test(p))
            return seuil;
    }
    return estCouleur(p) ? SEUILS.unite : SEUILS.px;
}

// Pure planning: 'image' driver if the spring has something to do
// (distance above the threshold or non-zero velocity), otherwise 'aucun'.
export function _planifier(courant, vitesse, cible, ressort, seuil) {
    const x0 = courant - cible;
    const v0 = vitesse;
    if (!Number.isFinite(x0) || !Number.isFinite(v0))
        return {pilote: 'aucun', x0: 0, v0: 0, dureeMs: 0};
    const dureeMs = duree(ressort, x0, v0, seuil);
    if (!(dureeMs > 0) || !Number.isFinite(dureeMs))
        return {pilote: 'aucun', x0, v0, dureeMs: 0};
    return {pilote: 'image', x0, v0, dureeMs};
}

// --- property access ------------------------------------------------------------

function acces(acteur, prop) {
    const virtuelle = VIRTUELLE.exec(prop);
    if (virtuelle) {
        const nom = virtuelle[1];
        const fn = () => virtuelles.get(acteur)?.get(nom);
        return {
            lire: () => fn()?.lire() ?? 0,
            ecrire: x => fn()?.ecrire(x),
        };
    }
    const m = EFFET.exec(prop);
    if (m) {
        const [, nom, champ] = m;
        return {
            lire: () => acteur.get_effect(nom)?.[champ] ?? 0,
            ecrire: v => {
                const e = acteur.get_effect(nom);
                if (e)
                    e[champ] = v;
            },
        };
    }
    const p = normaliser(prop);
    if (p === 'opacity') {
        return {
            lire: () => acteur.opacity,
            ecrire: v => { acteur.opacity = Math.round(Math.min(255, Math.max(0, v))); },
        };
    }
    return {lire: () => acteur[p], ecrire: v => { acteur[p] = v; }};
}

function enCouleur(v) {
    if (typeof v === 'string') {
        const [ok, c] = Cogl.Color.from_string(v);
        if (!ok)
            throw new Error(`couleur invalide : ${v}`);
        return c;
    }
    return v;
}

const composantes = c => [c.red, c.green, c.blue, c.alpha];

// Colour at progress p between two Cogl.Colors, mixed in Oklab like Compose's animateColorAsState and like the tiles
// (tuiles.js, choix-forme.js): an sRGB mix of two saturated colours passes through a muddy, darker middle.
export function _melange(de, a, p) {
    return new Cogl.Color(melangeComposantes(de, a, p));
}

function facteurRalenti() {
    const f = St.Settings.get().slow_down_factor;
    return f > 0 ? f : 1;
}

export const animationsPermises = acteur =>
    St.Settings.get().enable_animations && acteur.mapped;

// Motion of a track: spring (name or {raideur, amortissement}) or curve ({courbe, duree}).
function mouvement(m, x0, v0, tMs) {
    return estCourbe(m) ? etatCourbe(m, x0, tMs) : etat(m, x0, v0, tMs);
}

// Plan of a fixed-duration segment: nothing to do under the threshold (the start velocity is ignored, like a
// resumed Android ValueAnimator). The threshold is in the units of the property: a quantity that runs 0..1 (a virtual
// property) must pass its own `seuil`, or the default 0.5 px puts any interruption below half the course on its target.
export function _planifierCourbe(courant, cible, m, seuil) {
    const x0 = courant - cible;
    if (!Number.isFinite(x0) || Math.abs(x0) <= seuil || !(m.duree > 0))
        return {pilote: 'aucun', x0: 0, v0: 0, dureeMs: 0};
    return {pilote: 'image', x0, v0: 0, dureeMs: m.duree};
}

// --- track: one property of an actor, one spring or curve segment ---------------

export class Piste {
    constructor(animation, acteur, prop, ressort, seuil) {
        this.animation = animation;
        this.acteur = acteur;
        this.prop = prop;
        this.ressort = ressort;
        this.seuilDemande = seuil;
        this.seuil = seuilOption(prop, seuil);
        this.couleur = estCouleur(prop);
        this.mouvement = natureDe(acteur, prop) === 'mouvement';
        this.acces = acces(acteur, prop);
        this.timeline = null;
        this.fini = true;
        this.depart = null; // state taken over from another animation
    }

    // {valeur, vitesse} at the timeline's last elapsed (or read on the actor).
    etat() {
        if (this.depart) {
            const d = this.depart;
            this.depart = null;
            return d;
        }
        if (this.couleur)
            return {valeur: this.acces.lire(), vitesse: 0};
        if (!this.timeline || this.fini)
            return {valeur: this.fini && this.timeline === null && this.cible !== undefined
                ? this.cible : this.acces.lire(), vitesse: 0};
        const s = mouvement(this.ressort, this.x0, this.v0, this.timeline.get_elapsed_time() / this.facteur);
        return {valeur: this.cible + s.x, vitesse: s.v};
    }

    // Starts a segment from {courant, vitesse} towards `cible`. Returns false if
    // nothing is to be animated (final value set).
    lancer(courant, vitesse, cible, retard) {
        this.arreter();
        this.dernier = null;
        if (!cibleValide(cible)) {
            // The caller computed a number that does not exist: nothing is written, the track ends where it stands.
            console.warn(`m3e animer: non-finite target (${cible}) for ${this.prop}, ignored`);
            this.fini = true;
            return false;
        }
        this.cible = cible;
        this.fini = false;
        // The target's own kind: a colour reaches its colour threshold whatever the property is called.
        if (genreDeValeur(cible) === 'couleur') {
            this.couleur = true;
            this.mouvement = false;
        }
        this.seuil = seuilOption(this.prop, this.seuilDemande, cible);
        if (this.couleur)
            return this._lancerCouleur(courant, enCouleur(cible), retard);
        const plan = estCourbe(this.ressort) ? _planifierCourbe(courant, cible, this.ressort, this.seuil)
            : _planifier(courant, vitesse, cible, this.ressort, this.seuil);
        if (plan.pilote === 'aucun' || !animationsPermises(this.acteur) || (this.mouvement && mouvementReduit())) {
            this._terminer();
            return false;
        }
        this.x0 = plan.x0;
        this.v0 = plan.v0;
        this.facteur = facteurRalenti();
        this._demarrer(Math.max(1, Math.round(plan.dureeMs * this.facteur)), retard, el => {
            const s = mouvement(this.ressort, this.x0, this.v0, el / this.facteur);
            this.acces.ecrire(this.cible + s.x);
        });
        return true;
    }

    // Colour: progress clamped to [0, 1] of an Effects spring (x0 = -1) or of a curve.
    _lancerCouleur(de, a, retard) {
        this.cible = a;
        const plan = estCourbe(this.ressort) ? _planifierCourbe(0, 1, this.ressort, this.seuil)
            : _planifier(0, 0, 1, this.ressort, this.seuil);
        const egales = composantes(de).every((v, i) => v === composantes(a)[i]);
        if (plan.pilote === 'aucun' || !animationsPermises(this.acteur) || egales) {
            this._terminer();
            return false;
        }
        this.x0 = plan.x0;
        this.v0 = 0;
        this.facteur = facteurRalenti();
        this._demarrer(Math.max(1, Math.round(plan.dureeMs * this.facteur)), retard, el => {
            const p = 1 + mouvement(this.ressort, this.x0, 0, el / this.facteur).x;
            this.acces.ecrire(_melange(de, a, p));
        });
        return true;
    }

    _demarrer(dureeReelle, retard, ecrire) {
        const tl = new Clutter.Timeline({actor: this.acteur, duration: dureeReelle,
            delay: Math.max(0, Math.round(retard ?? 0))});
        this.timeline = tl;
        tl.connect('new-frame', () => {
            if (this.timeline !== tl)
                return;
            const el = tl.get_elapsed_time();
            if (el >= tl.get_duration())
                this._ecrireCible();
            else
                ecrire(el);
            // Many tracks write virtual properties (radius, handle, geometry…) that Clutter does not see: a frame
            // that damages nothing ends idle and Mutter dispatches the next one at once instead of waiting for
            // vblank (measured 2026-10-07: up to 20,000 empty frames/s, real paints starved). Damage the actor on
            // every frame, as a Clutter transition does.
            this.acteur.queue_redraw();
        });
        tl.connect('completed', () => {
            if (this.timeline !== tl)
                return;
            this._terminer();
            this.animation._pisteFinie(this);
        });
        tl.start();
    }

    _ecrireCible() {
        this.acces.ecrire(this.cible);
    }

    // Exact value set, timeline released (the Compose reading leaves up to
    // ~0.51 px on critical springs: we finish on the target).
    _terminer() {
        const tl = this.timeline;
        if (tl)
            this.dernier = {elapsed: tl.get_elapsed_time(), duree: tl.get_duration()};
        this._ecrireCible();
        this.fini = true;
        this.timeline = null;
    }

    // Target set without a timeline (motion of a leaving surface whose replacement fade was cut short).
    poser(cible) {
        this.arreter();
        this.cible = cible;
        this._terminer();
    }

    arreter() {
        const tl = this.timeline;
        this.timeline = null;
        if (tl) {
            // Implicit disconnection: the callbacks test this.timeline === tl.
            tl.stop();
        }
    }

    // For the bench: the timeline's real elapsed (or the last one), duration, end.
    suivi() {
        if (!this.timeline)
            return {...this.dernier ?? {elapsed: 0, duree: 0}, fini: true};
        return {elapsed: this.timeline.get_elapsed_time(), duree: this.timeline.get_duration(),
            fini: this.fini};
    }
}

