// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The M3E springs the layout extension animates with: the m3e/ folder is the one every M3E extension carries (copied
// from m3e-motion's js/m3e by copier-m3e.sh, see Makefile `m3e`), so the tokens (DefaultSpatial, FastSpatial...) and
// the reduced-motion handling are the theme's, not curves of our own.
import St from 'gi://St';

export {animer, etatCourant, toutArreter, mouvementReduit, proprieteVirtuelle, retirerPropriete} from './m3e/animer.js';

// Springs by role (token names of m3e/tokens.js RESSORTS).
export const SPRING = {
    morph: 'DefaultSpatial',    // the shelf grows into the hotseat and back
    follow: 'FastSpatial',      // the hotseat following a finger
    reveal: 'DefaultSpatial',   // the hotseat appearing / leaving
    notification: {scale_x: 'DefaultSpatial', scale_y: 'DefaultSpatial', opacity: 'DefaultEffects'},   // an indicator appearing (400 ms in Chromium)
    notificationOut: {opacity: 'FastEffects'},   // an indicator leaving (100 ms)
    lift: 'FastSpatial',
    // The running indicator of an app button when the focus moves to or from it: its length on the spatial spring (a position-like
    // change of size), its colour on the effects one (docs/17, Durées Compose ou ressorts).
    indicator: {width: 'FastSpatial', color: 'FastEffects'},
    // The pen menu (penMenu.js, penRing.js): items fly out of the press point on the spatial spring and fade in on the effects one;
    // they leave on the fast pair; the drawing overlays fade.
    ringIn: {translation_x: 'DefaultSpatial', translation_y: 'DefaultSpatial', scale_x: 'DefaultSpatial', scale_y: 'DefaultSpatial', opacity: 'DefaultEffects'},
    ringOut: {translation_x: 'FastSpatial', translation_y: 'FastSpatial', scale_x: 'FastSpatial', scale_y: 'FastSpatial', opacity: 'FastEffects'},
    // The window previews' peek (src/peekEffect.js): the scrim and the peeked window's ghost fade in on the default pair and out on the fast one; the
    // window that goes as the next one comes (crossfade) fades on the in spring too.
    peek: {opacity: 'DefaultEffects'},
    peekOut: {opacity: 'FastEffects'},
    overlay: {opacity: 'DefaultEffects'},
    overlayOut: {opacity: 'FastEffects'},        // the banner moving over an open bubble (Chromium's kMoveDown is 120 ms)
};

// Animations enabled in the session (Settings > Accessibility > Reduce animation sets this off).
export const animationsOn = () => St.Settings.get().enable_animations;
