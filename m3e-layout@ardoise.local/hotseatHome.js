// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The hotseat's "home" state: ChromeOS's tablet shelf has no background of its own over the home screen (the overview,
// or an empty desktop), only over an application. While the hotseat is on, the bar (Main.panel, which the shelf holds)
// carries HOME_CLASS in that state; m3e-motion's background layer mirrors the bar's classes and the theme sheet
// (15-shelf.css, `#m3e-panel-background.m3e-hotseat-home`) makes its tint, and the blur that reads it, transparent.
// The overview already fades the layer with its progress (m3e-motion); this covers the empty desktop and does not
// depend on it. No window title or app name is read: only whether a normal window is shown.
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {isHome} from './flipLogic.js';

export const HOME_CLASS = 'm3e-hotseat-home';

export class HomeState {
    constructor() {
        this._on = false;
        this._workspace = null;
        this._overviewOn = Main.overview.visible;   // Overview.visible stays true until the hide is over: 'hiding' ends it
        const wm = global.workspace_manager;
        this._ids = [
            [Main.overview, Main.overview.connect('showing', () => this._overview(true))],
            [Main.overview, Main.overview.connect('hiding', () => this._overview(false))],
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

    _overview(on) {
        this._overviewOn = on;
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
        const home = this._on && isHome({overviewVisible: this._overviewOn, windows});
        if (home)
            Main.panel.add_style_class_name(HOME_CLASS);
        else
            Main.panel.remove_style_class_name(HOME_CLASS);
    }
}
