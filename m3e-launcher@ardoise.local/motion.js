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

let engine = null;
let loading = null;

// Resolves once the engine is known (null when m3e-extensions is not installed or enabled).
export function loadEngine() {
    loading ??= (async () => {
        const ext = Main.extensionManager.lookup(ENGINE_UUID);
        if (!ext?.dir)
            return null;
        try {
            engine = await import(ext.dir.get_child('m3e').get_child('animer.js').get_uri());
        } catch (e) {
            console.warn(`m3e-launcher: M3E engine not loaded (${e.message}), plain easing used`);
        }
        return engine;
    })();
    return loading;
}

export const hasEngine = () => !!engine;

// Animates `targets` ({property: value}) of `actor`. `spring`: M3E family ('Default' | 'Fast' | 'Slow'). `reduced`:
// 'entree' | 'sortie' asks the engine for the replacement fade under the reduced-motion setting.
export function animate(actor, targets, {spring = 'Default', fin = null, reduced = null} = {}) {
    if (engine) {
        return engine.animer(actor, targets, {ressort: spring, fin, ...(reduced ? {fonduSiReduit: reduced} : {})});
    }
    const duration = St.Settings.get().enable_animations ? 220 : 0;
    actor.ease({...targets, duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC, onComplete: fin ?? undefined});
    return null;
}
