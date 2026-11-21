// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// m3e-motion's screen hold over D-Bus (theme.js, local.ardoise.M3eTheme): Hold() takes one capture of every monitor
// and shows it above the session; the change is applied under it; ReleaseHold(token) lets the capture fade once the
// windows repainted. Same protocol as tablet-mode's switch (transition.js).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

const MOTION = 'm3e-motion@ardoise.local';
const NAME = 'org.gnome.Shell';
const PATH = '/local/ardoise/M3eTheme';
const IFACE = 'local.ardoise.M3eTheme';
const LIMIT_MS = 1000;

export const holdAvailable = () => Main.extensionManager.lookup(MOTION)?.state === ExtensionState.ACTIVE &&
    !Main.sessionMode.isLocked;

// Resolves to a token, or null when the hold is unavailable (m3e-motion absent, lock screen, timeout): the caller
// then applies its change without a capture.
export function hold() {
    if (!holdAvailable())
        return Promise.resolve(null);
    return new Promise(resolve => {
        Gio.DBus.session.call(NAME, PATH, IFACE, 'Hold', null, new GLib.VariantType('(u)'),
            Gio.DBusCallFlags.NO_AUTO_START, LIMIT_MS, null, (connection, res) => {
                try {
                    resolve(connection.call_finish(res).deepUnpack()[0]);
                } catch (e) {
                    console.warn(`m3e-layout: no screen hold (${e.message}), switching without a capture`);
                    resolve(null);
                }
            });
    });
}

export function release(token) {
    if (token === null)
        return;
    Gio.DBus.session.call(NAME, PATH, IFACE, 'ReleaseHold', new GLib.Variant('(u)', [token]), null,
        Gio.DBusCallFlags.NO_AUTO_START, LIMIT_MS, null, (connection, res) => {
            try {
                connection.call_finish(res);
            } catch (e) {
                console.warn(`m3e-layout: screen hold ${token} not released (${e.message}), m3e-motion ends it at its limit`);
            }
        });
}
