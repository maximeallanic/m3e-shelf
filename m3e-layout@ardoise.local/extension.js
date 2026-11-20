// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Layout switch: one key (org.gnome.shell.extensions.m3e-layout layout) selects the desktop layout.
//   pixel    : top bar + Dash to Dock (default; this extension then changes nothing: the dock is left as the session has it)
//   chromeos : Zorin Taskbar shelf (bottom panel, launcher at the left, centred apps, status area at the right)
// Switching goes through the extension manager, so the state survives a session restart in `enabled-extensions` and
// each extension runs its own disable() (Dash to Dock gives the top bar back, Zorin Taskbar restores the stock panel).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {CHROMEOS} from './presets.js';

const DOCK = 'dash-to-dock@micxgx.gmail.com';
const SHELF = 'zorin-taskbar@zorinos.com';
const SHELF_SCHEMA = 'org.gnome.shell.extensions.zorin-taskbar';

export default class LayoutSwitch extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._changed = this._settings.connect('changed::layout', () => this._apply());
        // After startup: the extension manager has loaded the others by then.
        this._startup = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._startup = 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._startup)
            GLib.source_remove(this._startup);
        this._startup = 0;
        this._settings?.disconnect(this._changed);
        this._settings = null;
        // Disabling this extension leaves the layout as it is; the user's `layout` key stays authoritative at next enable.
    }

    _apply() {
        const layout = this._settings.get_string('layout');
        const manager = Main.extensionManager;
        if (layout === 'chromeos') {
            if (!manager.lookup(SHELF)) {
                console.warn(`m3e-layout: ${SHELF} is not installed, keeping the current layout`);
                return;
            }
            this._applyPreset();
            manager.disableExtension(DOCK);
            manager.enableExtension(SHELF);
        } else {
            manager.disableExtension(SHELF);
            if (manager.lookup(DOCK))
                manager.enableExtension(DOCK);
        }
    }

    // Writes the preset into Zorin Taskbar's own schema (from its extension folder: the host may ship no copy).
    _applyPreset() {
        const ext = Main.extensionManager.lookup(SHELF);
        const source = Gio.SettingsSchemaSource.new_from_directory(`${ext.path}/schemas`,
            Gio.SettingsSchemaSource.get_default(), false);
        const schema = source.lookup(SHELF_SCHEMA, false);
        if (!schema)
            throw new Error(`${SHELF_SCHEMA} missing from ${ext.path}/schemas`);
        const settings = new Gio.Settings({settings_schema: schema});
        settings.delay();
        for (const [key, [type, value]] of Object.entries(CHROMEOS)) {
            if (!schema.has_key(key)) {
                console.warn(`m3e-layout: key ${key} missing from the taskbar schema, skipped`);
                continue;
            }
            settings.set_value(key, new GLib.Variant(type, value));
        }
        settings.apply();
    }
}

