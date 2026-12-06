// Mechanics of the M3E transition motifs (spec §6): master travel, fade windows, takeover, ownership
// of actors, global stop. The motifs themselves are in motifs.js (catalogue) and conteneur.js (container
// transform); split on 2026-10-05 (Motion batch: Android launch variant of the container transform).
//
//
// Shared mechanics
// -----------------
// 1. Master travel. All the geometry of a motif follows ONE quantity, the
//    travel, in logical px from 0 to L (L = largest displacement of a visible
//    edge between the start state and the end state), animated by animer() with
//    the motif's Spatial spring on `@effects.<m3e-motif-n>.parcours` (small effect
//    without rendering set on the driver actor): 0.5 px threshold (SEUILS.px) applied to the
//    edge that moves the most; slow-down, actor not displayed, destruction and
//    retarget with velocity are those of animer(). u = travel / L; the
//    geometry is a function of u (linear mix start → end for the
//    simple motifs, exact at u = 0 and 1; see containerTransform for the other).
//    A scale therefore does not have animer()'s 0.01 threshold (8 px jump over 800 px).
// 2. Windows (fades, masks). The fractions [a, b] of MOTIFS are measured on
//    the SPATIAL progress of the segment (motifs-source.json, _convention; MDC:
//    getAnimatedFraction drives the motion and the thresholds):
//      p = clamp((u - u0) / (u_target - u0), 0, 1)   (1 if u_target = u0),
//          u0 = position when the segment starts (etatCourant of the travel);
//      q = (p - a) / (b - a), clamped to [0, 1];
//      c(q) = curve of the window's spring R stretched over [0, 1]:
//             1 + etat(R, -1, 0, q·T).x, T = duree(R, -1, 0, SEUILS.unite),
//             c(0) = 0, c(1) = 1; without R, c(q) = q (MDC's lerp);
//      value = (1 - c)·from + c·to, `de` = value read when the segment starts:
//             continuous on retarget.
//    R = the motif's Effects spring for the opacity, Spatial for the radius; the
//    container transform's scale mask is a lerp (MDC geometry).
//    Windows written before the geometry, at each write of the travel. Without
//    travel (L = 0), they are set at p = 1 at once.
// 3. Free springs: ordinary animer() animations (exit of the fade, morphing),
//    possibly delayed (`retard`, real ms) or driven by a curve.
// 4. cible(sens): new segment from the current state (travel: position and
//    velocity; windows: current value) to u = 1 ('fin') or u = 0 ('debut'),
//    with the windows of the requested direction ("Return" thresholds of MOTIFS for the
//    container transform; roles swapped for the shared axis and the
//    fade through). fin() once, when all parts of the segment have finished; a
//    segment taken over (cible(), other motif on a shared actor) has no fin().
// 5. An actor belongs to one motif only. A motif started on an actor already in
//    a running motif starts from that actor's CURRENT values (translations,
//    scales, opacity) instead of the motif's canonical start state, then
//    stops the old one (without fin()): no jump of position, scale nor
//    opacity (the geometry's velocity restarts from 0; only the properties
//    taken over by a free spring through animer() keep theirs). An actor at
//    rest starts from the canonical state (e.g. the incoming one of the X axis at +30 px, opacity 0).
//    Changing the pivot of a scaled actor compensates the translation (no
//    visible shift). Exception: containerTransform always starts from the bounds
//    of `depart` (for a return, use cible('debut') of the same motif).
//    A competing motif that holds resources (containerTransform: m3e-coins
//    effect, clone, hidden start) is stopped BEFORE the new one is activated,
//    which therefore restarts from a clean corner effect (its own); the others are
//    stopped after the new animations start (takeover with velocity).
//    A property has only one owner: a separate animer() on a
//    property driven by a motif (opacity, translation…) fights with it.
// 6. Actor destroyed: the motif stops for good, without fin() nor error. The
//    surviving actors (other actor of a shared axis or of a fade through)
//    are set at the segment's target (windows at p = 1, geometry at u_target,
//    free animations finished), the driver effect is removed from the driver if it survives.
// 7. Hidden start (containerTransform, masquerDepart): counted per actor; the
//    first motif hides it and records its opacity, the last restores it.
//
// Assumptions: parent of the container transform's end without scale (parent
// px = stage px). The pivot a motif sets stays in place after it.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {animer, etatCourant, _inscrireArret} from './animer.js';
import {duree, progression} from './ressort.js';
import {SEUILS} from './tokens.js';

// Pivot in the centre (0.5 in Clutter's normalized coordinates): geometry of
// the actor, not a motif parameter; the only constant outside MOTIFS (with 0, 1, 255).
export const CENTRE = 0.5;

const nomType = base => `${base}_${import.meta.url.replace(/[^A-Za-z0-9]/g, '_')}`;

// Effect without rendering that carries the master travel; each write notifies the motif.
const PiloteMotif = GObject.registerClass({GTypeName: nomType('M3ePiloteMotif')},
class PiloteMotif extends Clutter.Effect {
    get parcours() {
        return this._parcours ?? 0;
    }

    set parcours(v) {
        this._parcours = v;
        this.rappel?.(v);
    }
});

// --- outils -------------------------------------------------------------------------

export const melange = (a, b, u) => (1 - u) * a + u * b;

function courbe(ressort, q) {
    if (q <= 0)
        return 0;
    if (q >= 1)
        return 1;
    if (!ressort)
        return q;
    return progression(ressort, -1, 0, q * duree(ressort, -1, 0, SEUILS.unite));
}

// Curve of a fade or mask window (rule 2) for a spatial progress
// p of a segment: 0 before `debut`, 1 after `fin`, the spring's curve
// (or linear without a spring) in between. Exported for the choreographies whose
// progress is driven elsewhere than in a motif (overview, C).
export function progressionFenetre(p, {debut, fin}, ressort = null) {
    const q = p >= fin ? 1 : p <= debut ? 0 : (p - debut) / (fin - debut);
    return courbe(ressort, q);
}

function valeurFenetre(f, p) {
    const c = progressionFenetre(p, f.seuils, f.ressort);
    return (1 - c) * f.de + c * f.vers;
}

function ecrireOpacite(acteur, v) {
    acteur.opacity = Math.round(Math.min(255, Math.max(0, v)));
}

// Opacity window.
export const fenetreOpacite = (acteur, vers, seuils, ressort) => ({
    acteur, lire: () => acteur.opacity, ecrire: v => ecrireOpacite(acteur, v), vers, seuils, ressort,
});

const proprietaires = new Map(); // actor → Motif
const actifs = new Set(); // active motifs (between _activer and _desactiver), for toutArreter()

// Actor currently driven by a motif: we start from its current values.
export const enMouvement = acteur => proprietaires.get(acteur)?.enCours === true;

// Pivot changed without moving the actor on screen (translation compensated).
export function poserPivot(acteur, px, py) {
    const {x: ax, y: ay} = acteur.pivot_point;
    if (ax === px && ay === py)
        return;
    acteur.translation_x += (ax - px) * acteur.width * (1 - acteur.scale_x);
    acteur.translation_y += (ay - py) * acteur.height * (1 - acteur.scale_y);
    acteur.set_pivot_point(px, py);
}

const PROPS = ['translation_x', 'translation_y', 'scale_x', 'scale_y'];
const REPOS = {translation_x: 0, translation_y: 0, scale_x: 1, scale_y: 1};

// Edges [left, top, right, bottom] (parent's frame) of a state, pivot of the actor.
function bords(acteur, e) {
    const {x: px, y: py} = acteur.pivot_point;
    const l = acteur.width, h = acteur.height;
    const g = acteur.x + e.translation_x + px * l * (1 - e.scale_x);
    const t = acteur.y + e.translation_y + py * h * (1 - e.scale_y);
    return [g, t, g + l * e.scale_x, t + h * e.scale_y];
}

export const ecartBords = (a, b) => Math.max(...a.map((v, i) => Math.abs(b[i] - v)));

export const bordsRect = r => [r.x, r.y, r.x + r.l, r.y + r.h];

export const ORIGINE = Object.freeze({x: 0, y: 0});

// Linear geometry of actors: [{acteur, de: {prop: v}, a: {prop: v}}]. Start:
// current value if the actor is moving or if `de` does not give the
// property, otherwise the canonical value of `de`; end: `a`, otherwise the rest.
// Returns {ecrire(u), longueur}.
export function lineaire(liste) {
    const pistes = liste.map(({acteur, de = {}, a = {}}) => {
        const vivant = enMouvement(acteur);
        const e0 = {}, e1 = {};
        for (const p of PROPS) {
            e0[p] = vivant || !(p in de) ? acteur[p] : de[p];
            e1[p] = a[p] ?? REPOS[p];
        }
        return {acteur, e0, e1};
    });
    let longueur = 0;
    for (const {acteur, e0, e1} of pistes)
        longueur = Math.max(longueur, ecartBords(bords(acteur, e0), bords(acteur, e1)));
    return {
        longueur,
        // `morts`: destroyed actors, left aside.
        ecrire: (u, morts = null) => {
            for (const {acteur, e0, e1} of pistes) {
                if (morts?.has(acteur))
                    continue;
                for (const p of PROPS) {
                    if (e0[p] !== e1[p] || acteur[p] !== e0[p])
                        acteur[p] = melange(e0[p], e1[p], u);
                }
            }
        },
    };
}

// --- Motif ----------------------------------------------------------------------

let numero = 0;

export class Motif {
    constructor({acteurs, pilote = null, ressort = null, geometrie = null, fenetres = {}, libres = {},
        preparer = null, liberer = null, fin = null}) {
        this._acteurs = [...new Set(acteurs)];
        this._geometrie = geometrie; // {ecrire(u), longueur} ou null
        this._longueur = geometrie?.longueur ?? 0;
        this._pilote = pilote && this._longueur > 0 ? pilote : null;
        this._ressort = ressort;
        this._fenetres = fenetres;
        this._libres = libres;
        this._preparer = preparer;
        this._liberer = liberer;
        this._fin = fin;
        this._nom = `m3e-motif-${++numero}`;
        this._chemin = `@effects.${this._nom}.parcours`;
        this._parcours = 0;
        this._effet = null;
        this._segment = null;
        this._precedent = null;
        this._actif = false;
        this._mort = false;
        this._ids = [];
        this._idle = 0;
    }

    get enCours() {
        return !this._mort && this._segment !== null && !this._segment.fini;
    }

    cible(sens, {fin} = {}) {
        if (sens !== 'fin' && sens !== 'debut')
            throw new Error(`cible de motif inconnue : ${sens}`);
        if (this._mort)
            return this;
        if (fin !== undefined)
            this._fin = fin;
        const ancien = this._segment;
        const etaitActif = this._actif;
        // A competing motif that holds resources on a shared actor
        // (containerTransform: m3e-coins effect, clone, hidden start) is stopped
        // BEFORE our activation: its release would otherwise remove the effect
        // our preparer has just adopted. The other competitors are only stopped
        // after our animations start (takeover of their properties
        // with the velocity, below).
        if (!etaitActif) {
            for (const a of this._acteurs) {
                const autre = proprietaires.get(a);
                if (autre && autre !== this && autre._liberer)
                    autre.stop();
            }
        }
        this._activer();
        // (Re)activation: geometry set at once at the current position
        // (start state at the first launch; clone recreated well placed).
        if (!etaitActif)
            this._geometrie?.ecrire(this._longueur > 0 ? this._parcours / this._longueur : 0);
        const uc = sens === 'fin' ? 1 : 0;
        // u0: current position of the travel (etatCourant if a track drives it).
        const courant = this._pilote ? etatCourant(this._pilote, this._chemin) : null;
        const u0 = this._longueur > 0 ? (courant?.valeur ?? this._parcours) / this._longueur : uc;
        const seg = {sens, u0, uc, attente: 0, maitre: null, libres: [], fini: false};
        this._segment = seg; // l'ancien segment devient muet
        this._annulerIdle();
        seg.fenetres = (this._fenetres[sens] ?? []).map(f => ({...f, de: f.lire()}));
        if (this._pilote) {
            seg.attente++;
            seg.maitre = animer(this._pilote, {[this._chemin]: uc * this._longueur},
                {ressort: this._ressort, fin: () => this._partieFinie(seg)});
        } else {
            this._ecrireFenetres(seg, 1);
        }
        for (const l of this._libres[sens] ?? []) {
            seg.attente++;
            const anim = animer(l.acteur, l.cibles,
                {ressort: l.ressort, retard: l.retard ?? 0, fin: () => this._partieFinie(seg)});
            seg.libres.push({anim, acteur: l.acteur, prop: Object.keys(l.cibles)[0]});
        }
        // The properties taken over have left the old animations: we can
        // stop what is left of the old segment and of the competing motifs.
        if (ancien)
            this._arreterSegment(ancien);
        for (const a of this._acteurs) {
            const autre = proprietaires.get(a);
            if (autre && autre !== this)
                autre.stop();
            proprietaires.set(a, this);
        }
        if (seg.attente === 0) {
            this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._idle = 0;
                this._terminerSegment(seg);
                return GLib.SOURCE_REMOVE;
            });
        }
        return this;
    }

    // Stops in place, without fin().
    stop() {
        const seg = this._segment;
        this._segment = null;
        this._annulerIdle();
        if (seg) {
            this._precedent = seg;
            this._arreterSegment(seg);
        }
        this._desactiver(null);
    }

    // Jumps to the end of the running segment and calls fin().
    finir() {
        const seg = this._segment;
        if (this._mort || !seg || seg.fini)
            return;
        if (seg.attente === 0) {
            this._annulerIdle();
            this._terminerSegment(seg);
            return;
        }
        seg.maitre?.finir();
        for (const l of seg.libres)
            l.anim.finir();
    }

    // Tracking of the timeline that drives the segment (travel, otherwise first
    // free animation): {elapsed, duree, fini} in real ms (slow-down included),
    // like Animation.suiviTemps; after the end or the stop, the last tracking;
    // {0, 0, true} if nothing.
    suiviTemps() {
        return this._suivi();
    }

    _suivi() {
        const seg = this._segment ?? this._precedent;
        if (seg?.maitre)
            return seg.maitre.suiviTemps(this._chemin);
        const l = seg?.libres[0];
        return l ? l.anim.suiviTemps(l.prop) : {elapsed: 0, duree: 0, fini: true};
    }

    // --- interne ---

    _activer() {
        if (this._actif)
            return;
        this._actif = true;
        actifs.add(this);
        for (const a of this._acteurs)
            this._ids.push([a, a.connect('destroy', () => this._detruit(a))]);
        this._preparer?.();
        if (this._pilote) {
            const effet = new PiloteMotif();
            effet.parcours = this._parcours;
            effet.rappel = v => this._image(v);
            this._pilote.add_effect_with_name(this._nom, effet);
            this._effet = effet;
        }
    }

    // `mort`: actor of the motif being destroyed (null otherwise).
    _desactiver(mort) {
        if (!this._actif)
            return;
        this._actif = false;
        actifs.delete(this);
        for (const [a, id] of this._ids) {
            if (proprietaires.get(a) === this)
                proprietaires.delete(a);
            a.disconnect(id);
        }
        this._ids = [];
        if (this._effet) {
            this._effet.rappel = null;
            // The driver effect goes with the driver if it dies; otherwise we remove it.
            if (this._pilote !== mort)
                this._pilote.remove_effect(this._effet);
            this._effet = null;
        }
        this._liberer?.(mort !== null);
    }

    _arreterSegment(seg) {
        seg.maitre?.stop();
        for (const l of seg.libres)
            l.anim.stop();
    }

    _annulerIdle() {
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
    }

    // An actor of the motif is destroyed (`mort`). The motif stops for good, without
    // fin() (like animer()). The surviving actors do not stay frozen
    // halfway: windows set at p = 1 and geometry at the segment's target
    // (u_target), free animations of their properties finished (without the
    // motif's fin()); the driver effect is removed from the driver if it survives.
    _detruit(mort) {
        if (this._mort)
            return;
        this._mort = true;
        const seg = this._segment;
        this._segment = null;
        this._precedent = seg;
        this._annulerIdle();
        if (seg) {
            const morts = new Set([mort]);
            seg.maitre?.stop();
            for (const l of seg.libres) {
                if (l.acteur === mort)
                    l.anim.stop();
                else
                    l.anim.finir(); // fin() of the part ignored: silent segment
            }
            if (this._acteurs.some(a => a !== mort)) {
                this._ecrireFenetres(seg, 1, morts);
                if (this._longueur > 0)
                    this._geometrie.ecrire(seg.uc, morts);
            }
        }
        this._desactiver(mort);
    }

    _ecrireFenetres(seg, p, morts = null) {
        for (const f of seg.fenetres) {
            if (!morts?.has(f.acteur))
                f.ecrire(valeurFenetre(f, p));
        }
    }

    // Write of the travel by animer() (once per frame, or value set).
    _image(parcours) {
        this._parcours = parcours;
        const seg = this._segment;
        if (!seg || seg.fini || this._mort)
            return;
        const u = parcours / this._longueur;
        const p = seg.uc === seg.u0 ? 1 : Math.min(1, Math.max(0, (u - seg.u0) / (seg.uc - seg.u0)));
        this._ecrireFenetres(seg, p);
        this._geometrie.ecrire(u);
    }

    _partieFinie(seg) {
        if (seg !== this._segment || seg.fini || this._mort)
            return;
        if (--seg.attente > 0)
            return;
        this._terminerSegment(seg);
    }

    _terminerSegment(seg) {
        if (seg !== this._segment || seg.fini || this._mort)
            return;
        seg.fini = true;
        this._ecrireFenetres(seg, 1);
        if (this._longueur > 0)
            this._geometrie.ecrire(seg.uc);
        this._desactiver(null);
        try {
            this._fin?.();
        } catch (e) {
            logError(e, 'm3e motifs : fin()');
        }
    }
}

// toutArreter() (animer.js) stops the motifs first: stop() without fin(), hidden
// starts restored, m3e-coins effects added by a container transform removed
// (except garderCoins: a kept effect stays, as at a normal end), driver
// effects removed, clones destroyed. Their animations are stopped with them.
_inscrireArret(() => {
    for (const m of [...actifs])
        m.stop();
});

// Diagnostics for the bench: active motifs, owned actors, hidden starts.
// Diagnostics for the bench: active motifs, owned actors.
export function _diagnosticMotifs() {
    return {motifs: actifs.size, proprietaires: proprietaires.size};
}
