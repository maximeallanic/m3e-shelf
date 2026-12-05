// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// An open folder of the launcher, like the Pixel Launcher's: the closed folder's circle grows into a rounded panel that
// holds the folder's grid, the name at its top (a click on it edits it), while the rest of the launcher dims and blurs
// (folderMotion.js). The panel is laid over the launcher's panel, in the launcher's root: it is not a page that replaces
// the grid. Shapes and colours are the sheet's (shell/src-extensions/65-launcher.css: material.panel's tint, the closed
// folder's colour); sizes follow Launcher3's FolderStyleDefault in proportion to the grid's icon size (m3e-motion
// folder-geometry.js when it is loaded: grid of the folder's size, up to 3 x 3, placed about the closed folder).
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {FolderMotion, stageRect} from './folderMotion.js';
import {folderModules} from './motion.js';
import {buildGrid} from './grid.js';

// Launcher3 dimens.xml, in dp (folder_content_padding_left_right, folder_footer_height_default), and the phone's icon.
const PADDING_DP = 8;
const HEADER_DP = 56;
const ICON_DP = 182 / 3;
const MAX_ROWS = 3;
const MARGIN = 8;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Columns of a folder's grid for `count` apps: Launcher3's (folder-geometry.js) or, without m3e-motion, its result for
// the same counts (1 → 1, 2..4 → 2, more → 3).
function columnsFor(count) {
    const modules = folderModules();
    if (modules)
        return modules.geometry.gridSize(count).columns;
    return count <= 1 ? 1 : count <= 4 ? 2 : 3;
}

export const FolderOverlay = GObject.registerClass({
    Signals: {'closed': {}, 'rename': {param_types: [GObject.TYPE_STRING]}, 'edited': {}},
}, class FolderOverlay extends St.Widget {
    // `host`: the launcher's panel the folder opens over; `entry`: the folder (appModel); `tiles`: one tile per app;
    // `source`: the closed folder's tile; `metrics`: the panel's tile metrics.
    _init({host, entry, tiles, source, metrics}) {
        super._init({style_class: 'm3e-launcher-folder-overlay', reactive: true, visible: false,
            accessible_name: entry.name, accessible_role: Atk.Role.DIALOG});
        this._host = host;
        this._entry = entry;
        this._tiles = tiles;
        this._source = source;
        this._metrics = metrics;
        this._motion = null;
        this._editing = false;
        if (host.has_style_class_name('m3e-launcher-bubble'))
            this.add_style_class_name('m3e-launcher-folder-overlay-bubble');
        this._scrim = new St.Widget({style_class: 'm3e-launcher-folder-scrim', reactive: true, opacity: 0});
        this._scrim.connect('button-press-event', () => {
            this.dismiss();
            return Clutter.EVENT_STOP;
        });
        this.add_child(this._scrim);
        this._buildCard();
        this.add_child(this._card);
    }

    get tiles() {
        return this._tiles;
    }

    // The folder's grid and card (launcherDrag.js: where a dragged app is over, and when it has left).
    get grid() {
        return this._grid;
    }

    get card() {
        return this._card;
    }

    // The tiles after the apps were rearranged by hand.
    setTiles(tiles) {
        this._tiles = tiles;
    }

    get scroll() {
        return this._view;
    }

    get isEditing() {
        return this._editing;
    }

    _buildCard() {
        const k = this._metrics.size / ICON_DP;
        const padding = Math.round(PADDING_DP * k);
        const header = Math.round(HEADER_DP * k);
        const columns = columnsFor(this._tiles.length);
        const rowsAll = Math.ceil(this._tiles.length / columns);
        const [, areaHeight] = this._host.get_size();
        // Rows keep the main grid's pitch: a tile's height and the rows' gap (the folder's tiles are widened by the
        // columns' gap instead, panel.js _openFolder), so an icon is as far from its neighbours as in the grid.
        const rowGap = this._metrics.rowGap ?? 0;
        const rowsHeight = n => n * this._metrics.tileHeight + (n - 1) * rowGap;
        const fit = Math.max(1, Math.floor((areaHeight - 2 * MARGIN - header - 2 * padding + rowGap) /
            (this._metrics.tileHeight + rowGap)));
        const rows = Math.min(rowsAll, MAX_ROWS, fit);
        this._card = new St.Widget({style_class: 'm3e-launcher-folder-card', layout_manager: new Clutter.BinLayout(),
            width: 2 * padding + columns * this._metrics.tileWidth, height: header + rowsHeight(rows) + 2 * padding,
            opacity: 0});
        this._backdrop = new St.Widget({style_class: 'm3e-launcher-folder-backdrop', x_expand: true, y_expand: true});
        this._tint = new St.Widget({style_class: 'm3e-launcher-folder-tint', x_expand: true, y_expand: true, opacity: 0});
        const content = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true,
            style: `padding: 0 ${padding}px ${padding}px ${padding}px;`});
        this._header = new St.Bin({style_class: 'm3e-launcher-folder-header', x_expand: true, height: header});
        this._showName();
        content.add_child(this._header);
        this._grid = buildGrid(this._tiles, columns, {rowGap, iconSize: this._metrics.size});
        this._view = new St.ScrollView({style_class: 'm3e-launcher-folder-scroll', overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: rowsAll > rows ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER,
            x_expand: true, y_expand: true});
        // A scroll view takes a scrollable child (a box), not a plain widget.
        const holder = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        holder.add_child(this._grid);
        this._view.set_child(holder);
        this._view.set_pivot_point(0, 0); // the opening scales the grid about its top left (Launcher3)
        content.add_child(this._view);
        this._card.add_child(this._backdrop);
        this._card.add_child(this._tint);
        this._card.add_child(content);
        this._size = {columns, padding, header};
    }

    // The name, a label that turns into the entry on a click or Enter (rename like the Shell's folder dialog).
    _showName() {
        this._editing = false;
        const label = new St.Button({style_class: 'm3e-launcher-folder-name', can_focus: true, x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, accessible_name: this._entry.name,
            child: new St.Label({text: this._entry.name, y_align: Clutter.ActorAlign.CENTER})});
        label.child.clutter_text.set({ellipsize: Pango.EllipsizeMode.END});
        label.connect('clicked', () => this._edit());
        this._header.child = label;
        this._label = label;
    }

    _edit() {
        if (this._editing)
            return;
        this._editing = true;
        const field = new St.Entry({style_class: 'm3e-launcher-folder-entry', text: this._entry.name, can_focus: true,
            x_expand: true, accessible_name: this._entry.name});
        const text = field.clutter_text;
        let finished = false;
        const finish = save => {
            if (finished)
                return;
            finished = true;
            const name = field.get_text().trim();
            if (save && name !== '' && name !== this._entry.name) {
                this._entry = {...this._entry, name};
                this.accessible_name = name;
                this.emit('rename', name);
            }
            this._showName();
            this.emit('edited');
        };
        text.connect('activate', () => finish(true));
        text.connect('key-focus-out', () => finish(true));
        text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            finish(false);
            return Clutter.EVENT_STOP;
        });
        this._header.child = field;
        text.grab_key_focus();
        text.set_selection(0, -1);
    }

    // Lays the overlay over the launcher's panel, the card about the closed folder (Launcher3 Folder.centerAboutIcon),
    // and plays the opening once everything is allocated.
    open() {
        const host = this._host;
        const [x, y] = host.get_position();
        const [width, height] = host.get_size();
        this.set_position(x, y);
        this.set_size(width, height);
        this._scrim.set_size(width, height);
        this.opacity = 0;
        this.show();
        const id = global.stage.connect('after-paint', () => {
            global.stage.disconnect(id);
            this._start();
        });
        this.queue_redraw();
    }

    _start() {
        if (!this.get_stage())
            return;
        const origin = stageRect(this);
        const circle = stageRect(this._source.circle);
        const area = stageRect(this._host._stack);
        const [cardWidth, cardHeight] = this._card.get_size();
        const modules = folderModules();
        const rel = r => ({x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height});
        const at = modules
            ? modules.geometry.placePanel(rel(circle), {width: cardWidth, height: cardHeight}, rel(area))
            : {x: rel(area).x + (area.width - cardWidth) / 2, y: rel(area).y + (area.height - cardHeight) / 2};
        // The card sits inside the launcher's own box whatever the folder's place.
        this._card.set_position(Math.round(clamp(at.x, 0, origin.width - cardWidth)),
            Math.round(clamp(at.y, 0, origin.height - cardHeight)));
        this.opacity = 255;
        this._card.opacity = 0;
        // One more frame for the card's own allocation (its position), then the motion measures it.
        const later = global.stage.connect('after-paint', () => {
            global.stage.disconnect(later);
            this._play();
        });
        this.queue_redraw();
    }

    _play() {
        if (!this.get_stage())
            return;
        const rtl = this.get_text_direction() === Clutter.TextDirection.RTL;
        const tiles = this._tiles;
        const modules = folderModules();
        const pageItems = modules ? tiles.slice(0, modules.geometry.MAX_PREVIEW) : [];
        this._motion = new FolderMotion({
            overlay: this, scrim: this._scrim, card: this._card, tint: this._tint, header: this._header,
            view: this._view, items: pageItems, allTiles: tiles, allCount: tiles.length, circle: this._source.circle,
            blurred: [this._host._entry, this._host._stack], icon: this._metrics.size, rtl,
            cornerRadius: this._backdrop.get_theme_node().get_border_radius(St.Corner.TOPLEFT),
            onClosed: () => this._gone(),
        });
        this._motion.open();
    }

    _gone() {
        this._motion = null;
        this.emit('closed');
    }

    // Closes with the motion reversed (the closed folder's circle comes back as the card goes).
    dismiss() {
        if (this._editing)
            this._header.child?.clutter_text?.emit('activate');
        if (this._motion)
            this._motion.close();
        else
            this._gone();
    }

    // Closes at once: the launcher closes, or it is rebuilt.
    dismissNow() {
        this._motion?.destroy();
        this._motion = null;
        this._source.circle.opacity = 255;
        this.emit('closed');
    }

    get opening() {
        return this._motion?.state === 'opening';
    }
});
