// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Gesture navigation of the hotseat, on top of TouchUp's navigation bar (the same recogniser the desktop's tablet mode
// uses: swipe up = overview / app grid, sideways = workspaces, swipe up from the left = keyboard). TouchUp's own
// Dash to Dock integration (features/integrations/dashToDockIntegrationFeature.js) is the model: while the hotseat is
// hidden, the first stretch of a swipe up (one hotseat height) pulls the hotseat up under the finger; a longer swipe
// goes on to the overview, which shows the hotseat anyway; a short swipe up that ends reveals it and holds it for a
// while. While it is shown the swipe goes straight to the overview.
//   - TouchUp's bar then stops reserving space (the hotseat is the bar: nothing is stacked at the bottom) and sits
//     below the shelf, so that taps on the icons are the shelf's; the swipe recogniser listens on the stage and still
//     sees every swipe that starts in the bottom band. Its pill is shown only while the hotseat is hidden.
//   - TouchUp is a companion that tablet-mode turns on and off: this follows its extension state.
// TouchUp's emitter passes the payload only (no sender), unlike a GObject signal.
// TouchUp is read through the same module instances the Shell loaded (its extension.js and its navigation bar
// feature); with another release (the install pins release 22) the hook is not made and the hotseat is revealed
// by intellihide alone, which says so in the journal.
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import {SPRING, animer} from './motion.js';

const TOUCHUP = 'touchup@mityax';
const HOLD_MS = 4000;     // as TouchUp's dock: the hotseat stays this long after a swipe that revealed it
const HOLD_TEMPORARY = 1; // intellihide.js Hold.TEMPORARY

export class HotseatGestures {
    // `primary()` returns the primary shelf panel (Panel of src/panel.js) or null.
    constructor(primary) {
        this._primary = primary;
        this._bar = null;
        this._ids = [];
        this._hold = 0;
        this._drag = false;
        this._stateId = Main.extensionManager.connect('extension-state-changed', (_m, ext) => {
            if (ext.uuid === TOUCHUP)
                this._sync();
        });
        this._sync();
    }

    destroy() {
        Main.extensionManager.disconnect(this._stateId);
        this._detach();
    }

    async _sync() {
        const ext = Main.extensionManager.lookup(TOUCHUP);
        if (ext?.state !== ExtensionState.ACTIVE) {
            this._detach();
            return;
        }
        try {
            const root = ext.dir.get_child('extension.js').get_uri();
            const feature = ext.dir.get_child('features/navigationBar/navigationBarFeature.js').get_uri();
            const {default: TouchUp} = await import(root);
            const {NavigationBarFeature} = await import(feature);
            // TouchUp may have been turned off again while the modules loaded (tablet mode left): nothing to hook.
            if (Main.extensionManager.lookup(TOUCHUP)?.state !== ExtensionState.ACTIVE)
                return;
            const instance = TouchUp.instance;
            if (!instance)
                throw new Error('TouchUp has no running instance');
            this._watch(instance, NavigationBarFeature);
        } catch (e) {
            console.warn(`m3e-layout: hotseat gestures not hooked to TouchUp (${e.message}): the hotseat is revealed by intellihide only`);
        }
    }

    _watch(instance, NavigationBarFeature) {
        this._detach();
        this._instance = instance;
        const take = () => {
            const feature = instance.getFeature(NavigationBarFeature);
            if (!feature)
                return;
            this._featureId = [feature, feature.connect('navigation-bar-changed', () => this._attach(feature.currentNavBar))];
            this._attach(feature.currentNavBar);
        };
        take();
        this._enabledId = [instance, instance.connect('feature-enabled', f => {
            if (f instanceof NavigationBarFeature)
                take();
        })];
    }

    _attach(bar) {
        this._unhook();
        const manager = bar?.gestureManager;
        const dtp = this._primary();
        if (!manager || !dtp)
            return;   // button navigation bar: nothing to pull
        this._bar = bar;
        bar.setReserveSpace(false);
        this._lower(bar, dtp);
        const box = dtp.panelBox;
        this._ids = [
            [manager, manager.connect('gesture-started', () => this._started(dtp))],
            [manager, manager.connect('gesture-progress', state => this._progress(dtp, state))],
            [manager, manager.connect('navigation-started', () => this._navigating(dtp))],
            [manager, manager.connect('gesture-ended', state => this._ended(dtp, state))],
            [box, box.connect('notify::translation-y', () => this._pill(dtp))],
            [box, box.connect('notify::visible', () => this._pill(dtp))],
        ];
        this._pill(dtp);
    }

    // TouchUp's bar was added to the chrome after the shelf: it is above it. Under it, the shelf takes the taps.
    _lower(bar, dtp) {
        const parent = dtp.panelBox.get_parent();
        const group = bar.actor.get_parent();
        if (group && group === parent)
            group.set_child_below_sibling(bar.actor, dtp.panelBox);
    }

    _hidden(dtp) {
        return !dtp.panelBox.visible || dtp.panelBox.translation_y > dtp.panelBox.height / 2;
    }

    // The pill (the bar's visible part) is the handle of a hidden hotseat.
    _pill(dtp) {
        if (!this._bar)
            return;
        const wanted = !this._hidden(dtp);
        if (this._bar.isInInvisibleMode !== wanted)
            this._bar.setInvisibleMode(wanted);
    }

    _started(dtp) {
        this._drag = this._hidden(dtp) && !Main.overview.visible;
        this._bar.gestureManager.setSwipeUpThreshold(this._drag ? dtp.panelBox.height : 0);
        this._cancelHold(dtp);
        if (this._drag)
            dtp.panelBox.visible = true;
    }

    _progress(dtp, state) {
        if (!this._drag)
            return;
        const height = dtp.panelBox.height;
        const p = Math.min(1, Math.max(0, -state.totalMotionDelta.y / height));
        animer(dtp.panelBox, {translation_y: height * (1 - p)}, {ressort: SPRING.follow});
    }

    // The swipe went past the hotseat's height: the overview takes over, with the hotseat shown.
    _navigating(dtp) {
        if (!this._drag)
            return;
        this._drag = false;
        animer(dtp.panelBox, {translation_y: 0}, {ressort: SPRING.reveal});
        this._bar.gestureManager.setSwipeUpThreshold(0);
    }

    _ended(dtp, state) {
        if (!this._drag)
            return;
        this._drag = false;
        this._bar?.gestureManager.setSwipeUpThreshold(0);
        const up = state?.lastMotionDirection?.direction === 'up';
        if (up || Main.overview.visible) {
            dtp.intellihide.revealAndHold(HOLD_TEMPORARY);
            this._hold = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_MS, () => {
                this._hold = 0;
                dtp.intellihide.release(HOLD_TEMPORARY);
                return GLib.SOURCE_REMOVE;
            });
        } else {
            const height = dtp.panelBox.height;
            animer(dtp.panelBox, {translation_y: height}, {ressort: SPRING.reveal, fin: () => {
                dtp.panelBox.visible = false;
            }});
        }
    }

    _cancelHold(dtp) {
        if (!this._hold)
            return;
        GLib.source_remove(this._hold);
        this._hold = 0;
        dtp.intellihide.release(HOLD_TEMPORARY);
    }

    _unhook() {
        for (const [object, id] of this._ids)
            object.disconnect(id);
        this._ids = [];
        if (this._hold)
            GLib.source_remove(this._hold);
        this._hold = 0;
        // Given back what was borrowed, unless TouchUp is already gone (its bar is destroyed with it).
        if (this._bar?.actor?.get_parent()) {
            this._bar.setReserveSpace(true);
            this._bar.setInvisibleMode(false);
        }
        this._bar = null;
        this._drag = false;
    }

    _detach() {
        this._unhook();
        if (this._featureId)
            this._featureId[0].disconnect(this._featureId[1]);
        if (this._enabledId)
            this._enabledId[0].disconnect(this._enabledId[1]);
        this._featureId = this._enabledId = this._instance = null;
    }
}
