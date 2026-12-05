// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// M3E launcher: a ChromeOS-style app launcher for the M3E desktop (bubble above the shelf's launcher button in the
// clamshell layout, full screen in tablet mode) built on the Shell's own app system, folders and search providers.
//
// Public API (the instance of this class is Main.extensionManager.lookup('m3e-launcher@ardoise.local').stateObj):
//   open({fullscreen, source, monitor, modal}), close(), toggle(options), isOpen, mode ('bubble' | 'fullscreen'),
//   fullscreenByDefault (set it true in tablet mode), registerAnchor(actor), superKey() -> bool,
//   signal 'open-state-changed' (boolean). Documented in M3E.md.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Launcher} from './launcher.js';
import {stopHaptic} from './motion.js';

export default class M3eLauncher extends Extension {
    enable() {
        this._launcher = new Launcher(this.getSettings());
    }

    disable() {
        this._launcher?.destroy();
        this._launcher = null;
        stopHaptic();
    }

    get launcher() {
        return this._launcher;
    }

    open(options) {
        this._launcher?.open(options);
    }

    close() {
        this._launcher?.close();
    }

    toggle(options) {
        this._launcher?.toggle(options);
    }

    get isOpen() {
        return this._launcher?.isOpen ?? false;
    }

    get fullscreenByDefault() {
        return this._launcher?.fullscreenByDefault ?? false;
    }

    set fullscreenByDefault(value) {
        if (this._launcher)
            this._launcher.fullscreenByDefault = value;
    }

    registerAnchor(actor) {
        this._launcher?.registerAnchor(actor);
    }

    superKey() {
        return this._launcher?.superKey() ?? false;
    }

    connect(...args) {
        return this._launcher?.connect(...args);
    }

    disconnect(id) {
        this._launcher?.disconnect(id);
    }
}
