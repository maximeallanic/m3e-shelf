// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Layout switch: one key (org.gnome.shell.extensions.m3e-layout layout) selects the desktop layout.
//   pixel    : top bar + Dash to Dock (default; this extension then changes nothing: the dock is left as the session has it)
//   chromeos : Zorin Taskbar shelf (bottom panel, launcher at the left, centred apps, status area at the right), the
//              banners at the bottom right above it (bannerPlacement.js), the shelf's background states (shelfBackground.js),
//              one status button and one bubble for the calendar, the notifications and the quick settings (statusBubble.js)
// Switching goes through the extension manager, so the state survives a session restart in `enabled-extensions` and
// each extension runs its own disable() (Dash to Dock gives the top bar back, Zorin Taskbar restores the stock panel).
// The switch is played under m3e-motion's screen hold (one capture of the old layout that fades over the new one: the
// top bar and the shelf never pop), and on the ChromeOS layout tablet mode turns the shelf into the hotseat (hotseat.js).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {CHROMEOS} from './presets.js';
import {BannerPlacement} from './bannerPlacement.js';
import {Hotseat} from './hotseat.js';
import {centreInk} from './inkCentre.js';
import {NotificationStatus} from './notificationStatus.js';
import {PenMenu} from './penMenu.js';
import {ShelfBackground} from './shelfBackground.js';
import {StatusBubble} from './statusBubble.js';
import {SPRING, animationsOn, animer, proprieteVirtuelle, retirerPropriete} from './motion.js';
import {Lifetime} from './lifetime.js';
import {hold, release} from './screenHold.js';
import {frames, isActive, isOff, until} from './settle.js';

const DOCK = 'dash-to-dock@micxgx.gmail.com';
const SHELF = 'zorin-taskbar@zorinos.com';
const SHELF_SCHEMA = 'org.gnome.shell.extensions.zorin-taskbar';
const SETTLE_LIMIT_MS = 1500;   // the capture is held at most this long for the new layout to appear (m3e-motion ends it anyway)
const SETTLE_FRAMES = 3;
// On uiGroup while the shelf layout is applied: tablet-mode's switch then leaves the bar to the hotseat's morph.
export const CHROMEOS_CLASS = 'm3e-layout-chromeos';

export default class LayoutSwitch extends Extension {
    // The engine the taskbar fork draws its running indicator's movement with (src/m3eMotion.js reads it): the layout's own
    // springs, so that nothing the shelf draws has a curve of its own. `centreInk` puts the ink of a label's text, not its line box,
    // in the middle of the label (the count badge of an app icon, drawn by the taskbar fork, is a disc like the status pill's counter).
    get motion() {
        return {animer, proprieteVirtuelle, retirerPropriete, animationsOn, SPRING, centreInk};
    }

    enable() {
        this._settings = this.getSettings();
        this._lifetime = new Lifetime();
        const lifetime = this._lifetime;
        this._changed = this._settings.connect('changed::layout', () => this._switch().catch(e => logError(e, 'm3e-layout')));
        // After startup: the extension manager has loaded the others by then.
        this._startup = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._startup = 0;
            this._startupLayout(lifetime).catch(e => logError(e, 'm3e-layout'));
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        this._lifetime?.end();
        this._lifetime = null;
        if (this._startup)
            GLib.source_remove(this._startup);
        this._startup = 0;
        this._settings?.disconnect(this._changed);
        this._switching = null;
        this._dropHotseat();
        this._settings = null;
        // Disabling this extension leaves the layout as it is; the user's `layout` key stays authoritative at next enable.
    }

    // The shelf is running: enabled by the extension manager, its panels created.
    _shelfReady() {
        return until(() => isActive(SHELF) && Boolean(global.zorinTaskbar?.panels?.length), SETTLE_LIMIT_MS);
    }

    // The change of layout, under the screen hold: the capture of the old layout stays until the new one is laid out.
    async _switch() {
        const run = this._switching = {};
        const lifetime = this._lifetime;
        const chromeos = this._settings.get_string('layout') === 'chromeos';
        if (!chromeos)
            this._dropHotseat();   // before the shelf goes: it restores the shelf's keys it changed
        const token = animationsOn() ? await hold() : null;
        if (this._switching !== run) {
            release(token);
            return;
        }
        this._apply();
        if (chromeos && Main.extensionManager.lookup(SHELF)) {
            await this._shelfReady();
            // A disable() or a newer switch during the wait: nothing of this run may be created (its hold is released below).
            if (lifetime.alive && this._switching === run)
                this._start();
        } else if (token !== null) {
            await until(() => isActive(DOCK) && isOff(SHELF), SETTLE_LIMIT_MS);
        }
        if (token !== null) {
            await frames(SETTLE_FRAMES);
            release(token);
        }
    }

    async _startupLayout(lifetime) {
        this._apply();
        if (this._settings.get_string('layout') === 'chromeos' && Main.extensionManager.lookup(SHELF)) {
            await this._shelfReady();
            if (lifetime.alive)
                this._start();
        }
    }

    // What lives only on the ChromeOS layout: the hotseat, the banners at the bottom right, the shelf's background states, the
    // one status bubble.
    _start() {
        this._hotseat ??= new Hotseat({settings: this._shelfSettings(), saved: this._settings});
        this._banners ??= new BannerPlacement(this._settings);
        this._background ??= new ShelfBackground();
        this._bubble ??= new StatusBubble({_: s => this.gettext(s)});
        this._pen ??= new PenMenu({settings: this._settings, t: {_: s => this.gettext(s)}});
        this._status ??= new NotificationStatus({_: s => this.gettext(s), ngettext: (a, b, n) => this.ngettext(a, b, n)});
    }

    _dropHotseat() {
        this._pen?.destroy();
        this._pen = null;
        this._status?.destroy();
        this._status = null;
        this._bubble?.destroy();
        this._bubble = null;
        this._banners?.destroy();
        this._banners = null;
        this._background?.destroy();
        this._background = null;
        this._hotseat?.destroy();
        this._hotseat = null;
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
            Main.layoutManager.uiGroup.add_style_class_name(CHROMEOS_CLASS);
            manager.disableExtension(DOCK);
            manager.enableExtension(SHELF);
        } else {
            Main.layoutManager.uiGroup.remove_style_class_name(CHROMEOS_CLASS);
            manager.disableExtension(SHELF);
            if (manager.lookup(DOCK))
                manager.enableExtension(DOCK);
        }
    }

    // Writes the preset into Zorin Taskbar's own schema (from its extension folder: the host may ship no copy).
    _shelfSettings() {
        const ext = Main.extensionManager.lookup(SHELF);
        const source = Gio.SettingsSchemaSource.new_from_directory(`${ext.path}/schemas`,
            Gio.SettingsSchemaSource.get_default(), false);
        const schema = source.lookup(SHELF_SCHEMA, false);
        if (!schema)
            throw new Error(`${SHELF_SCHEMA} missing from ${ext.path}/schemas`);
        return new Gio.Settings({settings_schema: schema});
    }

    _applyPreset() {
        const ext = Main.extensionManager.lookup(SHELF);
        const settings = this._shelfSettings();
        const schema = settings.settings_schema;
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

