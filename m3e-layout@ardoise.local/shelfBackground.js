// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The shelf's background states (ShelfWidget::UpdateBackground, ash/shelf/shelf_widget.cc:488-498): rounded top corners
// (shelf size / 2) while no window covers the shelf, square corners when a window is maximized or fullscreen. The bar
// (Main.panel, which the shelf holds) carries MAXIMIZED_CLASS in the second state; m3e-motion's background layer mirrors
// the bar's classes and the theme sheet (15-shelf.css) draws the corners from them. The taskbar's own container
// (.zorintaskbarPanel) paints a translucent background of its own under the bar: it carries the class too, or its square
// corners would show behind the rounded ones. No window title or app name is read:
// only geometry flags of the windows of the active workspace on the shelf's monitor (the primary).
// The background is also opaque in that state (15-shelf.css): translucent (blurred) only while no window covers the shelf; ChromeOS
// paints it opaque under a maximized, fullscreen or snapped window.
// Edges: a corner of the shelf is round only when neither of its sides lies on a screen edge, so the bar also carries
// EDGE_CLASSES for the left and right monitor edges its box reaches (a full-width shelf: both, square everywhere).
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {coversShelf, isSnapped, touchedEdges} from './maximizedLogic.js';

export const MAXIMIZED_CLASS = 'm3e-shelf-maximized';
export const EDGE_CLASSES = {left: 'm3e-shelf-edge-left', right: 'm3e-shelf-edge-right'};   // the shelf's box reaches that screen edge

export class ShelfBackground {
    constructor() {
        this._workspace = null;
        this._winIds = [];
        this._windowIds = new Map();
        const wm = global.workspace_manager;
        const display = global.display;
        this._ids = [
            [wm, wm.connect('active-workspace-changed', () => this._watchWorkspace())],
            [display, display.connect('notify::focus-window', () => this._update())],
            [display, display.connect('in-fullscreen-changed', () => this._update())],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._update())],
            [Main.panel, Main.panel.connect('notify::allocation', () => this._edges())],
        ];
        this._watchWorkspace();
    }

    destroy() {
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        this._unwatch();
        this._set(false);
        this._setEdges({left: false, right: false});
    }

    // The bar and the taskbar's containers.
    _set(on) {
        for (const actor of [Main.panel, ...(global.zorinTaskbar?.panels ?? [])]) {
            if (on)
                actor.add_style_class_name(MAXIMIZED_CLASS);
            else
                actor.remove_style_class_name(MAXIMIZED_CLASS);
        }
    }

    _setEdges(edges) {
        for (const actor of [Main.panel, ...(global.zorinTaskbar?.panels ?? [])])
            for (const side of ['left', 'right']) {
                if (edges[side])
                    actor.add_style_class_name(EDGE_CLASSES[side]);
                else
                    actor.remove_style_class_name(EDGE_CLASSES[side]);
            }
    }

    // The bar's box against the primary monitor's.
    _edges() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || !Main.panel.mapped)
            return;
        const [x] = Main.panel.get_transformed_position();
        const [width] = Main.panel.get_transformed_size();
        this._setEdges(touchedEdges({x, width}, monitor));
    }

    _watchWorkspace() {
        this._unwatch();
        this._workspace = global.workspace_manager.get_active_workspace();
        for (const signal of ['window-added', 'window-removed'])
            this._winIds.push(this._workspace.connect(signal, (_ws, window) => {
                this._trackWindow(window, signal === 'window-added');
                this._update();
            }));
        for (const window of this._workspace.list_windows())
            this._trackWindow(window, true);
        this._update();
    }

    _trackWindow(window, on) {
        if (!on) {
            for (const id of this._windowIds.get(window) ?? [])
                window.disconnect(id);
            this._windowIds.delete(window);
            return;
        }
        if (this._windowIds.has(window))
            return;
        this._windowIds.set(window, ['notify::maximized-horizontally', 'notify::maximized-vertically',
            'notify::fullscreen', 'notify::minimized', 'notify::monitor', 'size-changed', 'position-changed'].map(s => window.connect(s, () => this._update())));
    }

    _unwatch() {
        for (const id of this._winIds)
            this._workspace?.disconnect(id);
        this._winIds = [];
        for (const [window, ids] of this._windowIds)
            for (const id of ids)
                window.disconnect(id);
        this._windowIds.clear();
        this._workspace = null;
    }

    _snapped(window) {
        const frame = window.get_frame_rect();
        const area = window.get_work_area_current_monitor();
        return isSnapped(frame, area);
    }

    _update() {
        const shelfMonitor = Main.layoutManager.primaryIndex;   // the shelf is on the primary monitor only (multi-monitors is off, presets.js)
        const windows = (this._workspace?.list_windows() ?? []).map(w => ({
            normal: w.get_window_type() === Meta.WindowType.NORMAL,
            onShelfMonitor: w.get_monitor() === shelfMonitor,
            showing: w.showing_on_its_workspace(),
            minimized: w.minimized,
            fullscreen: w.is_fullscreen(),
            maximizedH: w.maximized_horizontally,
            maximizedV: w.maximized_vertically,
            snapped: this._snapped(w),
        }));
        this._set(coversShelf(windows));
        this._edges();
    }
}
