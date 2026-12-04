// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The hotseat's "home" state: ChromeOS's tablet shelf has no background of its own over the home screen (the overview,
// or an empty desktop), only over an application. While the hotseat is on, the bar (Main.panel, which the shelf holds)
// carries HOME_CLASS on an empty desktop; m3e-motion's background layer mirrors the bar's classes and the theme sheet
// (15-shelf.css, `#m3e-panel-background.m3e-hotseat-home`) makes its tint, and the blur that reads it, transparent.
// The overview is not part of this state: it takes the layer's background away with its own progress (m3e-motion,
// panel-background.js fade), along the transition, reversibly under a finger. A class flipped when the overview starts
// would fade the tint on a clock of its own (the layer's 250 ms transition) on top of that, and drop the shelf's shadow
// at once (bench hotseat-swipe-overview). No window title or app name is read: only whether a normal window is shown.
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {isHome} from './flipLogic.js';

export const HOME_CLASS = 'm3e-hotseat-home';

export class HomeState {
    constructor() {
        this._on = false;
        this._workspace = null;
        const wm = global.workspace_manager;
        this._ids = [
            [wm, wm.connect('active-workspace-changed', () => this._watchWorkspace())],
        ];
        this._winIds = [];
        this._watchWorkspace();
    }

    destroy() {
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        this._unwatch();
        this.set(false);
    }

    // Turns the state on or off with the hotseat.
    set(on) {
        this._on = on;
        this._update();
    }

    _watchWorkspace() {
        this._unwatch();
        this._workspace = global.workspace_manager.get_active_workspace();
        for (const signal of ['window-added', 'window-removed'])
            this._winIds.push(this._workspace.connect(signal, () => this._update()));
        this._focusId = global.display.connect('notify::focus-window', () => this._update());
        this._update();
    }

    _unwatch() {
        for (const id of this._winIds)
            this._workspace?.disconnect(id);
        this._winIds = [];
        if (this._focusId)
            global.display.disconnect(this._focusId);
        this._focusId = 0;
        this._workspace = null;
    }

    _update() {
        const windows = (this._workspace?.list_windows() ?? []).map(w => ({
            normal: w.get_window_type() === Meta.WindowType.NORMAL, minimized: w.minimized}));
        const home = this._on && isHome({windows});
        if (home)
            Main.panel.add_style_class_name(HOME_CLASS);
        else
            Main.panel.remove_style_class_name(HOME_CLASS);
    }
}
