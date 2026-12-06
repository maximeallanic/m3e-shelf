// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Tiles of the launcher grid. An app tile IS the Shell's AppIcon (context menu, running dot, label, long press, drag and
// drop: nothing duplicated), with its activation replaced so that the launch carries the event's time (the Shell
// builds the launch context from it: shell_app_launch -> shell_global_create_app_launch_context(timestamp, workspace),
// the same context as global.create_app_launch_context) and the launcher closes first. A folder tile is a circle
// previewing the folder's first four apps. Both can be dragged (launcherDrag.js decides where they go).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animate, folderModules} from './motion.js';
import {WideBaseIcon} from './wideIcon.js';

const PREVIEW_COUNT = 4;
// ChromeOS lifts the dragged icon to 1.2 x (ash/app_list/views/app_list_item_view.cc, kDragDropAppIconScale) and the Shell's
// own grid shows a folder to come at 500 ms; the target tile swells a little (the closed folder it is about to become).
const LIFT_SCALE = 1.2;
const TARGET_SCALE = 1.12;

// Lifts the drag actor like ChromeOS does once the Shell's DND has put it on the stage.
function lift(actor) {
    actor.set_pivot_point(0.5, 0.5);
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        if (actor.get_stage())
            animate(actor, {scale_x: LIFT_SCALE, scale_y: LIFT_SCALE}, {spring: 'Fast'});
        return GLib.SOURCE_REMOVE;
    });
    return actor;
}

// The tile that is the target of a drop (it will become, or take in, a folder): swells, and carries the :drop pseudo class the
// Shell's own grid sets on a folder it is dragged over.
function markTarget(tile, on) {
    if (on)
        tile.add_style_pseudo_class('drop');
    else
        tile.remove_style_pseudo_class('drop');
    tile.set_pivot_point(0.5, 0.5);
    animate(tile, {scale_x: on ? TARGET_SCALE : 1, scale_y: on ? TARGET_SCALE : 1}, {spring: 'Fast'});
}

export const LauncherAppIcon = GObject.registerClass({
    Signals: {'launched': {}},
}, class LauncherAppIcon extends AppDisplay.AppIcon {
    // `draggable`: the tile can be dragged (the grid, not the recent row); the Shell's own DND is made by the base class.
    _init(app, {size, tileWidth, tileHeight, draggable = false}) {
        super._init(app, {isDraggable: draggable, popupMenuSide: St.Side.RIGHT, expandTitleOnHover: false});
        this.add_style_class_name('m3e-launcher-tile');
        this._iconSize = size;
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

    // Overrides AppIcon._updateRunningStyle, which shows the running dot under a running app (a white dot, the stock sheet's).
    // The Pixel's drawer and ChromeOS's launcher draw no running indicator: that lives on the shelf only.
    _updateRunningStyle() {
        this._dot.hide();
    }

    // The stock actor is sized by the overview's dash, which the ChromeOS layout may not have.
    getDragActor() {
        return lift(this.app.create_icon_texture(this._iconSize));
    }

    // The launcher's grid decides drops (launcherDrag.js, on the panel): a tile never accepts one itself, so the AppViewItem's
    // own hover and folder machinery stays off.
    handleDragOver() {
        return DND.DragMotionResult.CONTINUE;
    }

    acceptDrop() {
        return false;
    }

    setDropTarget(on) {
        markTarget(this, on);
    }
});

export const FolderTile = GObject.registerClass({
    Signals: {'opened': {}},
}, class FolderTile extends St.Button {
    _init(entry, {size, tileWidth, tileHeight, draggable = false}) {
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
        this._iconSize = size;
        this.icon = new WideBaseIcon(entry.name, {createIcon: iconSize => this._createPreview(iconSize)});
        this.icon.label.clutter_text.set({ellipsize: Pango.EllipsizeMode.END});
        this.label_actor = this.icon.label;
        this.set_child(this.icon);
        this.icon.setIconSize(size);
        this.connect('clicked', () => this.emit('opened'));
        this._delegate = this;
        if (draggable) {
            // Same protocol as the Shell's own folder icon (appDisplay.js AppViewItem): the overview's item-drag signals.
            this._draggable = DND.makeDraggable(this, {timeoutThreshold: 200});
            this._draggable.connectObject(
                'drag-begin', () => this._onDragBegin(),
                'drag-cancelled', () => Main.overview.cancelledItemDrag(this),
                'drag-end', () => this._onDragEnd(),
                this);
        }
    }

    get id() {
        return this.entry.id;
    }

    get name() {
        return this.entry.name;
    }

    _onDragBegin() {
        this.reactive = false;
        this.set_pivot_point(0.5, 0.5);
        this.ease({scale_x: 0.5, scale_y: 0.5, opacity: 0});
        Main.overview.beginItemDrag(this);
    }

    _onDragEnd() {
        this.reactive = true;
        this.ease({scale_x: 1, scale_y: 1, opacity: 255});
        Main.overview.endItemDrag(this);
    }

    getDragActor() {
        return lift(this._buildCircle(this._iconSize));
    }

    getDragActorSource() {
        return this.icon.icon;
    }

    handleDragOver() {
        return DND.DragMotionResult.CONTINUE;
    }

    acceptDrop() {
        return false;
    }

    setDropTarget(on) {
        markTarget(this, on);
    }

    // The folder's apps changed (an app came in or went out while the folder is open): redraw the preview.
    refresh(entry) {
        this.entry = entry;
        this.icon.update();
    }

    // The closed folder: a circle of the icon size holding the folder's first apps (same label and layout as an app's).
    _createPreview(size) {
        this.circle = this._buildCircle(size);
        return this.circle;
    }

    _buildCircle(size) {
        const circle = new St.Widget({
            style_class: 'm3e-folder-preview',
            layout_manager: new Clutter.FixedLayout(),
            width: size, height: size,
        });
        this._fillPreview(circle, this.entry.apps.slice(0, PREVIEW_COUNT), size);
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
