// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Tablet mode on the ChromeOS layout: the shelf becomes the "hotseat" (ChromeOS's tablet shelf).
//   - taller shelf, bigger centred icons, launcher button gone (hotseatPreset.js, written into Zorin Taskbar's schema);
//   - shown on the home screen (overview, empty desktop), hidden over an app, pulled up by a swipe from the bottom
//     edge (hotseatGestures.js, on TouchUp's navigation bar) and moved by M3E springs (hotseatReveal.js);
//   - the change is a FLIP (hotseatMorph.js): the shelf morphs into the hotseat and back, no jump, under the screen
//     hold tablet-mode's own transition takes (its capture is clipped above the shelf's band).
// Tablet mode is read from the `m3e-tablet` style class tablet-mode puts on uiGroup (the marker the theme's own CSS
// hangs off); its change handler runs inside tablet-mode's apply(), before the shelf is laid out again, which is where
// the "before" of the morph is taken. The uiGroup also carries `m3e-hotseat` while the hotseat is on (hook for the shelf
// stylesheet); on the home screen the bar also carries `m3e-hotseat-home` (hotseatHome.js): no background there.
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {HotseatGestures} from './hotseatGestures.js';
import {Morph} from './hotseatMorph.js';
import {SpringReveal} from './hotseatReveal.js';
import {HomeState} from './hotseatHome.js';
import {hotseatPreset, restoreEntries, snapshotOf} from './hotseatPreset.js';

const TABLET_CLASS = 'm3e-tablet';
const HOTSEAT_CLASS = 'm3e-hotseat';

export class Hotseat {
    // `shelf`: {settings: Gio.Settings of Zorin Taskbar, saved: Gio.Settings of m3e-layout (key hotseat-saved)}.
    constructor(shelf) {
        this._shelf = shelf;
        this._morph = new Morph();
        this._reveal = null;
        this._gestures = null;
        this._home = new HomeState();
        this._on = false;
        this._frame = 0;
        const group = Main.layoutManager.uiGroup;
        this._classId = group.connect('notify::style-class', () => this._sync());
        this._panelsId = 0;
        if (global.zorinTaskbar?.panels?.length)
            this._start();
        else if (global.zorinTaskbar)
            this._panelsId = global.zorinTaskbar.connect('panels-created', () => this._start());
    }

    destroy() {
        const group = Main.layoutManager.uiGroup;
        group.disconnect(this._classId);
        if (this._panelsId)
            global.zorinTaskbar?.disconnect(this._panelsId);
        this._cancelFrame();
        this._morph.destroy();
        this._gestures?.destroy();
        this._reveal?.destroy();
        this._gestures = this._reveal = null;
        if (this._on)
            this._write(this._restoreSet());
        this._home.destroy();
        group.remove_style_class_name(HOTSEAT_CLASS);
        this._on = false;
    }

    _panels() {
        return global.zorinTaskbar?.panels ?? [];
    }

    _primary() {
        return this._panels().find(p => p.isPrimary) ?? this._panels()[0] ?? null;
    }

    _tablet() {
        return Main.layoutManager.uiGroup.has_style_class_name(TABLET_CLASS);
    }

    // The shelf's panels exist: springs for its reveal, gestures, and the state tablet mode is already in.
    _start() {
        if (this._panelsId) {
            global.zorinTaskbar.disconnect(this._panelsId);
            this._panelsId = 0;
        }
        const panels = this._panels();
        if (!panels.length)
            return;
        this._reveal = new SpringReveal(panels.map(p => p.intellihide));
        this._gestures = new HotseatGestures(() => this._primary());
        // Back from a crash or a session restart inside tablet mode: the keys were left as the hotseat set them.
        this._on = this._saved() !== null;
        this._home.set(this._on);
        this._sync({animated: false});
    }

    _saved() {
        const text = this._shelf.saved.get_string('hotseat-saved');
        return text ? JSON.parse(text) : null;
    }

    _read(key) {
        const s = this._shelf.settings;
        const value = s.get_value(key);
        return [value.get_type_string(), value.deepUnpack()];
    }

    _write(entries) {
        const s = this._shelf.settings;
        s.delay();
        for (const [key, [type, value]] of entries)
            s.set_value(key, new GLib.Variant(type, value));
        s.apply();
    }

    _restoreSet() {
        const saved = this._saved();
        this._shelf.saved.set_string('hotseat-saved', '');
        const preset = hotseatPreset(k => this._read(k)[1], 0);
        return restoreEntries(saved, preset);
    }

    _sync({animated = true} = {}) {
        const want = this._tablet();
        if (!this._reveal || want === this._on)
            return;
        const dtp = this._primary();
        this._cancelFrame();
        const before = animated && dtp ? this._morph.snapshot(dtp) : null;
        if (want)
            this._enter();
        else
            this._leave();
        if (before)
            this._afterLayout(before);
    }

    _enter() {
        const preset = hotseatPreset(k => this._read(k)[1], Main.layoutManager.primaryIndex);
        this._shelf.saved.set_string('hotseat-saved', JSON.stringify(snapshotOf(preset, k => this._read(k))));
        this._on = true;
        this._write(Object.entries(preset));
        Main.layoutManager.uiGroup.add_style_class_name(HOTSEAT_CLASS);
        this._home.set(true);
    }

    _leave() {
        this._on = false;
        this._write(this._restoreSet());
        Main.layoutManager.uiGroup.remove_style_class_name(HOTSEAT_CLASS);
        this._home.set(false);
    }

    // The first frame laid out after the change, before it is painted.
    _afterLayout(before) {
        const stage = global.stage;
        this._frame = stage.connect('prepare-frame', () => {
            this._pending = null;
            this._cancelFrame();
            this._morph.commit(before);
        });
        this._pending = before;
        // The settings changed nothing visible (nothing to lay out): the morph has nothing to play.
        this._frameTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            this._frameTimer = 0;
            this._cancelFrame();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A snapshot that never reached its first frame (a new change came, nothing was laid out, the extension ends) is
    // discarded: its clones of the shelf's icons must not stay on the stage.
    _cancelFrame() {
        this._morph.discard(this._pending);
        this._pending = null;
        if (this._frame)
            global.stage.disconnect(this._frame);
        this._frame = 0;
        if (this._frameTimer)
            GLib.source_remove(this._frameTimer);
        this._frameTimer = 0;
    }
}
