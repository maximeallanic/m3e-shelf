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

import {folderModules} from './motion.js';
import {WideBaseIcon} from './wideIcon.js';

const PREVIEW_COUNT = 4;

// A grid of `columns` homogeneous cells filled in reading order. Clutter.GridLayout does not mirror its columns in a
// right-to-left direction (the Shell's own icon grid mirrors them itself): the tiles are placed by the grid's direction,
// and again when the direction changes (a grid is made before its parent gives it the session's direction).
export function buildGrid(tiles, columns, {columnGap = 0, rowGap = 0} = {}) {
    const layout = new Clutter.GridLayout({row_homogeneous: true, column_homogeneous: true,
        orientation: Clutter.Orientation.HORIZONTAL, column_spacing: columnGap, row_spacing: rowGap});
    const grid = new St.Widget({layout_manager: layout, x_align: Clutter.ActorAlign.START,
        style_class: 'icon-grid m3e-launcher-grid'});
    let placed = null;
    const place = () => {
        const rtl = grid.get_text_direction() === Clutter.TextDirection.RTL;
        if (rtl === placed)
            return;
        placed = rtl;
        tiles.forEach((tile, i) => {
            if (tile.get_parent() === grid)
                grid.remove_child(tile);
            const column = i % columns;
            layout.attach(tile, rtl ? columns - 1 - column : column, Math.floor(i / columns), 1, 1);
        });
    };
    place();
    grid.connect('notify::text-direction', place);
    return grid;
}

export const LauncherAppIcon = GObject.registerClass({
    Signals: {'launched': {}},
}, class LauncherAppIcon extends AppDisplay.AppIcon {
    _init(app, {size, tileWidth, tileHeight}) {
        super._init(app, {isDraggable: false, popupMenuSide: St.Side.RIGHT, expandTitleOnHover: false});
        this.add_style_class_name('m3e-launcher-tile');
        // The Shell's icon is square and cuts a label wider than the icon (wideIcon.js): same widget, not square.
        const wide = new WideBaseIcon(app.get_name(), {createIcon: this._createIcon.bind(this)});
        this._iconContainer.replace_child(this.icon, wide);
        this.icon.destroy();
        this.icon = wide;
        this.label_actor = wide.label;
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
        this.icon = new WideBaseIcon(entry.name, {createIcon: iconSize => this._createPreview(iconSize)});
        this.icon.label.clutter_text.set({ellipsize: Pango.EllipsizeMode.END});
        this.label_actor = this.icon.label;
        this.set_child(this.icon);
        this.icon.setIconSize(size);
        this.connect('clicked', () => this.emit('opened'));
    }

    // The closed folder: a circle of the icon size holding the folder's first apps (same label and layout as an app's).
    _createPreview(size) {
        const circle = new St.Widget({
            style_class: 'm3e-folder-preview',
            layout_manager: new Clutter.FixedLayout(),
            width: size, height: size,
        });
        this._fillPreview(circle, this.entry.apps.slice(0, PREVIEW_COUNT), size);
        this.circle = circle;
        return circle;
    }

    // The folder's first apps in the circle, at the Pixel's places (m3e-motion folder-geometry.js previewItems, clipped by
    // the circle) so that the opening's travellers start exactly there; a plain 2 x 2 without m3e-motion.
    _fillPreview(circle, apps, size) {
        const rtl = circle.get_text_direction() === Clutter.TextDirection.RTL;
        const modules = folderModules();
        const places = modules
            ? modules.geometry.previewItems(this.entry.apps.length, size, rtl).slice(0, apps.length)
            : apps.map((_a, i) => {
                const sub = Math.floor(size * 0.36);
                const gap = (size - 2 * sub) / 3;
                const col = rtl ? (i + 1) % 2 : i % 2;
                return {x: gap + col * (sub + gap), y: gap + Math.floor(i / 2) * (sub + gap), size: sub};
            });
        apps.forEach((app, i) => {
            const icon = app.create_icon_texture(Math.round(places[i].size));
            icon.set_position(Math.round(places[i].x), Math.round(places[i].y));
            circle.add_child(icon);
        });
        if (modules)
            modules.coins.coins(circle).rayon = size / 2;
    }
});
