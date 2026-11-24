// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The launcher controller: one root actor (catches clicks outside, holds the modal grab) and one panel per mode,
// placement, motion and the public API of the extension (see M3E.md, "Launcher API").
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

import {AppModel} from './appModel.js';
import {LauncherPanel, METRICS} from './panel.js';
import {bubbleRect} from './geometry.js';
import {BUBBLE, bubbleSize} from './metrics.js';
import {animate, loadEngine, themeTokens, timed, LINEAR} from './motion.js';

const SHELF = 'zorin-taskbar@zorinos.com';
const EXTENSION_ENABLED = 1; // ExtensionState.ACTIVE
const TABLET_CLASS = 'm3e-tablet';
const OPEN_SCALE = 0.88;
const CLOSE_SCALE = 0.94;

export class Launcher extends EventEmitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._model = new AppModel();
        this._panels = new Map();
        this._state = 'closed';        // closed | opening | open | closing
        this._mode = 'bubble';
        this._anchor = null;
        this._modal = null;
        this.fullscreenByDefault = false;
        this.timings = {};
        this._dirty = true;
        this._root = new St.Widget({name: 'm3eLauncher', reactive: true, visible: false});
        this._root.connect('button-press-event', (_a, event) => this._onRootPress(event));
        this._root.connect('touch-event', (_a, event) =>
            event.type() === Clutter.EventType.TOUCH_BEGIN ? this._onRootPress(event) : Clutter.EVENT_PROPAGATE);
        this._root.connect('key-press-event', (_a, event) =>
            event.get_key_symbol() === Clutter.KEY_Escape ? (this.close(), Clutter.EVENT_STOP) : Clutter.EVENT_PROPAGATE);
        Main.uiGroup.add_child(this._root);
        // Tablet mode (m3e-layout's hotseat marks the UI group with this class): the launcher opens full screen.
        Main.layoutManager.uiGroup.connectObject('notify::style-class', () => this._syncTablet(), this);
        this._syncTablet();
        this._unwatch = this._model.watch(() => this._invalidate());
        // Tiles are made with the folder geometry of m3e-motion once it is loaded: rebuilt then.
        loadEngine().then(() => this._invalidate()).catch(e => console.warn(`m3e-launcher: ${e.message}`));
        // Prebuilt once the session is idle, so the first open does not pay for the tiles.
        this._warmId = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._warmId = 0;
            this._panel('bubble');
            return GLib.SOURCE_REMOVE;
        });
    }

    // fullscreenByDefault follows the tablet state; an open bubble is not morphed, the next open uses the new mode.
    _syncTablet() {
        this.fullscreenByDefault = Main.layoutManager.uiGroup.has_style_class_name(TABLET_CLASS);
        if (this.isOpen && (this.fullscreenByDefault ? 'fullscreen' : 'bubble') !== this._mode)
            this.close();
    }

    destroy() {
        Main.layoutManager.uiGroup.disconnectObject(this);
        if (this._warmId)
            GLib.source_remove(this._warmId);
        this._cancelRebuild();
        this._release();
        this._unwatch();
        this._root.destroy();
        this._panels.clear();
        this._anchor = null;
    }

    get isOpen() {
        return this._state === 'open' || this._state === 'opening';
    }

    get mode() {
        return this._mode;
    }

    // The launcher button of the shelf: the bubble opens at it, the Super key too.
    registerAnchor(actor) {
        if (this._anchor === actor)
            return;
        this._anchor?.disconnectObject(this);
        this._anchor = actor;
        actor?.connectObject('destroy', () => { this._anchor = null; }, this);
    }

    shelfActive() {
        return Main.extensionManager.lookup(SHELF)?.state === EXTENSION_ENABLED;
    }

    // Super key: true when the launcher took it (ChromeOS layout), false to leave it to the Shell's grid.
    superKey() {
        if (!this._settings.get_boolean('super-key') || !this.shelfActive())
            return false;
        this.toggle({source: this._anchor});
        return true;
    }

    toggle(options = {}) {
        if (this.isOpen)
            this.close();
        else
            this.open(options);
    }

    // open({fullscreen, source, monitor, modal}): fullscreen defaults to `fullscreenByDefault` (tablet mode sets it),
    // source = actor the bubble grows from (default: the registered anchor), monitor = index (default: the anchor's,
    // else the primary), modal = false leaves the pointer and keyboard to the rest of the shell.
    open({fullscreen = this.fullscreenByDefault, source = this._anchor, monitor = null, modal = true} = {}) {
        if (this.isOpen && this._state === 'open' && (fullscreen ? 'fullscreen' : 'bubble') === this._mode)
            return;
        const t0 = GLib.get_monotonic_time();
        if (this._state !== 'closed')
            this._finishNow();
        Main.overview.hide();
        this._mode = fullscreen ? 'fullscreen' : 'bubble';
        const panel = this._panel(this._mode);
        this._current = panel;
        for (const p of this._panels.values())
            p.visible = p === panel;
        if (this._dirty)
            this._rebuildAll();
        const index = monitor ?? (source ? Main.layoutManager.findIndexForActor(source) : Main.layoutManager.primaryIndex);
        this._place(panel, Main.layoutManager.monitors[index] ?? Main.layoutManager.primaryMonitor,
            Main.layoutManager.getWorkAreaForMonitor(Math.max(index, 0)), source);
        panel.reset();
        panel.visible = true;
        this._root.show();
        if (modal)
            this._grab(panel);
        panel.focusSearch();
        this._connectClosers();
        this._state = 'opening';
        panel.opacity = 0;
        panel.set_scale(fullscreen ? CLOSE_SCALE : OPEN_SCALE, fullscreen ? CLOSE_SCALE : OPEN_SCALE);
        const fin = () => { if (this._state === 'opening') this._state = 'open'; };
        const chromium = !fullscreen && this._chromiumMotion();
        if (chromium) {
            // Chromium's bubble opening (AppListBubbleView::StartShowAnimation, bottom shelf): the bubble grows from 75 % of its
            // height, its bottom edge 8 px under its place, to its place; the apps grid slides up from 20 px under its place.
            const t = chromium;
            panel.set_pivot_point(0.5, 1);
            panel.set({opacity: 0, scale_x: 1, scale_y: t.animationHeight, translation_y: t.animationOffset});
            panel.slideGrid(t.gridSlideOffset);
            const box = timed(t.openCurve, t.openDuration);
            animate(panel, {opacity: 255, scale_y: 1, translation_y: 0},
                {spring: {opacity: timed(LINEAR, t.openDuration), scale_y: box, translation_y: box}, reduced: 'entree', fin});
            animate(panel.gridActor, {translation_y: 0}, {spring: timed(t.openCurve, t.gridSlideDuration)});
        } else {
            animate(panel, {opacity: 255, scale_x: 1, scale_y: 1}, {spring: 'Default', reduced: 'entree', fin});
        }
        const id = global.stage.connect('after-paint', () => {
            global.stage.disconnect(id);
            this.timings.openMs = (GLib.get_monotonic_time() - t0) / 1000;
        });
        this.emit('open-state-changed', true);
    }

    close() {
        if (this._state === 'closed' || this._state === 'closing')
            return;
        const panel = this._current;
        this._state = 'closing';
        const chromium = this._mode === 'bubble' && this._chromiumMotion();
        // The folder's panel is not the launcher's child: it does not fade with it by itself, so it fades out with the same motion.
        panel.fadeFolderOut(chromium ? timed(LINEAR, chromium.closeDuration) : 'Fast');
        this._release();
        this._disconnectClosers();
        const done = () => {
            if (this._state !== 'closing')
                return;
            this._state = 'closed';
            panel.closeFolder({now: true});
            this._root.hide();
            panel.opacity = 255;
            panel.set_scale(1, 1);
            panel.translation_y = 0;
            panel.slideGrid(0);
        };
        if (chromium) {
            // AppListBubbleView::StartHideAnimation: back to 75 % of its height, its bottom 8 px lower, 100 ms, the opacity linear.
            const t = chromium;
            const box = timed(t.closeCurve, t.closeDuration);
            animate(panel, {opacity: 0, scale_y: t.animationHeight, translation_y: t.animationOffset},
                {spring: {opacity: timed(LINEAR, t.closeDuration), scale_y: box, translation_y: box}, reduced: 'sortie', fin: done});
        } else {
            animate(panel, {opacity: 0, scale_x: CLOSE_SCALE, scale_y: CLOSE_SCALE}, {spring: 'Fast', reduced: 'sortie', fin: done});
        }
        this.emit('open-state-changed', false);
    }

    // The bubble's motion of Chromium's (component.launcher.*: open-duration, open-curve, close-duration, close-curve,
    // animation-height, animation-offset, grid-slide-*), from the theme's tokens; null without the M3E engine, which carries them.
    _chromiumMotion() {
        const l = themeTokens()?.component?.launcher;
        return l ? {openDuration: l.openDuration, openCurve: l.openCurve, closeDuration: l.closeDuration, closeCurve: l.closeCurve,
            animationHeight: l.animationHeight, animationOffset: l.animationOffset, gridSlideOffset: l.gridSlideOffset,
            gridSlideDuration: l.gridSlideDuration} : null;
    }

    // --- internals --------------------------------------------------------------------------------------------------

    _panel(mode) {
        let panel = this._panels.get(mode);
        if (!panel) {
            panel = new LauncherPanel(this._model, this._settings, mode);
            panel.connect('close-request', () => this.close());
            panel.connect('launched', () => this.close());
            panel.visible = false;
            this._root.add_child(panel);
            this._panels.set(mode, panel);
            this._dirty = true;
        }
        if (this._dirty && this._state === 'closed' && !this._rebuildId)
            this._scheduleRebuild();
        return panel;
    }

    _invalidate() {
        this._dirty = true;
        if (this._state === 'closed')
            this._scheduleRebuild();
    }

    _scheduleRebuild() {
        this._rebuildId ??= GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._rebuildId = 0;
            if (this._state === 'closed')
                this._rebuildAll();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelRebuild() {
        if (this._rebuildId)
            GLib.source_remove(this._rebuildId);
        this._rebuildId = 0;
    }

    _rebuildAll() {
        this._dirty = false;
        for (const panel of this._panels.values())
            panel.rebuild();
    }

    _place(panel, monitor, work, source) {
        this._root.set_position(monitor.x, monitor.y);
        this._root.set_size(monitor.width, monitor.height);
        const local = r => ({x: r.x - monitor.x, y: r.y - monitor.y, width: r.width, height: r.height});
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        let rect, pivot = {x: 0.5, y: 0.5};
        if (this._mode === 'fullscreen') {
            rect = local(work);
            panel.add_style_class_name('m3e-launcher-fullscreen');
            panel.remove_style_class_name('m3e-launcher-bubble');
            panel.entry.set({x_expand: false, x_align: Clutter.ActorAlign.CENTER});
            panel.setWidth(rect.width);
        } else {
            const shelf = monitor.height - work.height;
            const size = bubbleSize(work, shelf);
            let src = null;
            if (source) {
                const [sx, sy] = source.get_transformed_position();
                src = {x: sx - monitor.x, y: sy - monitor.y, width: source.width, height: source.height};
            }
            ({rect, pivot} = bubbleRect({work: local(work), source: src, margin: BUBBLE.margin, rtl, ...size}));
            panel.add_style_class_name('m3e-launcher-bubble');
            panel.remove_style_class_name('m3e-launcher-fullscreen');
            panel.entry.set({x_expand: true, x_align: Clutter.ActorAlign.FILL});
            panel.setWidth(rect.width);
        }
        panel.set_position(rect.x, rect.y);
        panel.set_size(rect.width, rect.height);
        panel.set_pivot_point(pivot.x, pivot.y);
    }

    _grab(panel) {
        this._modal = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
        if (!this._modal) {
            console.warn('m3e-launcher: modal grab refused, the launcher stays non-modal');
            return;
        }
        this._root.grab_key_focus();
    }

    _release() {
        if (this._modal) {
            Main.popModal(this._modal);
            this._modal = null;
        }
    }

    _finishNow() {
        this._current?.closeFolder({now: true});
        this._release();
        this._disconnectClosers();
        this._root.hide();
        this._state = 'closed';
    }

    _onRootPress(event) {
        const target = global.stage.get_event_actor(event);
        if (target === this._root)
            this.close();
        return Clutter.EVENT_PROPAGATE;
    }

    // Anything that puts something else in front of the launcher closes it.
    _connectClosers() {
        Main.overview.connectObject('showing', () => this.close(), this);
        Main.sessionMode.connectObject('updated', () => this.close(), this);
        global.display.connectObject('notify::focus-window', () => {
            if (global.display.focus_window)
                this.close();
        }, 'in-fullscreen-changed', () => this.close(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.close(), this);
        Shell.AppSystem.get_default().connectObject('app-state-changed', (_s, app) => {
            if (app.state === Shell.AppState.STARTING)
                this.close();
        }, this);
    }

    _disconnectClosers() {
        for (const o of [Main.overview, Main.sessionMode, global.display, Main.layoutManager, Shell.AppSystem.get_default()])
            o.disconnectObject(this);
    }
}
