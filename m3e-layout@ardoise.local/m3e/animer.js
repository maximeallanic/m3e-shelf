// M3E spring animations for the Shell (spec §5.2, fallback of §5.3).
//
// Single "frame" driver: under GJS 1.88, the return value of
// Timeline.set_progress_func is lost (NOTES.md), so a PropertyTransition
// cannot follow a spring. Each animated property has its own
// Clutter.Timeline attached to the actor (so to the clock of its monitor); on
// each frame, `new-frame` writes target + etat(spring, x0, v0, t).x.
//
//   animer(acteur, {prop: valeur}, {ressort, retard, fin}) → Animation
//   relacher(acteur, prop, cible, vitesse, ressort)        → Animation
//   etatCourant(acteur, prop)                              → {valeur, vitesse} | null
//   toutArreter()                                          → stops everything (disable())
//   proprieteVirtuelle(acteur, nom, {lire, ecrire})        → '@v.<nom>' (C, 2026-10-04)
//   retirerPropriete(acteur, nom)
//
// Virtual property: a quantity that is not an actor property (value
// of a St.Adjustment, progress of a state…), read and written by two functions,
// animated on the clock of `acteur` like an ordinary property:
//   animer(acteur, {[proprieteVirtuelle(acteur, 'etat', {lire, ecrire})]: 1}).
// `seuil` option of animer() / relacher(): visibility threshold in the units of
// the property (number, or {prop: threshold}); by default that of _seuilDe()
// (0.5 px for an unknown or virtual property).
//
// Velocities in property units per second of spring time (real
// time / slow-down-factor; identical to real time when the factor is 1).
// A property belongs to one animation only: a new animer() on the
// same property of the same actor takes it over (retarget, without fin() for
// the old animation).
//
// Curves (2026-10-05, motions Android sets by duration): `ressort` can
// also be {courbe, duree} (courbe = name in COURBES of tokens.js, duree in ms
// of animation time, slow-down applied): same API, same takeover; a curve
// taken over restarts from the displayed value, a spring that takes over a curve keeps
// its displayed velocity.

// Reduced motion (2026-10-10, GNOME 51): under the "reduced-motion" accessibility setting, a motion
// track is set at once on its target and a fade track (opacity, colour, virtual property declared
// `fondu`) goes on; the setting is read by one function, mouvementReduit() (piste.js).
// Replacement fade (2026-11-15, audit MVT-02): a surface that appears or leaves by motion alone (banner, drawer,
// dialog) would otherwise pop in or vanish. `fonduSiReduit: 'entree' | 'sortie'` in animer()'s options asks, under
// reduced motion only and when the targets carry no opacity of their own, for the fade that replaces the motion:
//   'entree': the motion is set at once, then the actor fades from 0 (or from the opacity of the fade it takes over)
//             to 255 on DefaultEffects; fin() after the fade;
//   'sortie': the actor fades to 0 on FastEffects where it is, then the motion is set on its target; fin() after.
//             The opacity stays at 0: the surface is gone, its owner restores it when it shows it again.
// Opt-in, not automatic: a switch, a slider or a tile also moves by motion alone and must not blink.

// The tracks (one property, one spring or curve segment) are in piste.js.

import GLib from 'gi://GLib';

import {Piste, normaliser, estCouleur, natureDe, mouvementReduit, animationsPermises} from './piste.js';
import {estCourbe} from './courbe.js';
import {RESSORTS} from './tokens.js';

export {proprieteVirtuelle, retirerPropriete, mouvementReduit, _natureDe, _seuilDe, _planifier, _planifierCourbe} from './piste.js';

// Spring of a property: full name, per-property name, or family
// 'Default'|'Fast'|'Slow' completed as Spatial/Effects according to the property.
// Colours take an Effects spring of the family; a spring named outside the
// families (Android springs: ComposeSpringDefault…) and a fixed-duration curve
// ({courbe, duree}, courbe.js) apply to any property.
const enTable = r => r && typeof r === 'object' && !('raideur' in r) && !estCourbe(r);
const horsFamille = r => r in RESSORTS && !/(Spatial|Effects)$/.test(r);

export function _ressortDe(prop, ressort) {
    let r = ressort;
    if (enTable(r))
        r = r[prop] ?? r[normaliser(prop)] ?? 'Default';
    if (typeof r !== 'string')
        return r;
    if (horsFamille(r))
        return r;
    const famille = r.replace(/(Spatial|Effects)$/, '');
    if (estCouleur(prop))
        return `${famille}Effects` in RESSORTS ? `${famille}Effects` : 'DefaultEffects';
    if (r in RESSORTS)
        return r;
    // Spatial: x, y, sizes, translations, scales, rotations, radius, effects;
    // Effects: opacity (colours are handled above).
    const nom = `${famille}${normaliser(prop) === 'opacity' ? 'Effects' : 'Spatial'}`;
    if (!(nom in RESSORTS))
        throw new Error(`ressort inconnu : ${ressort}`);
    return nom;
}

// Springs of the replacement fades (entering surfaces settle on Default, leaving ones go Fast, as Compose does).
const RESSORT_REMPLACEMENT = {entree: 'DefaultEffects', sortie: 'FastEffects'};

// Pure decision of the replacement fade: the direction to play, or null. `mouvement`: a target moves something;
// `opacite`: the targets carry the actor's opacity (the caller fades itself).
export function _fonduDeRemplacement(sens, {mouvement, opacite}, reduit) {
    if (sens === undefined || sens === null)
        return null;
    if (!(sens in RESSORT_REMPLACEMENT))
        throw new Error(`fonduSiReduit inconnu : ${sens}`);
    return reduit && mouvement && !opacite ? sens : null;
}

// --- registre : acteur → {pistes: Map<prop, Piste>, idDestroy} -------------

const registre = new Map();

// Animations whose fin() waits for an idle (values set without a timeline):
// actor → Set<Animation>. A takeover of the property by another animation
// cancels that fin() (as for a running track).
const finsEnAttente = new Map();

function entree(acteur, creer) {
    let e = registre.get(acteur);
    if (!e && creer) {
        e = {pistes: new Map(), idDestroy: 0};
        e.idDestroy = acteur.connect('destroy', () => detruit(acteur));
        registre.set(acteur, e);
    }
    return e;
}

function oublier(acteur, prop, piste) {
    const e = registre.get(acteur);
    if (!e || e.pistes.get(prop) !== piste)
        return;
    e.pistes.delete(prop);
    if (e.pistes.size === 0) {
        acteur.disconnect(e.idDestroy);
        registre.delete(acteur);
    }
}

// Actor destroyed: timelines stopped, state deleted, no fin().
function detruit(acteur) {
    const e = registre.get(acteur);
    registre.delete(acteur);
    for (const piste of e?.pistes.values() ?? []) {
        piste.arreter();
        piste.animation._perdue(piste, true);
    }
}

// --- Animation ---------------------------------------------------------------

class Animation {
    constructor(acteur, options = {}) {
        this._acteur = acteur;
        this._ressort = options.ressort ?? 'Default';
        this._retard = options.retard ?? 0;
        this._fin = options.fin ?? null;
        this._seuil = options.seuil ?? null;
        this._pistes = new Map();
        this._detruit = false;
        this._finEnAttente = 0;
        this._idDestroyFin = 0;
        this._derniers = new Map(); // last tracking of the removed tracks (bench)
        this._propsPosees = new Set(); // set properties whose fin() waits for the idle
        this._fonduSiReduit = options.fonduSiReduit ?? null;
        this._mouvementsEnAttente = null; // 'sortie': motion targets set once the replacement fade is over
    }

    get enCours() {
        for (const p of this._pistes.values()) {
            if (!p.fini)
                return true;
        }
        return false;
    }

    // Retargets (or adds) properties keeping position and velocity.
    cible(cibles, retard = 0) {
        if (this._detruit)
            return this;
        const props = Object.keys(cibles);
        const sens = _fonduDeRemplacement(this._fonduSiReduit, {
            mouvement: props.some(p => natureDe(this._acteur, p) === 'mouvement'),
            opacite: props.some(p => normaliser(p) === 'opacity'),
        }, animationsPermises(this._acteur) && mouvementReduit());
        if (sens === 'sortie') {
            this._retenir(cibles);
            if (!this._fondre(sens, 0, retard))
                this._poserEnAttente();
        } else {
            this._lancer(cibles, retard);
            if (sens === 'entree')
                this._fondre(sens, 255, retard);
        }
        this._apresLancement();
        return this;
    }

    _lancer(cibles, retard) {
        for (const [prop, valeur] of Object.entries(cibles)) {
            const piste = this._prendre(prop);
            const {valeur: courant, vitesse} = piste.etat();
            piste.lancer(courant, vitesse, valeur, retard);
        }
    }

    // Replacement fade towards `cible`. Taking over a running fade keeps its value and velocity; an entering surface
    // otherwise starts transparent. Returns false when there was nothing to fade.
    _fondre(sens, cible, retard) {
        const piste = this._prendre('opacity', RESSORT_REMPLACEMENT[sens]);
        const repris = piste.depart !== null;
        const {valeur, vitesse} = piste.etat();
        const depart = sens === 'entree' && !repris ? 0 : valeur;
        piste.acces.ecrire(depart);
        return piste.lancer(depart, repris ? vitesse : 0, cible, retard);
    }

    // 'sortie': the motion waits for the fade; another animation that was moving these properties stops in place.
    _retenir(cibles) {
        for (const prop of Object.keys(cibles)) {
            const piste = this._prendre(prop);
            piste.arreter();
            oublier(this._acteur, piste.prop, piste);
            this._pistes.delete(piste.prop);
        }
        this._mouvementsEnAttente = {...this._mouvementsEnAttente, ...cibles};
    }

    _poserEnAttente() {
        const cibles = this._mouvementsEnAttente;
        this._mouvementsEnAttente = null;
        if (cibles)
            this._lancer(cibles, 0);
    }

    // Stops in place, without fin().
    stop() {
        this._mouvementsEnAttente = null;
        for (const p of this._pistes.values()) {
            p.arreter();
            p.fini = true;
            oublier(this._acteur, p.prop, p);
        }
        this._pistes.clear();
        this._annulerFin();
    }

    // Jumps to the end and calls fin().
    finir() {
        if (this._detruit)
            return;
        // Running tracks, or a fin() already due (values set, idle pending).
        const avait = this._pistes.size > 0 || this._finEnAttente !== 0;
        for (const p of this._pistes.values()) {
            p.arreter();
            p._terminer();
            oublier(this._acteur, p.prop, p);
        }
        this._pistes.clear();
        // A leaving surface whose fade was cut short still ends on its motion targets.
        const enAttente = this._mouvementsEnAttente;
        this._mouvementsEnAttente = null;
        for (const [prop, valeur] of Object.entries(enAttente ?? {}))
            new Piste(this, this._acteur, normaliser(prop), 'Default', null).poser(valeur);
        this._annulerFin();
        if (avait)
            this._appelerFin();
    }

    // Tracking of the timeline that drives `prop`: {elapsed, duree, fini}, in real ms
    // (slow-down included); after the end, the last tracking; {0, 0, true} if nothing.
    suiviTemps(prop) {
        return this._suivi(prop);
    }

    _suivi(prop) {
        const p = normaliser(prop);
        return this._pistes.get(p)?.suivi() ?? this._derniers.get(p) ?? {elapsed: 0, duree: 0, fini: true};
    }

    // Track of `prop` for this animation; takes over that of another
    // animation (its state is the start, without fin() for the old one).
    _prendre(propBrute, ressort = null) {
        const prop = normaliser(propBrute);
        // Another animation set this property and waits for its idle: its fin()
        // will not happen, the property changes hands.
        for (const autre of [...finsEnAttente.get(this._acteur) ?? []]) {
            if (autre !== this && autre._propsPosees.has(prop))
                autre._annulerFin();
        }
        let piste = this._pistes.get(prop);
        if (piste)
            return piste;
        const e = entree(this._acteur, true);
        const ancienne = e.pistes.get(prop);
        piste = ressort ? new Piste(this, this._acteur, prop, ressort, null)
            : new Piste(this, this._acteur, prop, _ressortDe(prop, this._ressort), this._seuil);
        if (ancienne) {
            const s = ancienne.etat();
            ancienne.arreter();
            ancienne.animation._perdue(ancienne, false);
            // Start from the state of the old track.
            piste.depart = s;
        }
        e.pistes.set(prop, piste);
        this._pistes.set(prop, piste);
        return piste;
    }

    // Track removed from outside: taken over by another animation or actor destroyed.
    _perdue(piste, acteurDetruit) {
        if (this._pistes.get(piste.prop) === piste)
            this._pistes.delete(piste.prop);
        // The replacement fade changed hands: the surface is being shown again, its motion must not follow.
        if (piste.prop === 'opacity')
            this._mouvementsEnAttente = null;
        if (acteurDetruit) {
            this._detruit = true;
            for (const p of this._pistes.values())
                p.arreter();
            this._pistes.clear();
            this._annulerFin();
        }
    }

    // After a (re)start: the tracks set at once are removed;
    // if nothing is left running, fin() goes off in an idle (like ease()).
    _apresLancement() {
        for (const p of [...this._pistes.values()]) {
            if (p.fini) {
                oublier(this._acteur, p.prop, p);
                this._pistes.delete(p.prop);
                this._propsPosees.add(p.prop);
            }
        }
        if (this._pistes.size > 0)
            this._annulerFin();
        else
            this._finPlusTard();
    }

    _pisteFinie(piste) {
        this._derniers.set(piste.prop, piste.suivi());
        oublier(this._acteur, piste.prop, piste);
        this._pistes.delete(piste.prop);
        if (this._pistes.size === 0 && this._mouvementsEnAttente) {
            this._poserEnAttente();
            this._apresLancement();
            return;
        }
        if (this._pistes.size === 0)
            this._appelerFin();
    }

    // Asynchronous end (idle). The actor is no longer tracked by the registry: a
    // dedicated 'destroy' handler prevents fin() on a dead actor.
    _finPlusTard() {
        if (this._finEnAttente)
            return;
        let attente = finsEnAttente.get(this._acteur);
        if (!attente)
            finsEnAttente.set(this._acteur, attente = new Set());
        attente.add(this);
        this._idDestroyFin = this._acteur.connect('destroy', () => {
            this._idDestroyFin = 0; // already disconnected by the destruction
            this._detruit = true;
            this._annulerFin();
        });
        this._finEnAttente = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._finEnAttente = 0;
            this._quitterAttente();
            if (!this._detruit && this._pistes.size === 0)
                this._appelerFin();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Leaving the idle wait: 'destroy' handler and registration removed.
    _quitterAttente() {
        if (this._idDestroyFin)
            this._acteur.disconnect(this._idDestroyFin);
        this._idDestroyFin = 0;
        this._propsPosees.clear();
        const attente = finsEnAttente.get(this._acteur);
        if (attente?.delete(this) && attente.size === 0)
            finsEnAttente.delete(this._acteur);
    }

    _annulerFin() {
        if (this._finEnAttente)
            GLib.source_remove(this._finEnAttente);
        this._finEnAttente = 0;
        this._quitterAttente();
    }

    _appelerFin() {
        if (this._detruit)
            return;
        try {
            this._fin?.();
        } catch (e) {
            logError(e, 'm3e animer : fin()');
        }
    }
}

// --- API -----------------------------------------------------------------------

export function animer(acteur, cibles, options = {}) {
    const anim = new Animation(acteur, options);
    return anim.cible(cibles, anim._retard);
}

// End of gesture: starts from the current position with the finger's velocity.
// `options` (optional): {seuil, fin}, like animer().
export function relacher(acteur, prop, cible, vitesse, ressort, options = {}) {
    const anim = new Animation(acteur, {...options, ressort});
    const piste = anim._prendre(prop);
    piste.lancer(piste.etat().valeur, vitesse, cible, 0);
    anim._apresLancement();
    return anim;
}

export function etatCourant(acteur, prop) {
    const piste = registre.get(acteur)?.pistes.get(normaliser(prop));
    if (!piste || piste.fini)
        return null;
    return piste.etat();
}

// Stops registered by other modules of the base (motifs.js), played first by
// toutArreter(): a motif releases its resources (hidden start, effects, clone).
const arrets = new Set();

export function _inscrireArret(rappel) {
    arrets.add(rappel);
}

// Single entry point for an extension's disable() (or the lock):
// stops in place ALL the motifs (if motifs.js is loaded) then all the
// animations of the base, pending fin() included, without calling any fin().
// The values stay where they are; the registries are empty afterwards.
// Scope: the copy of js/m3e/ of the extension that calls it (each extension has
// its own).
export function toutArreter() {
    for (const rappel of arrets) {
        try {
            rappel();
        } catch (e) {
            logError(e, 'm3e animer : toutArreter()');
        }
    }
    const animations = new Set();
    for (const e of registre.values()) {
        for (const piste of e.pistes.values())
            animations.add(piste.animation);
    }
    for (const attente of finsEnAttente.values()) {
        for (const anim of attente)
            animations.add(anim);
    }
    for (const anim of animations)
        anim.stop();
}

// Diagnostics for the bench: tracked actors and tracks.
export function _diagnostic() {
    let pistes = 0;
    for (const e of registre.values())
        pistes += e.pistes.size;
    let attente = 0;
    for (const a of finsEnAttente.values())
        attente += a.size;
    return {acteurs: registre.size, pistes, fins_en_attente: attente};
}
