// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Motion of the launcher. The M3E springs (spring families, reduced motion) are the ones of m3e-extensions: its m3e/
// engine is loaded from that extension's folder, so both share one module instance (one toutArreter()). Without
// m3e-extensions (a session that does not carry the M3E theme) the actor eases on a plain curve, and the
// enable-animations setting is honoured.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const ENGINE_UUID = 'm3e-extensions@ardoise.local';
// The folder's geometry and its rounded reveal are m3e-motion's (the Pixel's folders of the Pixel layout use the same
// files): loaded from that extension's folder, so one copy of each exists. Without it the folder opens by a plain fade.
const MOTION_UUID = 'm3e-motion@ardoise.local';

let engine = null;
let tokens = null; // TOKENS of the theme's m3e/tokens.js (the engine's folder carries it): the contract's numbers, with no copy here
let folder = null; // {geometry, coins} of m3e-motion
let loading = null;

// Resolves once the engine is known (null when m3e-extensions is not installed or enabled).
export function loadEngine() {
    loading ??= (async () => {
        const ext = Main.extensionManager.lookup(ENGINE_UUID);
        if (!ext?.dir)
            return null;
        try {
            engine = await import(ext.dir.get_child('m3e').get_child('animer.js').get_uri());
            tokens = (await import(ext.dir.get_child('m3e').get_child('tokens.js').get_uri())).TOKENS;
        } catch (e) {
            console.warn(`m3e-launcher: M3E engine not loaded (${e.message}), plain easing used`);
        }
        const motion = Main.extensionManager.lookup(MOTION_UUID);
        if (motion?.dir) {
            try {
                const [geometry, coins] = await Promise.all([
                    import(motion.dir.get_child('mouvement').get_child('folder-geometry.js').get_uri()),
                    import(motion.dir.get_child('m3e').get_child('coins.js').get_uri())]);
                folder = {geometry, coins};
            } catch (e) {
                console.warn(`m3e-launcher: m3e-motion's folder modules not loaded (${e.message}), plain fade used`);
            }
        }
        return engine;
    })();
    return loading;
}

export const hasEngine = () => !!engine;

// The contract's tokens once the engine is loaded (null without it).
export const themeTokens = () => tokens;

// {geometry, coins} of m3e-motion once loaded (null before, or without m3e-motion): the folder's preview places,
// channels and reveal clip.
export const folderModules = () => folder;

// The engine's virtual property and animation, for the folder's time fraction (null without the engine).
export const virtualProperty = (actor, name, accessors) => engine?.proprieteVirtuelle(actor, name, accessors) ?? null;
export const run = (actor, targets, options) => engine?.animer(actor, targets, options) ?? null;

// A timed motion of the engine ({courbe, duree}): the cubic Bézier `bezier` ([x1, y1, x2, y2], a token) over `duree` ms.
export const timed = (bezier, duree) => ({courbe: {segments: [[0, 0, ...bezier, 1, 1]]}, duree});
export const LINEAR = [1 / 3, 1 / 3, 2 / 3, 2 / 3];

// Animates `targets` ({property: value}) of `actor`. `spring`: M3E family ('Default' | 'Fast' | 'Slow'), or a table
// {property: family | timed()}. `reduced`:
// 'entree' | 'sortie' asks the engine for the replacement fade under the reduced-motion setting.
export function animate(actor, targets, {spring = 'Default', fin = null, reduced = null} = {}) {
    if (engine) {
        return engine.animer(actor, targets, {ressort: spring, fin, ...(reduced ? {fonduSiReduit: reduced} : {})});
    }
    const duration = St.Settings.get().enable_animations ? 220 : 0;
    actor.ease({...targets, duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC, onComplete: fin ?? undefined});
    return null;
}

// The haptic client of m3e-motion (the haptic-bridge's D-Bus client; each emitting extension carries one copy, this one
// borrows m3e-motion's like the folder modules above). Never blocking: without m3e-motion or the bridge nothing plays.
let haptic = null;
let hapticLoading = null;

export function playHaptic(event) {
    hapticLoading ??= (async () => {
        const motion = Main.extensionManager.lookup(MOTION_UUID);
        if (!motion?.dir)
            return;
        try {
            haptic = new (await import(motion.dir.get_child('hapticClient.js').get_uri())).HapticClient();
        } catch (e) {
            console.warn(`m3e-launcher: haptic client not loaded (${e.message})`);
        }
    })();
    hapticLoading.then(() => haptic?.play(event));
}

export function stopHaptic() {
    haptic?.destroy();
    haptic = null;
    hapticLoading = null;
}
