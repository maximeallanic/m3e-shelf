// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Tiles of the launcher grid. An app tile IS the Shell's AppIcon (context menu, running dot, label, long press, drag
// off: nothing duplicated), with its activation replaced so that the launch carries the event's time (the Shell
// builds the launch context from it: shell_app_launch -> shell_global_create_app_launch_context(timestamp, workspace),
// the same context as global.create_app_launch_context) and the launcher closes first. A folder tile is a circle
// previewing the folder's first four apps.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';

const PREVIEW_COUNT = 4;

export const LauncherAppIcon = GObject.registerClass({
    Signals: {'launched': {}},
}, class LauncherAppIcon extends AppDisplay.AppIcon {
    _init(app, {size, tileWidth, tileHeight}) {
        super._init(app, {isDraggable: false, popupMenuSide: St.Side.RIGHT, expandTitleOnHover: false});
        this.add_style_class_name('m3e-launcher-tile');
        this.icon.setIconSize(size);
        this.set_size(tileWidth, tileHeight);
        this.accessible_name = app.get_name();
    }

    // Overrides AppIcon.activate: the stock one animates the launch and hides the overview, neither applies here.
    activate(button) {
        const event = Clutter.get_current_event();
        const time = event?.get_time() ?? global.get_current_time();
        const modifiers = event?.get_state() ?? 0;
        const newWindow = this.app.can_open_new_window() && this.app.state === Shell.AppState.RUNNING &&
            ((modifiers & Clutter.ModifierType.CONTROL_MASK) !== 0 || button === Clutter.BUTTON_MIDDLE);
        this.emit('launched');
        if (newWindow)
            this.app.open_new_window(-1);
        else
            this.app.activate_full(-1, time);
    }
});

export const FolderTile = GObject.registerClass({
    Signals: {'opened': {}},
}, class FolderTile extends St.Button {
    _init(entry, {size, tileWidth, tileHeight}) {
        super._init({
            style_class: 'overview-tile m3e-launcher-tile app-folder',
            can_focus: true,
            reactive: true,
            button_mask: St.ButtonMask.PRIMARY | St.ButtonMask.MIDDLE,
            accessible_name: entry.name,
            width: tileWidth,
            height: tileHeight,
        });
        this.entry = entry;
        const box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true});
        const circle = new St.Widget({
            style_class: 'm3e-folder-preview',
            layout_manager: new Clutter.GridLayout({row_homogeneous: true, column_homogeneous: true}),
            x_align: Clutter.ActorAlign.CENTER,
            width: size, height: size,
        });
        const sub = Math.floor(size * 0.36);
        const rtl = circle.get_text_direction() === Clutter.TextDirection.RTL;
        entry.apps.slice(0, PREVIEW_COUNT).forEach((app, i) => {
            const bin = new St.Bin({width: sub, height: sub, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
            bin.child = app.create_icon_texture(sub);
            circle.layout_manager.attach(bin, rtl ? (i + 1) % 2 : i % 2, Math.floor(i / 2), 1, 1);
        });
        box.add_child(circle);
        this.label_actor = new St.Label({text: entry.name, style_class: 'overview-label', x_align: Clutter.ActorAlign.CENTER});
        this.label_actor.clutter_text.set({x_align: Clutter.ActorAlign.CENTER, ellipsize: Pango.EllipsizeMode.END});
        box.add_child(this.label_actor);
        this.set_child(box);
        this.connect('clicked', () => this.emit('opened'));
    }
});
