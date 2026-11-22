// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The icon and label of a launcher tile. The Shell's own IconGrid.BaseIcon is a Shell.SquareBin: it keeps its child square,
// which suits the overview's square grid cells and cuts the label of a tile wider than the icon (the launcher's tiles are
// 123 x 88 px: "Calculatrice" was ellipsized at 68 px, whatever the room beside it). This one is the same widget without
// the square (same members, same style classes, same icon and label handling: iconGrid.js BaseIcon, GNOME Shell 51), so
// AppDisplay.AppIcon and the folder tile lay out their icon and label alike, on one baseline.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as IconGrid from 'resource:///org/gnome/shell/ui/iconGrid.js';

const ICON_SIZE = 96; // iconGrid.js ICON_SIZE: the size before the first style or setIconSize

export const WideBaseIcon = GObject.registerClass(class WideBaseIcon extends St.Bin {
    // `params`: {createIcon(size) -> actor}; the size is always set by setIconSize.
    _init(label, {createIcon}) {
        super._init({style_class: 'overview-icon overview-icon-with-label', x_expand: true, y_expand: true});
        this._box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true});
        this.set_child(this._box);
        this.iconSize = ICON_SIZE;
        this._iconBin = new St.Bin({x_align: Clutter.ActorAlign.CENTER});
        this._box.add_child(this._iconBin);
        this.label = new St.Label({text: label});
        this.label.clutter_text.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this._box.add_child(this.label);
        this.createIcon = createIcon;
        this.icon = null;
    }

    setIconSize(size) {
        if (size === this.iconSize && this.icon)
            return;
        this._createIconTexture(size);
    }

    _createIconTexture(size) {
        this.icon?.destroy();
        this.iconSize = size;
        this.icon = this.createIcon(size);
        this._iconBin.child = this.icon;
    }

    update() {
        this._createIconTexture(this.iconSize);
    }

    animateZoomOut() {
        IconGrid.zoomOutActor(this.child);
    }
});
