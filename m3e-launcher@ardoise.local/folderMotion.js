// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The motion between a closed folder of the launcher and its open panel: the Pixel Launcher's choreography (Launcher3
// FolderAnimationManager) over ChromeOS's time and curve (ash app_list_folder_view.cc: 250 ms, FAST_OUT_SLOW_IN, FOLDER.duration
// of metrics.js = component.launcher.folder-duration), the same choreography as m3e-motion's folders of the Pixel layout (mouvement/folders.js), whose
// geometry (folder-geometry.js: preview places, the channels' delays and curves) and rounded reveal (m3e/coins.js) it
// loads from that extension (motion.js):
//   card      translated from the closed folder to its place, clipped from the folder's circle to the whole card
//             (the reveal), its colour fading from the closed folder's to the material's (the tint over the backdrop);
//   grid      scaled from the preview item size to 1, pivot at its top left, the first four apps travelling from their
//             place in the closed folder to their cell, the labels fading in;
//   name      the folder's name fading in after 32 ms (out in the first 32 ms of the closing);
//   rest      the scrim fading in (the Pixel's 20 % black) and the launcher behind blurred up to folder_blur_radius
//             (dimens.xml 20 dp) while the folder opens; the reverse closing.
// One virtual property, the time fraction tau, runs linearly over FOLDER.duration; geometry.channels() gives each channel's
// progress. A motion taken over midway (close while opening, open while closing) starts from the displayed values.
// Without the engine or m3e-motion the folder appears and goes at once with its scrim and blur at rest.
import Shell from 'gi://Shell';
import St from 'gi://St';

import {FOLDER, folderBlur} from './metrics.js';
import {folderModules, run, virtualProperty} from './motion.js';

const CHANNELS = ['folder', 'preview', 'name', 'footer'];
const lerp = (a, b, u) => a + (b - a) * u;

// Rectangle of an actor on the stage.
export function stageRect(actor) {
    const r = actor.get_transformed_extents();
    return {x: r.origin.x, y: r.origin.y, width: r.size.width, height: r.size.height};
}

const animationsOn = () => St.Settings.get().enable_animations;

// `parts`: {overlay, scrim, card, tint, header, view, items (tiles of the first page), circle (the closed folder's
// circle), blurred (actors of the launcher behind), icon (the grid's icon size), place ({x, y} of the card in the
// overlay), rtl}. Everything is laid out when this is made.
export class FolderMotion {
    constructor(parts) {
        this._p = parts;
        this._values = {folder: 0, preview: 0, name: 0, footer: 0};
        this._effects = [];
        this._anim = null;
        this._running = false;
        this._keys = null;
        this._state = 'closed'; // closed | opening | open | closing
    }

    get state() {
        return this._state;
    }

    // Both ends of the motion, measured on the card at rest (its allocation is the open state).
    _measure() {
        const p = this._p;
        this._rest();
        const modules = folderModules();
        const card = stageRect(p.card);
        const circle = stageRect(p.circle);
        const view = stageRect(p.view);
        const vx = view.x - card.x;
        const vy = view.y - card.y;
        const base = {
            tx: circle.x - card.x - vx, ty: circle.y - card.y - vy,
            clip: {x: vx, y: vy, width: circle.width, height: circle.height, radius: circle.width / 2},
            card: {width: card.width, height: card.height, radius: p.cornerRadius},
            scale: 1, travellers: [], largeFolder: p.items.length > 4,
        };
        if (!modules)
            return base;
        const {geometry} = modules;
        // The places are the closed folder's own preview icons as laid out (tiles.js rounds each icon's position and size to
        // whole px): the travellers start and end exactly where the circle shows them, not at the fractional places of the
        // geometry, so nothing jumps when the circle and the card swap (a fraction of a px, more at a fractional scale).
        const places = p.circle.get_children().slice(0, geometry.MAX_PREVIEW).map(icon => {
            const r = stageRect(icon);
            return {x: r.x - circle.x, y: r.y - circle.y, size: r.width};
        });
        const scale = places[0].size / p.icon;
        return {
            ...base, scale,
            largeFolder: p.allCount > geometry.MAX_PREVIEW,
            travellers: p.items.slice(0, places.length).map((tile, i) => {
                const icon = stageRect(tile.icon._iconBin);
                const ix = icon.x - view.x + (icon.width - p.icon) / 2;
                const iy = icon.y - view.y + (icon.height - p.icon) / 2;
                return {tile, dx: places[i].x / scale - ix, dy: places[i].y / scale - iy};
            }),
        };
    }

    // Everything at rest: the card as laid out, the launcher behind blurred and dimmed or not (set by _show()).
    _rest() {
        const p = this._p;
        p.card.set({translation_x: 0, translation_y: 0});
        const modules = folderModules();
        if (modules)
            p.card.remove_effect_by_name(modules.coins.NOM_COINS);
        p.view.set({scale_x: 1, scale_y: 1});
        p.tint.opacity = 0;
        for (const tile of p.items)
            tile.set({translation_x: 0, translation_y: 0});
        for (const tile of p.allTiles)
            tile.icon.label.opacity = 255;
        p.header.opacity = 255;
    }

    _clip() {
        const modules = folderModules();
        return modules ? modules.coins.coins(this._p.card) : null;
    }

    _apply(k, v) {
        const p = this._p;
        const f = v.folder;
        p.card.set({translation_x: lerp(k.tx, 0, f), translation_y: lerp(k.ty, 0, f)});
        const clip = this._clip();
        if (clip) {
            clip.gauche = lerp(k.clip.x, 0, f);
            clip.haut = lerp(k.clip.y, 0, f);
            clip.largeur = lerp(k.clip.width, k.card.width, f);
            clip.hauteur = lerp(k.clip.height, k.card.height, f);
            clip.rayon = lerp(k.clip.radius, k.card.radius, f);
        }
        const s = lerp(k.scale, 1, f);
        p.view.set({scale_x: s, scale_y: s});
        p.tint.opacity = Math.round(255 * (1 - f));
        p.scrim.opacity = Math.round(255 * f);
        for (const tile of p.allTiles)
            tile.icon.label.opacity = Math.round(255 * f);
        for (const {tile, dx, dy} of k.travellers)
            tile.set({translation_x: lerp(dx, 0, v.preview), translation_y: lerp(dy, 0, v.preview)});
        p.header.opacity = Math.round(255 * v.name);
        p.card.opacity = 255;
        this._blur(f);
    }

    // The launcher behind the card: blurred up to the Pixel's radius, in step with the scrim.
    _blur(f) {
        const radius = folderBlur(this._p.icon) * f;
        if (this._effects.length === 0 && radius > 0) {
            this._effects = this._p.blurred.map(actor => {
                const effect = new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: 0, brightness: 1});
                actor.add_effect_with_name('m3e-launcher-folder-blur', effect);
                return {actor, effect};
            });
        }
        for (const {effect} of this._effects)
            effect.radius = Math.round(radius);
        if (radius === 0)
            this._dropBlur();
    }

    _dropBlur() {
        for (const {actor, effect} of this._effects) {
            if (actor.get_effect('m3e-launcher-folder-blur') === effect)
                actor.remove_effect(effect);
        }
        this._effects = [];
    }

    _finishOpening() {
        this._rest();
        this._p.scrim.opacity = 255;
        this._blur(1);
        this._values = {folder: 1, preview: 1, name: 1, footer: 1};
        this._running = false;
        this._state = 'open';
        this._p.onOpened?.();
    }

    _finishClosing() {
        this._rest();
        this._p.scrim.opacity = 0;
        this._dropBlur();
        this._running = false;
        this._state = 'closed';
        this._p.circle.opacity = 255;
        this._p.onClosed();
    }

    // Starts (or takes over) the motion towards the open state (`opening`) or the closed one.
    _go(opening) {
        const p = this._p;
        if (!this._keys || !this._running)
            this._keys = this._measure();
        const k = this._keys;
        this._state = opening ? 'opening' : 'closing';
        p.circle.opacity = 0;
        const done = opening ? () => this._finishOpening() : () => this._finishClosing();
        const modules = folderModules();
        if (!modules || !animationsOn()) {
            if (opening)
                this._apply(k, {folder: 1, preview: 1, name: 1, footer: 1});
            done();
            return;
        }
        this._running = true;
        // A takeover starts a new tau from 0: the previous motion is stopped in place, without its end.
        this._anim?.stop();
        const start = {...this._values};
        const target = opening ? 1 : 0;
        let tau = 0;
        const prop = virtualProperty(p.card, 'm3eLauncherFolderTau', {
            lire: () => tau,
            ecrire: t => {
                tau = t;
                const c = modules.geometry.channels(t, {opening, largeFolder: k.largeFolder, duration: FOLDER.duration,
                    easing: modules.geometry.FAST_OUT_SLOW_IN});
                for (const name of CHANNELS) {
                    const q = opening ? c[name] : 1 - c[name];
                    this._values[name] = lerp(start[name], target, q);
                }
                this._apply(k, this._values);
            },
        });
        this._apply(k, this._values);
        this._anim = run(p.card, {[prop]: 1}, {
            ressort: {courbe: 'Lineaire', duree: FOLDER.duration},
            seuil: 0.0001,
            fin: done,
        });
    }

    open() {
        this._go(true);
    }

    // `done` is p.onClosed, called when the card is gone and the closed folder's circle back.
    close() {
        if (this._state === 'closed' || this._state === 'closing')
            return;
        this._go(false);
    }

    // Everything undone at once, no motion (the launcher closes, a rebuild).
    destroy() {
        this._anim?.stop();
        this._anim = null;
        this._rest();
        this._dropBlur();
        this._p.circle.opacity = 255;
        this._state = 'closed';
    }
}
