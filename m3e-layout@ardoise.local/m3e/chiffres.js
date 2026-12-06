// Rolling digits (spec 2026-10-10-micro-1-valeurs-design.md §4.5): when a text made of numbers changes, each digit
// that differs rolls in its own cell — the old one leaves through the top and the new one enters from the bottom when
// the value goes up, the other way round when it goes down — and a word that differs (AM/PM) cross-fades in place.
// Pattern: the Compose « counter » (AnimatedContent, slideInVertically + fadeIn with slideOutVertically + fadeOut,
// SizeTransform). No Shell import: the model is deterministic (time given by the caller) and runs under gjs -m.
//
//   decouper(texte, {langue})              → tokens {texte, debut, fin, octet, octetFin, decoupe, genre, valeur}
//   valeurChiffre(pointDeCode)             → 0..9, or null when the code point is not a decimal digit
//   aligner(jetonsAvant, jetonsApres)      → {mode: 'cellules' | 'fondu', cellules: [{cle, avant, apres, change}]}
//   sensParDefaut(texteAvant, texteApres)  → +1 (up), −1 (down), 0 (no number changed)
//   new Defileur({langue, ressortGlissement, ressortOpacite, ressortLargeur})
//     .changer(texteAvant, texteApres, tMs, {sens})   starts, or takes over a change still running
//     .etat(tMs)            → {mode, cellules: [{avant, apres, sortant, entrant}], largeur, fini}
//     .enCours, .dureeRestante(tMs)
//   new SlowedClock().read(realMs, factor) → tMs for a Defileur under a slow-down factor (never goes back)
//   placerChiffres(miseAvant, miseApres, etat, {x, rtl})  → [{mise, origine, dy, opacite, rects}] (pieces to show)
//   dessinerChiffres(cr, miseAvant, miseApres, etat, {x, y, hauteurLigne, couleur, rtl, contour})
//   largeurInterpolee(miseAvant, miseApres, etat)     → px
//
// Any script: digits are the code points of General_Category Nd (Unicode lays every decimal system out as contiguous
// runs of ten, 0 to 9), graphemes and words come from Intl.Segmenter, positions, shaping and bidi from Pango. A text
// whose structure changes (other format, non-positional numerals) cross-fades as a whole.
// `debut`/`fin` are UTF-16 indices, `octet`/`octetFin` UTF-8 byte offsets (Pango), `dy` is in line heights
// (−1: one line up), opacities are 0..1, `tMs` is any monotonic clock in ms: a time before the start of a change still
// running puts its springs at a negative time, which gives infinite or NaN offsets.
// Limits: a change that takes over a running one drops the glyph that was still leaving, and restarts the width.
import Cairo from 'cairo';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

import {etat as etatRessort, duree} from './ressort.js';
import {ANDROID} from './tokens.js';

const D = ANDROID.digits;
const CHIFFRE = /^\p{Nd}/u;
const NEUTRE = /^[\p{Zs}\p{Cf}]+$/u;
const SEUIL = 0.01; // rest threshold: a hundredth of a line, of an opacity, of the width change
const encodeur = new TextEncoder();
const borner = v => Math.min(1, Math.max(0, v));

export function valeurChiffre(pointDeCode) {
    if (!CHIFFRE.test(String.fromCodePoint(pointDeCode)))
        return null;
    let debut = pointDeCode;
    while (debut > 0 && CHIFFRE.test(String.fromCodePoint(debut - 1)))
        debut--;
    return (pointDeCode - debut) % 10;
}

// Tokens of a text: one per digit grapheme ('chiffre'), one per word or punctuation mark ('mot'), one per space or
// format character ('neutre': figure space of a padded hour, bidi marks). `decoupe` is the byte range a token is
// clipped to when drawn: its own, extended over the neutral tokens around it, so that the cells tile the text.
export function decouper(texte, {langue} = {}) {
    const jetons = [];
    let octet = 0;
    const ajouter = (t, debut, genre, valeur = null) => {
        const taille = encodeur.encode(t).length;
        jetons.push({texte: t, debut, fin: debut + t.length, octet, octetFin: octet + taille, decoupe: null, genre,
            valeur});
        octet += taille;
    };
    const mots = new Intl.Segmenter(langue, {granularity: 'word'});
    let suite = '', debutSuite = 0;
    const vider = () => {
        for (const m of mots.segment(suite))
            ajouter(m.segment, debutSuite + m.index, 'mot');
        suite = '';
    };
    for (const g of new Intl.Segmenter(langue, {granularity: 'grapheme'}).segment(texte)) {
        const chiffre = CHIFFRE.test(g.segment);
        if (!chiffre && !NEUTRE.test(g.segment)) {
            if (!suite)
                debutSuite = g.index;
            suite += g.segment;
            continue;
        }
        vider();
        if (chiffre)
            ajouter(g.segment, g.index, 'chiffre', valeurChiffre(g.segment.codePointAt(0)));
        else
            ajouter(g.segment, g.index, 'neutre');
    }
    vider();
    const pleins = jetons.filter(j => j.genre !== 'neutre');
    pleins.forEach((j, i) => {
        j.decoupe = [i === 0 ? 0 : j.octet, i === pleins.length - 1 ? octet : pleins[i + 1].octet];
    });
    return jetons;
}

// Structure of a text: runs of adjacent digits and single words, neutral tokens left out.
function squelette(jetons) {
    const cases = [];
    for (const j of jetons) {
        if (j.genre === 'neutre')
            continue;
        const derniere = cases[cases.length - 1];
        if (j.genre === 'chiffre' && derniere?.genre === 'chiffre' && derniere.jetons.at(-1).fin === j.debut)
            derniere.jetons.push(j);
        else
            cases.push({genre: j.genre, jetons: [j]});
    }
    return cases;
}

function entier(jetons) {
    const texte = jetons.map(j => j.texte).join('');
    const octets = encodeur.encode(texte).length;
    return {texte, debut: 0, fin: texte.length, octet: 0, octetFin: octets, decoupe: [0, octets], genre: 'mot',
        valeur: null};
}

// Cells of a change. Same structure: each run of digits is aligned on its last digit, in logical order (units on
// units: "9:59" → "10:00" lets the "1" enter). Different structure: one cell, the whole text.
export function aligner(jetonsAvant, jetonsApres) {
    const a = squelette(jetonsAvant), b = squelette(jetonsApres);
    if (a.length !== b.length || a.some((c, i) => c.genre !== b[i].genre))
        return {mode: 'fondu',
            cellules: [{cle: 'tout', avant: entier(jetonsAvant), apres: entier(jetonsApres), change: true}]};
    const cellules = [];
    a.forEach((ca, i) => {
        const cb = b[i];
        const n = Math.max(ca.jetons.length, cb.jetons.length);
        for (let k = 0; k < n; k++) {
            const avant = ca.jetons[k - (n - ca.jetons.length)] ?? null;
            const apres = cb.jetons[k - (n - cb.jetons.length)] ?? null;
            cellules.push({cle: `${i}:${n - 1 - k}`, avant, apres, change: avant?.texte !== apres?.texte});
        }
    });
    return {mode: 'cellules', cellules};
}

// Whole text as one cell: the cross-fade of a text whose cells cannot be shown in place.
export function planFondu(jetonsAvant, jetonsApres) {
    return {mode: 'fondu',
        cellules: [{cle: 'tout', avant: entier(jetonsAvant), apres: entier(jetonsApres), change: true}]};
}

// Text wrapped on lines: the cells that did not change are on the same line in both layouts (`miseAvant`, `miseApres`). A word
// that moves to another line (a countdown going from 10 to 9 pulls a word up) cannot be drawn in place by the old and the
// new layout together: the pieces would overlap on their way.
export function memesLignes(miseAvant, miseApres, plan) {
    const ligne = (mise, jeton) => mise.index_to_pos(jeton.octet).y;
    return plan.mode === 'cellules' && plan.cellules.every(c => c.change || !c.avant || !c.apres ||
        ligne(miseAvant, c.avant) === ligne(miseApres, c.apres));
}

export function sensParDefaut(texteAvant, texteApres) {
    const nombres = t => squelette(decouper(t)).filter(c => c.genre === 'chiffre')
        .map(c => BigInt(c.jetons.map(j => j.valeur).join('')));
    const a = nombres(texteAvant), b = nombres(texteApres);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i])
            return a[i] < b[i] ? 1 : -1;
    }
    return 0;
}

// Time of a Defileur under a slow-down factor (the Shell's St.Settings.slow_down_factor): real time counted at the
// factor in force, so it stays monotonic when the factor changes. « Real time / factor » does not: going from factor 1
// to factor 4 takes it back by three quarters of the uptime.
// read(realMs, factor): `realMs` any monotonic clock, `factor` the factor now (≤ 0 counts as 1). The time since the
// previous read counts at the factor given at that read: read at each frame, and when the factor changes if the change
// must be exact to less than a frame.
export class SlowedClock {
    constructor() {
        this._real = null;
        this._factor = 1;
        this._time = 0;
    }

    read(realMs, factor) {
        if (this._real !== null)
            this._time += (realMs - this._real) / this._factor;
        this._real = realMs;
        this._factor = factor > 0 ? factor : 1;
        return this._time;
    }
}

const REPOS = Object.freeze({x: 0, v: 0, q: 1, fini: true});

export class Defileur {
    constructor({langue, ressortGlissement = D.slide, ressortOpacite = D.fade, ressortLargeur = D.width} = {}) {
        this._langue = langue;
        this._glissement = ressortGlissement;
        this._opacite = ressortOpacite;
        this._ressortLargeur = ressortLargeur;
        this._plan = null;
        this._mouvements = new Map(); // cell key → {sens, t0, d0, v0, o0, fin, sortant}
        this._largeur = null; // {t0, fin}
        this._dernier = 0;
    }

    // Offset x of the entering glyph (lines, + below its place), its speed (lines per second) and its opacity q.
    _mesurer(m, tMs) {
        if (tMs >= m.fin)
            return REPOS;
        const s = etatRessort(this._glissement, m.d0, m.v0, tMs - m.t0);
        return {x: s.x, v: s.v, q: borner(1 + etatRessort(this._opacite, -1, 0, tMs - m.t0).x), fini: false};
    }

    // `fondu`: the whole text cross-fades whatever its structure (see memesLignes).
    changer(texteAvant, texteApres, tMs, {sens, fondu = false} = {}) {
        const direction = sens ?? sensParDefaut(texteAvant, texteApres);
        const langue = this._langue;
        const jetons = [decouper(texteAvant, {langue}), decouper(texteApres, {langue})];
        const plan = fondu ? planFondu(...jetons) : aligner(...jetons);
        const memeGrille = this._plan?.mode === 'cellules' && plan.mode === 'cellules';
        const suivants = new Map();
        for (const c of plan.cellules) {
            const ancien = memeGrille ? this._mouvements.get(c.cle) : null;
            const courant = ancien ? this._mesurer(ancien, tMs) : REPOS;
            if (c.change) {
                // Only digits roll; a word, or a whole text whose structure changed, cross-fades in place.
                const s = (c.apres ?? c.avant).genre === 'chiffre' ? direction : 0;
                // The glyph that was entering becomes the one that leaves, from where it is and at its speed.
                const d0 = courant.x + s;
                const fin = tMs + Math.max(duree(this._glissement, d0, courant.v, SEUIL),
                    duree(this._opacite, -1, 0, SEUIL));
                suivants.set(c.cle, {sens: s, t0: tMs, d0, v0: courant.v, o0: courant.q, fin, sortant: true});
            } else if (ancien && !courant.fini) {
                suivants.set(c.cle, {...ancien, sortant: false});
            }
        }
        this._plan = plan;
        this._mouvements = suivants;
        this._largeur = {t0: tMs, fin: tMs + duree(this._ressortLargeur, -1, 0, SEUIL)};
        this._dernier = tMs;
    }

    get _fin() {
        return Math.max(this._largeur?.fin ?? 0, ...[...this._mouvements.values()].map(m => m.fin));
    }

    etat(tMs) {
        this._dernier = tMs;
        const cellules = (this._plan?.cellules ?? []).map(c => {
            const m = this._mouvements.get(c.cle);
            const s = m ? this._mesurer(m, tMs) : REPOS;
            if (s.fini)
                return {avant: c.avant, apres: c.apres, sortant: null, entrant: {dy: 0, opacite: 1}};
            return {avant: c.avant, apres: c.apres,
                sortant: m.sortant && c.avant ? {dy: s.x - m.sens, opacite: m.o0 * (1 - s.q)} : null,
                entrant: {dy: s.x, opacite: s.q}};
        });
        const l = this._largeur;
        const largeur = !l || tMs >= l.fin ? 1 : borner(1 + etatRessort(this._ressortLargeur, -1, 0, tMs - l.t0).x);
        return {mode: this._plan?.mode ?? 'cellules', cellules, largeur, fini: tMs >= this._fin};
    }

    get enCours() {
        return this._dernier < this._fin;
    }

    dureeRestante(tMs) {
        return Math.max(0, this._fin - tMs);
    }
}

// --- drawing (Cairo, Pango layouts) -----------------------------------------------------------------------------

// Characters of a layout: byte offset, left edge and width in px, top edge and height of its line in px, from Pango.Layout.index_to_pos (a character of a
// right-to-left run comes back with a negative width). Not Pango.LayoutIter.get_cluster_extents: under Pango 1.58.2
// its x came back shifted by a random amount for a left-to-right run inside a right-to-left line (digits in an Arabic
// text; measured on about one call in four, same widths: an uninitialised offset of the run, pango-layout.c adds
// run->start_x_offset to the place of the cluster).
function grappes(mise) {
    const octets = encodeur.encode(mise.get_text());
    const liste = [];
    for (let i = 0; i < octets.length; i++) {
        if ((octets[i] & 0xC0) === 0x80)
            continue; // inside a UTF-8 sequence
        const p = mise.index_to_pos(i);
        liste.push({octet: i, x: Math.min(p.x, p.x + p.width) / Pango.SCALE, largeur: Math.abs(p.width) / Pango.SCALE,
            y: p.y / Pango.SCALE, hauteur: p.height / Pango.SCALE});
    }
    return liste;
}

const dans = (g, [debut, fin]) => g.octet >= debut && g.octet < fin;

// Left edge of a token in its layout (px), null when the layout has no character for it.
function bord(liste, jeton) {
    const xs = liste.filter(g => dans(g, [jeton.octet, jeton.octetFin])).map(g => g.x);
    return xs.length ? Math.min(...xs) : null;
}

export function largeurInterpolee(miseAvant, miseApres, etat) {
    const a = miseAvant.get_pixel_size()[0], b = miseApres.get_pixel_size()[0];
    return a + (b - a) * etat.largeur;
}

// Geometry of a state of a Defileur: the pieces to show, in painting order. A piece is a whole layout (`mise`: the old
// or the new one) put with its left edge at `origine` (px), moved by `dy` line heights, at `opacite`, and seen through
// `rects` ([{x, largeur, y, hauteur}] in px: the line of the character is the vertical extent, a text wrapped on
// several lines has cells on several lines; null: the whole layout). A cell is the whole layout clipped to the cell, so glyphs,
// kerning and bidi are those of the text at rest. `x`: left edge of the text; `rtl`: the layouts keep their right edge
// while the width changes (their left edge otherwise). Shared by dessinerChiffres (Cairo) and by callers that show
// the pieces with text actors (the clock of the top bar: same rasteriser as the label at rest).
export function placerChiffres(miseAvant, miseApres, etat, {x, rtl = false}) {
    if (etat.fini || !miseAvant)
        return [{mise: miseApres, origine: x, dy: 0, opacite: 1, rects: null}];
    const largeur = largeurInterpolee(miseAvant, miseApres, etat);
    const oa = rtl ? x + largeur - miseAvant.get_pixel_size()[0] : x;
    const ob = rtl ? x + largeur - miseApres.get_pixel_size()[0] : x;
    const ga = grappes(miseAvant), gb = grappes(miseApres);
    const pieces = [];
    const tranche = (mise, liste, jeton, origine, {dy, opacite}) => pieces.push({mise, origine, dy, opacite,
        rects: liste.filter(e => dans(e, jeton.decoupe)).map(g => ({x: origine + g.x, largeur: g.largeur, y: g.y,
            hauteur: g.hauteur}))});
    for (const c of etat.cellules) {
        const xa = c.avant ? bord(ga, c.avant) : null;
        const xb = c.apres ? bord(gb, c.apres) : null;
        if (xa === null && xb === null)
            continue;
        // Place of the cell now: between its place in the old text and its place in the new one.
        const pa = xa === null ? null : oa + xa, pb = xb === null ? null : ob + xb;
        const place = pa === null ? pb : pb === null ? pa : pa + (pb - pa) * etat.largeur;
        if (c.sortant && xa !== null && c.sortant.opacite > 0)
            tranche(miseAvant, ga, c.avant, place - xa, c.sortant);
        if (xb !== null && c.entrant.opacite > 0)
            tranche(miseApres, gb, c.apres, place - xb, c.entrant);
    }
    return pieces;
}

// The pieces of placerChiffres with those that are drawn alike put together: a piece of the same layout, offset and opacity
// shows a union of rects, and rects that touch on one line become one rect. A sentence has a cell per word and per digit,
// most of them at rest; shown cell by cell they are one actor each (a hundred for a sentence), together they are a few.
// The pieces that move are left apart. Only the rects change, never what is drawn.
export function fusionnerPieces(pieces) {
    const groupes = new Map();
    const fusion = [];
    const mises = [];
    for (const p of pieces) {
        if (!p.rects) {
            fusion.push(p);
            continue;
        }
        if (!mises.includes(p.mise))
            mises.push(p.mise);
        const cle = `${mises.indexOf(p.mise)}|${p.origine}|${p.dy}|${p.opacite}`;
        const connu = groupes.get(cle);
        if (connu)
            connu.rects.push(...p.rects);
        else {
            const copie = {...p, rects: [...p.rects]};
            groupes.set(cle, copie);
            fusion.push(copie);
        }
    }
    for (const p of fusion) {
        if (!p.rects)
            continue;
        const tries = p.rects.slice().sort((a, b) => a.y - b.y || a.x - b.x);
        p.rects = tries.reduce((liste, r) => {
            const dernier = liste[liste.length - 1];
            if (dernier && dernier.y === r.y && dernier.hauteur === r.hauteur && r.x <= dernier.x + dernier.largeur + 0.01)
                dernier.largeur = Math.max(dernier.largeur, r.x + r.largeur - dernier.x);
            else
                liste.push({...r});
            return liste;
        }, []);
    }
    return fusion;
}

// Draws the state of a Defileur with Cairo. `miseAvant` / `miseApres`: Pango layouts of the old and of the new text
// (same font, same attributes as the text at rest). (x, y): top left corner of the text; `couleur`: [r, g, b, a] in
// 0..1; `rtl`: as placerChiffres. `contour`: the glyphs are filled as a path (PangoCairo.layout_path) instead of shown
// as glyphs — for a caller whose text at rest is a filled path, so that both are rasterised the same way.
// The operator of `cr` is kept.
export function dessinerChiffres(cr, miseAvant, miseApres, etat, {x, y, hauteurLigne, couleur, rtl = false,
    contour = false}) {
    const [rouge, vert, bleu, alpha] = couleur;
    for (const piece of placerChiffres(miseAvant, miseApres, etat, {x, rtl})) {
        cr.save();
        if (piece.rects) {
            // Pixel-aligned clip: neighbouring cells share their edge without a seam.
            cr.setAntialias(Cairo.Antialias.NONE);
            for (const r of piece.rects)
                cr.rectangle(r.x, y, r.largeur, hauteurLigne);
            cr.clip();
            cr.setAntialias(Cairo.Antialias.DEFAULT); // the clip only: a filled path keeps its antialiasing
        }
        cr.setSourceRGBA(rouge, vert, bleu, alpha * piece.opacite);
        cr.moveTo(piece.origine, y + piece.dy * hauteurLigne);
        if (contour) {
            PangoCairo.layout_path(cr, piece.mise);
            cr.fill();
        } else {
            PangoCairo.show_layout(cr, piece.mise);
        }
        cr.restore();
    }
}
