// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The M3E springs the layout extension animates with: the m3e/ folder is the one every M3E extension carries (copied
// from m3e-motion's js/m3e by copier-m3e.sh, see Makefile `m3e`), so the tokens (DefaultSpatial, FastSpatial...) and
// the reduced-motion handling are the theme's, not curves of our own.
import St from 'gi://St';

export {animer, etatCourant, toutArreter, mouvementReduit} from './m3e/animer.js';

// Springs by role (token names of m3e/tokens.js RESSORTS).
export const SPRING = {
    morph: 'DefaultSpatial',    // the shelf grows into the hotseat and back
    follow: 'FastSpatial',      // the hotseat following a finger
    reveal: 'DefaultSpatial',   // the hotseat appearing / leaving
    notification: {scale_x: 'DefaultSpatial', scale_y: 'DefaultSpatial', opacity: 'DefaultEffects'},   // an indicator appearing (400 ms in Chromium)
    notificationOut: {opacity: 'FastEffects'},   // an indicator leaving (100 ms)
    lift: 'FastSpatial',        // the banner moving over an open bubble (Chromium's kMoveDown is 120 ms)
};

// Animations enabled in the session (Settings > Accessibility > Reduce animation sets this off).
export const animationsOn = () => St.Settings.get().enable_animations;
