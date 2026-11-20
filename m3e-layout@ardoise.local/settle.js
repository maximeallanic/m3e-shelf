// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Waiting helpers of the layout switch: an extension reaching a state, the stage painting a number of frames.
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

// Resolves when `ready()` is true, checked on every extension state change, or after `limitMs` (false then).
export function until(ready, limitMs) {
    return new Promise(resolve => {
        if (ready()) {
            resolve(true);
            return;
        }
        let timer = 0;
        const id = Main.extensionManager.connect('extension-state-changed', () => {
            if (!ready())
                return;
            finish(true);
        });
        const finish = ok => {
            Main.extensionManager.disconnect(id);
            if (timer)
                GLib.source_remove(timer);
            resolve(ok);
        };
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, limitMs, () => {
            timer = 0;
            finish(false);
            return GLib.SOURCE_REMOVE;
        });
    });
}

export const isActive = uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE;
export const isOff = uuid => Main.extensionManager.lookup(uuid)?.state !== ExtensionState.ACTIVE;

// Resolves after `n` frames were painted (a relayout of the new layout takes a frame or two to settle).
export function frames(n) {
    return new Promise(resolve => {
        let left = n;
        const id = global.stage.connect('after-paint', () => {
            if (--left > 0)
                return;
            global.stage.disconnect(id);
            resolve();
        });
        global.stage.queue_redraw();
    });
}
