// Animatable rounded corners for any actor (spec §6): St cannot
// animate `border-radius`, and a window has no CSS style.
//
//   CoinsArrondis: Clutter.ShaderEffect, GObject properties (all animatable through
//                   animer(acteur, {'@effects.m3e-coins.<prop>': v})) :
//     rayon                      double, logical px;
//     gauche, haut               double, local logical px: corner of the clip area;
//     largeur, hauteur           double, local logical px; < 0 (default -1): the whole actor;
//     compense                   boolean (see below).
//   coins(acteur) → CoinsArrondis   (effect named "m3e-coins", added if missing)
//
// Each property change asks for a frame (queue_repaint), otherwise a
// timeline would advance without painting anything (NOTES.md, task 7).
//
// Clip area: rounded rectangle, in the actor's local frame, outside
// which the actor is transparent. By default, the whole actor. The container
// transform animates it (mask of the container that deforms, like MDC's maskEvaluator.clip)
// independently of the content's scale.
// Windows (sub-project C): the actor of a window (MetaWindowActor or its
// surface) contains the shadows and margins of client-side decorations; the area
// must be the content rectangle, in logical px local to the actor carrying
// the effect:
//     const tampon = metaWindow.get_buffer_rect(), cadre = metaWindow.get_frame_rect();
//     effet.gauche = cadre.x - tampon.x;   effet.haut = cadre.y - tampon.y;
//     effet.largeur = cadre.width;         effet.hauteur = cadre.height;
// (rectangles in the compositor's logical px; to update on
// the window's 'size-changed' / 'position-changed'). Without that, the corners are
// cut in the shadow, not in the window.
//
// Clip: the fragment is multiplied by the coverage of the rounded rectangle,
// computed in px of the off-screen texture with 1 px of smoothing, corners and straight
// edges (coverage = clamp(0.5 - signed distance, 0, 1)). Layout of that
// texture, read in mutter 18 (clutter-offscreen-effect.c, pre_paint) and
// reproduced here:
//  - the actor's LOCAL frame (the actor's scale and translation do not
//    change the texture: 803×603 px for an 800×600 actor shrunk to 0.12);
//  - box = paint volume enlarged by _clutter_actor_box_enlarge_for_effects
//    (rounded width, x2 = ceil(x2 + 0.75), x1 = x2 - width - 3): the edge of
//    the texture is at trunc(x1) local logical px (-2 for an integer actor at
//    0,0), hence the m3e_debut uniform; texturePrevue() deduces the size from it, which the
//    bench compares with get_target_size() (coins-texture scenario);
//  - rendered at scale ceil(resource scale): 1 texture px = 1 physical px
//    at an integer scale; at 1.5 the texture is rendered at 2 then shrunk,
//    the smoothing is then 0.75 physical px.
// Scale chosen: acteur.get_resource_scale() (real scale of the monitor where
// the actor is painted, like mutter for this texture), and not
// St.ThemeContext.scale_factor (integer factor of the interface, 1 with fractional
// scaling, unrelated to the texture).
//
// `compense` (boolean, false by default): the radius is then expressed in logical
// px ON SCREEN despite the actor's own scale (scale_x / scale_y):
// local radius = radius / scale, per axis. The container transform uses it: the
// content is shrunk there, but the container keeps its visible radius.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';

export const NOM_COINS = 'm3e-coins';

// GType name of this copy of the file only: js/m3e/ is copied into several
// extensions, two classes with the same name cannot be registered.
const nomType = base => `${base}_${import.meta.url.replace(/[^A-Za-z0-9]/g, '_')}`;

const DECLARATIONS = `
uniform vec2 m3e_texture;
uniform vec2 m3e_debut;
uniform vec2 m3e_boite;
uniform vec2 m3e_rayon;
`;

// p: position of the fragment in texture px from the corner of the area; q:
// signed distance to the nearest edges (positive inside); in a corner,
// approximate signed distance to the ellipse (first order g / |∇g|, exact for a
// circle).
const CODE = `
vec2 p = cogl_tex_coord_in[0].xy * m3e_texture - m3e_debut;
vec2 q = min(p, m3e_boite - p);
vec2 r = m3e_rayon;
float a = clamp(q.x + 0.5, 0.0, 1.0) * clamp(q.y + 0.5, 0.0, 1.0);
if (r.x > 0.0 && r.y > 0.0 && q.x < r.x && q.y < r.y) {
    vec2 d = (r - q) / r;
    float l = length(d);
    float dist = (l - 1.0) * l / max(length(d / r), 1e-6);
    a = clamp(0.5 - dist, 0.0, 1.0);
}
cogl_color_out *= a;
`;

// _clutter_actor_box_enlarge_for_effects (mutter 18, clutter-actor-box.c) on an
// interval [a, b]: returns [start, size] of the enlarged interval.
function elargir(a, b) {
    const largeur = Math.round(b - a);
    const fin = Math.ceil(b + 0.75);
    return [fin - largeur - 3, largeur + 3];
}

// Box of the off-screen texture in local logical px, like ClutterOffscreenEffect:
// {x, y} = fbo_offset, {l, h} = size before scaling. Exported for mouvement/reveal.js.
export function boiteTexture(acteur) {
    const volume = acteur.get_paint_volume();
    if (volume) {
        const o = volume.get_origin();
        const l = volume.get_width(), h = volume.get_height();
        if (l * h === 0)
            return {x: Math.trunc(o.x), y: Math.trunc(o.y), l, h};
        const [x, lt] = elargir(o.x, o.x + l), [y, ht] = elargir(o.y, o.y + h);
        return {x: Math.trunc(x), y: Math.trunc(y), l: lt, h: ht};
    }
    const b = acteur.get_allocation_box();
    const l = b.x2 - b.x1, h = b.y2 - b.y1;
    if (l * h === 0)
        return {x: 0, y: 0, l, h};
    const [x, lt] = elargir(b.x1, b.x2), [y, ht] = elargir(b.y1, b.y2);
    return {x: Math.trunc(x - b.x1), y: Math.trunc(y - b.y1), l: lt, h: ht};
}

// Size (px) mutter will give the texture: ceil(size × ceil(scale)).
export function texturePrevue(acteur) {
    const e = Math.ceil(acteur.get_resource_scale());
    const b = boiteTexture(acteur);
    return [Math.ceil(b.l * e), Math.ceil(b.h * e)];
}

// Sets a uniform only when its value changed since the last paint of this effect. A ClutterShaderEffect keeps the
// uniforms it was given and uploads them at every paint, so a value that did not change needs no new GI call
// (each call marshals a JS array into a GValue). `valeurs` is kept by reference: pass a fresh array.
export function poserUniforme(effet, nom, valeurs) {
    const memo = effet._uniformes ??= new Map();
    const avant = memo.get(nom);
    if (avant && avant.length === valeurs.length && avant.every((v, i) => v === valeurs[i]))
        return false;
    memo.set(nom, valeurs);
    effet.set_uniform_float(nom, valeurs.length, valeurs);
    return true;
}

// --- Stage coordinates to framebuffer pixels (rounded blur, mouvement) ----------------------------------------------
// A paint maps several points through the same framebuffer matrices. Doing each one with Graphene objects (a matrix
// product, a Vec4 in, a Vec4 out, a dozen GI calls) allocated them again and again in the paint path (EXT-09): the
// product is taken once per paint, and the points go through plain arithmetic on its 16 floats. Lives here, not in
// the rounded blur's own folder, because every bench and install copies this file with the m3e/ base.
// `m`: the 16 floats of modelview × projection (Graphene's layout: row i is m[4i .. 4i+3], a point is a row vector,
// as graphene_matrix_transform_vec4 treats it); `viewport`: [x, y, width, height] of the framebuffer's viewport.
// Returns (x, y) → [px, py], the pixel the point (x, y, 0, 1) lands on (rows counted from the top, as Cogl does).
export function mapperFrom(m, [viewportX, viewportY, viewportWidth, viewportHeight]) {
    return (x, y) => {
        const clipX = x * m[0] + y * m[4] + m[12];
        const clipY = x * m[1] + y * m[5] + m[13];
        const w = x * m[3] + y * m[7] + m[15];
        return [
            viewportX + (clipX / w + 1) / 2 * viewportWidth,
            viewportY + (1 - clipY / w) / 2 * viewportHeight,
        ];
    };
}

// The mapper of a Cogl framebuffer, taken once for a paint: its matrices and viewport do not change while the effect
// builds its nodes.
export function pixelMapper(framebuffer) {
    const matrix = framebuffer.get_modelview_matrix().multiply(framebuffer.get_projection_matrix());
    return mapperFrom(matrix.to_float(), [framebuffer.get_viewport_x(), framebuffer.get_viewport_y(),
        framebuffer.get_viewport_width(), framebuffer.get_viewport_height()]);
}

const double = (nom, min, defaut) => GObject.ParamSpec.double(nom, null, null,
    GObject.ParamFlags.READWRITE, min, Number.MAX_VALUE, defaut);

// JS property backed by a private field, which asks for a frame when it changes.
function propriete(classe, nom, defaut) {
    const champ = `_${nom}`;
    Object.defineProperty(classe.prototype, nom, {
        get() {
            return this[champ] ?? defaut;
        },
        set(v) {
            if (this[champ] === v)
                return;
            this[champ] = v;
            this.queue_repaint();
            this.notify(nom);
        },
        configurable: true,
    });
}

// Shell 51 removed Shell.GLSLEffect (gnome-shell!4241); Clutter.ShaderEffect replaces it. The snippet is built once
// per class (get_static_snippet) and added to the offscreen pipeline; CODE runs after the default fragment code
// (snippet "post"), exactly like the former add_glsl_snippet(..., false). Uniforms are set by name before chaining
// up in paint_target, which uploads them.
class CoinsArrondisBase extends Clutter.ShaderEffect {
    _init(params = {}) {
        super._init(params);
        this._derniere = null;
    }

    vfunc_get_static_snippet() {
        return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, CODE);
    }

    // Effective clip area (local logical px).
    zone() {
        const a = this.get_actor();
        const l = this.largeur < 0 ? a?.width ?? 0 : this.largeur;
        const h = this.hauteur < 0 ? a?.height ?? 0 : this.hauteur;
        return {x: this.largeur < 0 ? 0 : this.gauche, y: this.hauteur < 0 ? 0 : this.haut, l, h};
    }

    // An actor with nothing to paint (a panel unrolling from height 0, a folded one) is not redirected offscreen: mutter
    // would ask Cogl for a 0-pixel framebuffer (cogl_framebuffer_set_viewport CRITICAL on every such frame). The effect is
    // skipped for that frame only; it is back as soon as the actor has a size.
    vfunc_pre_paint(node, contexte) {
        const volume = this.get_actor()?.get_paint_volume();
        if (!volume || volume.get_width() * volume.get_height() <= 0)
            return false;
        return super.vfunc_pre_paint(node, contexte);
    }

    vfunc_paint_target(node, contexte) {
        const acteur = this.get_actor();
        if (acteur) {
            const echelle = Math.ceil(acteur.get_resource_scale());
            const [, lt, ht] = this.get_target_size();
            const boite = boiteTexture(acteur);
            const z = this.zone();
            const r = Math.max(0, this.rayon);
            let rx = r, ry = r;
            if (this.compense) {
                rx = acteur.scale_x > 0 ? r / acteur.scale_x : z.l / 2;
                ry = acteur.scale_y > 0 ? r / acteur.scale_y : z.h / 2;
            }
            rx = Math.min(rx, Math.max(0, z.l) / 2);
            ry = Math.min(ry, Math.max(0, z.h) / 2);
            const debut = [(z.x - boite.x) * echelle, (z.y - boite.y) * echelle];
            const taille = [z.l * echelle, z.h * echelle];
            const rayon = [rx * echelle, ry * echelle];
            poserUniforme(this, 'm3e_texture', [lt, ht]);
            poserUniforme(this, 'm3e_debut', debut);
            poserUniforme(this, 'm3e_boite', taille);
            poserUniforme(this, 'm3e_rayon', rayon);
            // Bench diagnostics: scalars and references into one record kept between frames (no allocation, no
            // second geometry computation per frame); _diagnostic() assembles the rest when the bench asks.
            const d = this._derniere ??= {image: 0};
            d.image++;
            d.lt = lt;
            d.ht = ht;
            d.debut = debut;
            d.boite = taille;
            d.rayon_texture = rayon;
            d.echelle = echelle;
            d.rayon = this.rayon;
            d.sx = acteur.scale_x;
            d.sy = acteur.scale_y;
        }
        super.vfunc_paint_target(node, contexte);
    }

    // For the bench: uniforms of the last painted frame. `texture_prevue` is computed now (the size mutter will give
    // the texture, texturePrevue()), not at every frame.
    _diagnostic() {
        const d = this._derniere;
        const acteur = this.get_actor();
        if (!d || !acteur)
            return null;
        const {sx, sy, lt, ht, ...reste} = d;
        return {...reste, texture: [lt, ht], texture_prevue: texturePrevue(acteur), echelle_acteur: [sx, sy]};
    }
}

// Properties before registration: registerClass sees the accessors.
propriete(CoinsArrondisBase, 'rayon', 0);
propriete(CoinsArrondisBase, 'gauche', 0);
propriete(CoinsArrondisBase, 'haut', 0);
propriete(CoinsArrondisBase, 'largeur', -1);
propriete(CoinsArrondisBase, 'hauteur', -1);
propriete(CoinsArrondisBase, 'compense', false);

export const CoinsArrondis = GObject.registerClass({
    GTypeName: nomType('M3eCoinsArrondis'),
    Properties: {
        // Negative allowed (overshoot of a spring towards 0): clamped to 0 when rendering.
        rayon: double('rayon', -Number.MAX_VALUE, 0),
        gauche: double('gauche', -Number.MAX_VALUE, 0),
        haut: double('haut', -Number.MAX_VALUE, 0),
        largeur: double('largeur', -Number.MAX_VALUE, -1),
        hauteur: double('hauteur', -Number.MAX_VALUE, -1),
        compense: GObject.ParamSpec.boolean('compense', null, null, GObject.ParamFlags.READWRITE,
            false),
    },
}, CoinsArrondisBase);

export function coins(acteur) {
    let effet = acteur.get_effect(NOM_COINS);
    if (!effet) {
        effet = new CoinsArrondis();
        acteur.add_effect_with_name(NOM_COINS, effet);
    }
    return effet;
}
