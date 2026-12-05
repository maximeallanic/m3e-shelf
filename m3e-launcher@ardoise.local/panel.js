// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Content of the launcher: search field, the recent row, the app grid (apps and folders), an open folder, and the
// search results (the Shell's own SearchResultsView: app, file and remote providers, Google Hub's included once it
// has registered with the Shell's search controller; see searchBridge.js). Keyboard navigation lives here too.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import GObject from 'gi://GObject';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Search from 'resource:///org/gnome/shell/ui/search.js';

import {LauncherAppIcon, FolderTile} from './tiles.js';
import {buildGrid} from './grid.js';
import {LauncherDrag} from './launcherDrag.js';
import {describe, keyMove} from './arrangement.js';
import {ensureVisible, verticalIndex} from './gridNav.js';
import {FolderOverlay} from './folderPanel.js';
import {SearchBridge} from './searchBridge.js';
import {fullscreenColumns} from './geometry.js';
import {BUBBLE} from './metrics.js';
import {animate, themeTokens, timed, LINEAR} from './motion.js';

export const METRICS = {
    bubble: {tileWidth: BUBBLE.tileWidth, tileHeight: BUBBLE.tileHeight, size: BUBBLE.tileIcon, columns: BUBBLE.columns,
        recent: BUBBLE.columns, rowGap: BUBBLE.tileRowGap, columnGap: 0},
    fullscreen: {tileWidth: 128, tileHeight: 136, size: 64, columns: 0, recent: 6},
};

const shell = text => GLib.dgettext('gnome-shell', text);

export const LauncherPanel = GObject.registerClass({
    Signals: {'close-request': {}, 'launched': {}},
}, class LauncherPanel extends St.BoxLayout {
    _init(model, settings, mode) {
        super._init({style_class: 'm3e-launcher-panel', orientation: Clutter.Orientation.VERTICAL, reactive: true,
            accessible_name: _('Launcher'), accessible_role: Atk.Role.DIALOG});
        this._model = model;
        this._settings = settings;
        this._metrics = {...METRICS[mode]};
        this._columns = this._metrics.columns || 6;
        this._tiles = [];
        this._index = -1;
        this._folder = null;
        this._searching = false;

        this._entry = new Search.SearchEntry({
            style_class: 'search-entry m3e-launcher-search',
            hint_text: shell('Type to search'),
            accessible_name: _('Search apps, files and more'),
            track_hover: true, can_focus: true, x_expand: true,
        });
        this._text = this._entry.clutter_text;
        this._text.connect('text-changed', () => this._onTextChanged());
        this._text.connect('activate', () => this._searchView.activateDefault());
        this._entry.connect('activate-new-instance', () => this._searchView.activateDefault());
        this._text.connect('key-focus-in', () => this._searchView.highlightDefault(true));
        this._text.connect('key-focus-out', () => this._searchView.highlightDefault(false));
        // The clear icon is a permanent child of the entry (it reserves its place, the field never changes width) and its
        // presence is animated: St.Entry would otherwise put it there or take it away within one frame.
        this._clearIcon = new St.Icon({style_class: 'search-entry-icon', icon_name: 'edit-clear-symbolic',
            pivot_point: new Graphene.Point({x: 0.5, y: 0.5})});
        this._entry.set_primary_icon(new St.Icon({style_class: 'search-entry-icon', icon_name: 'edit-find-symbolic'}));
        this._entry.set_secondary_icon(this._clearIcon);
        this._showClear(false, false);
        this._entry.connect('secondary-icon-clicked', () => this.resetSearch());
        this.add_child(this._entry);

        this._stack = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true,
            style_class: 'm3e-launcher-stack'});
        this._scroll = new St.ScrollView({style_class: 'm3e-launcher-scroll vfade', overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER, x_expand: true, y_expand: true});
        this._content = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, style_class: 'm3e-launcher-content'});
        this._scroll.set_child(this._content);
        this._searchBridge = new SearchBridge();
        this._searchView = this._searchBridge.view;
        this._searchView.hide();
        this._stack.add_child(this._scroll);
        this._stack.add_child(this._searchView);
        this.add_child(this._stack);
        this._installKeys();
        this.connect('key-press-event', (_a, event) => this._onKeyPress(event));
        this.connect('destroy', () => {
            this._searchBridge.destroy();
            this._drag.destroy();
        });
        // Arranging by drag and drop (launcherDrag.js): the panel is where a tile is dropped.
        this._drag = new LauncherDrag(this, model.store);
        this._delegate = this._drag;
    }

    // What the drag controller reads (launcherDrag.js, arrangement.js).
    get scroll() {
        return this._scroll;
    }

    get entries() {
        return this._entries;
    }

    mainGrid() {
        return this._mainGrid;
    }

    folderOverlay() {
        return this._folder?.overlay ?? null;
    }

    folderGrid() {
        return this._folder?.overlay.grid ?? null;
    }

    // The apps grid's actor (the scroll view's content) and its offset below its place while the bubble opens.
    get gridActor() {
        return this._content;
    }

    slideGrid(offset) {
        this._content.translation_y = offset;
    }

    get entry() {
        return this._entry;
    }

    get searchActive() {
        return this._searching;
    }

    // Grid columns of the current width (full screen: as many as fit).
    setWidth(width) {
        // Bubble: the tiles keep their size and the columns spread to the edges of the card's width less its margins, the
        // space left shared between them (ScrollableAppsGridView::GetTilePadding: width_to_distribute / (2 x spaces)), the rows
        // a tile's own vertical padding apart.
        let changed = false;
        if (this._metrics.columns) {
            const gap = Math.max(0, Math.floor((width - 2 * BUBBLE.sectionGap - this._metrics.columns * this._metrics.tileWidth) /
                (this._metrics.columns - 1)));
            changed = gap !== this._metrics.columnGap;
            this._metrics.columnGap = gap;
        }
        const columns = this._metrics.columns || fullscreenColumns(width, this._metrics.tileWidth);
        if (columns === this._columns && !changed)
            return;
        this._columns = columns;
        if (this._entries)
            this.rebuild();
    }

    // Rebuilds the tiles from the model. Called when the model changes and before the first open.
    rebuild() {
        this._entries = this._model.entries();
        this._recent = this._settings.get_boolean('show-recent') ? this._model.recent(this._metrics.recent) : [];
        this.closeFolder({now: true});
        this._showPage();
    }

    // `draggable`: the tile of the grid or of an open folder (not the recent row's) can be arranged by hand.
    _tile(app, metrics = this._metrics, draggable = false) {
        const tile = new LauncherAppIcon(app, {...metrics, draggable: draggable && this._model.store.writable});
        tile.connect('launched', () => this.emit('launched'));
        if (draggable && this._model.store.writable)
            describe(tile);
        return tile;
    }

    _grid(items) {
        return buildGrid(items, this._columns, {columnGap: this._metrics.columnGap ?? 0, rowGap: this._metrics.rowGap ?? 0,
            iconSize: this._metrics.size});
    }

    // The main page: recent apps and the grid of apps and folders. A folder is not a page: it opens over it (folderPanel.js).
    _showPage() {
        this._content.destroy_all_children();
        // One column of exactly `columns` tiles, centred: headings and the grids share its edges.
        this._content.set_width(this._columns * this._metrics.tileWidth + (this._columns - 1) * (this._metrics.columnGap ?? 0));
        this._tiles = [];
        if (this._recent.length > 0) {
            this._content.add_child(new St.Label({text: _('Recent apps'), style_class: 'm3e-launcher-heading',
                x_align: Clutter.ActorAlign.START}));
            const recent = this._recent.map(app => this._tile(app));
            this._content.add_child(this._grid(recent));
            this._content.add_child(new St.Label({text: _('All apps'), style_class: 'm3e-launcher-heading',
                x_align: Clutter.ActorAlign.START}));
            this._tiles.push(...recent);
        }
        const tiles = this._entries.map(e => {
            if (e.type === 'app')
                return this._tile(e.app, this._metrics, true);
            const tile = new FolderTile(e, {...this._metrics, draggable: this._model.store.writable});
            tile.connect('opened', () => this._openFolder(e, tile));
            if (this._model.store.writable)
                describe(tile);
            return tile;
        });
        this._mainGrid = this._grid(tiles);
        this._gridTiles = tiles;
        this._content.add_child(this._mainGrid);
        this._tiles.push(...tiles);
        this._mainTiles = this._tiles;
    }

    _openFolder(entry, source) {
        if (this._folder)
            return;
        // The open folder's tiles take a whole column of the grid (a tile and the space beside it) and keep the grid's
        // row gap: the icons are as far apart in the folder as in the grid, on both axes.
        const metrics = {...this._metrics, tileWidth: this._metrics.tileWidth + (this._metrics.columnGap ?? 0), columnGap: 0};
        const overlay = new FolderOverlay({host: this, entry, source, metrics,
            tiles: entry.apps.map(app => this._tile(app, metrics, true))});
        overlay.connect('rename', (_o, name) => this._model.renameFolder(entry.id, name));
        overlay.connect('edited', () => this.focusSearch());
        overlay.connect('closed', () => this._folderGone(overlay, entry, source));
        overlay._delegate = this._drag;
        this._folder = {entry, overlay, source};
        this._tiles = overlay.tiles;
        this._index = -1;
        this.get_parent().add_child(overlay);
        overlay.open();
        this._select(0);
    }

    // Close the open folder: with its motion, or `now` without (the launcher closes, a rebuild).
    closeFolder({now = false} = {}) {
        const folder = this._folder;
        if (!folder)
            return;
        if (now)
            folder.overlay.dismissNow();
        else
            folder.overlay.dismiss();
    }

    // The launcher closes: the open folder's panel fades out (`motion`: the launcher's own), then goes without a motion of its own.
    fadeFolderOut(motion) {
        const overlay = this._folder?.overlay;
        if (!overlay)
            return;
        animate(overlay, {opacity: 0}, {spring: motion, fin: () => this.closeFolder({now: true})});
    }

    _folderGone(overlay, entry, source) {
        if (this._folder?.overlay !== overlay)
            return;
        this._folder = null;
        this._clearSelection();
        this._tiles = this._mainTiles;
        // An app is being dragged out of the folder: its tile stays alive until the drag ends (releaseClosedFolder).
        if (this._drag.active)
            this._closedOverlay = overlay;
        else
            overlay.destroy();
        // The folder was rearranged while it was open: its closed tile shows the new first apps.
        const fresh = this._entries.find(e => e.id === entry.id);
        if (fresh && fresh.apps.some((app, i) => app !== entry.apps[i]))
            source.refresh(fresh);
        this._select(this._tiles.indexOf(source));
        this.focusSearch();
    }

    // The end of a drag: the closed folder the dragged tile came out of can go.
    releaseClosedFolder() {
        this._closedOverlay?.destroy();
        this._closedOverlay = null;
    }

    get folderOpen() {
        return this._folder !== null;
    }

    _scrollTop() {
        this._scroll.vadjustment.value = 0;
    }

    // Back to the start state: no search, no folder, scrolled to the top, focus in the field.
    reset() {
        this._searchBridge.sync();
        this._settling = true;
        this.resetSearch();
        this._settling = false;
        this.closeFolder({now: true});
        this._scrollTop();
    }

    resetSearch() {
        this._entry.text = '';
        this._text.set_cursor_visible(true);
        this._text.set_selection(0, 0);
    }

    _onTextChanged() {
        const text = this._entry.get_text().trim();
        const terms = text === '' ? [] : text.split(/\s+/);
        this._searchView.setTerms(terms);
        const active = terms.length > 0;
        if (active) {
            this.closeFolder({now: true});
            this._clearSelection();
        }
        this._showClear(active, !this._settling);
        if (active === this._searching)
            return;
        this._searching = active;
        this._swapPage(active, !this._settling);
    }

    // The clear icon appears on the first character of any script (the only test is whether the field holds something):
    // opacity on the Default effects spring and scale 0.8 -> 1 on the Fast spatial spring in, opacity on the Fast effects
    // spring out. A hidden icon takes no click. Reduced motion: the engine fades it alone. `animated` false: at once.
    _showClear(shown, animated) {
        const icon = this._clearIcon;
        if (this._clearShown === shown)
            return;
        this._clearShown = shown;
        icon.reactive = shown;
        // The entering scale is a token of the theme (null without the engine: no scaling, a fade alone).
        const from = themeTokens()?.component?.launcher?.searchClearScale ?? 1;
        if (!animated) {
            const rest = shown ? 1 : from;
            icon.set({opacity: shown ? 255 : 0, scale_x: rest, scale_y: rest});
            return;
        }
        if (shown) {
            if (icon.opacity === 0)
                icon.set({scale_x: from, scale_y: from});
            animate(icon, {opacity: 255, scale_x: 1, scale_y: 1},
                {spring: {opacity: 'DefaultEffects', scale_x: 'FastSpatial', scale_y: 'FastSpatial'}});
            return;
        }
        animate(icon, {opacity: 0}, {spring: 'FastEffects', fin: () => {
            if (!this._clearShown)
                icon.set({scale_x: from, scale_y: from});
        }});
    }

    // The grid and the search results replace each other by a cross-fade (an appearance and a disappearance are never a jump).
    // `animated` false (the launcher's reset before it opens) puts the pages at rest at once, within one frame.
    _swapPage(results, animated) {
        const [show, hide] = results ? [this._searchView, this._scroll] : [this._scroll, this._searchView];
        const spring = animated ? 'Default' : timed(LINEAR, 1);
        if (!show.visible) {
            show.opacity = 0;
            show.visible = true;
        }
        animate(show, {opacity: 255}, {spring});
        animate(hide, {opacity: 0}, {spring, fin: () => {
            if (this._searching === results)
                hide.visible = false;
        }});
    }

    // --- keyboard ---------------------------------------------------------------------------------------------------
    // ChromeOS model: the search field keeps the key focus the whole time (typing, input methods and find-as-you-type
    // work from the first key, in any script) and the arrow keys move a selection over the tiles; Enter launches it.
    // While a search is active the keys go to the Shell's results view, like the overview.

    _rtl() {
        return this.get_text_direction() === Clutter.TextDirection.RTL;
    }

    _installKeys() {
        const controller = new Clutter.KeyController();
        controller.connect('key-press', () => this._onFieldKey(controller.get_key()[1]));
        this._entry.add_action_full('m3e-launcher-keys', Clutter.EventPhase.CAPTURE, controller);
    }

    _onKeyPress(event) {
        // Escape from anywhere in the panel (results focused, a menu closed...).
        if (event.get_key_symbol() !== Clutter.KEY_Escape)
            return Clutter.EVENT_PROPAGATE;
        if (this._entry.text !== '')
            this.resetSearch();
        else if (this._folder)
            this.closeFolder();
        else
            this.emit('close-request');
        return Clutter.EVENT_STOP;
    }

    _onFieldKey(symbol) {
        if (this._searching)
            return this._searchKeys(symbol);
        if (keyMove(this, this._drag, symbol, Clutter.get_current_event()?.get_state() ?? 0))
            return Clutter.EVENT_STOP;
        const tiles = this._tiles;
        const rtl = this._rtl();
        switch (symbol) {
        case Clutter.KEY_Down: this._select(verticalIndex(this._tiles, this._index, 1)); break;
        case Clutter.KEY_Up: this._select(verticalIndex(this._tiles, this._index, -1)); break;
        case Clutter.KEY_Page_Down: this._select(verticalIndex(this._tiles, this._index, 3) ?? tiles.length - 1); break;
        case Clutter.KEY_Page_Up: this._select(verticalIndex(this._tiles, this._index, -3) ?? 0); break;
        case Clutter.KEY_Left: this._select(this._index + (rtl ? 1 : -1)); break;
        case Clutter.KEY_Right: this._select(this._index + (rtl ? -1 : 1)); break;
        case Clutter.KEY_Tab: this._select(this._index + 1); break;
        case Clutter.KEY_ISO_Left_Tab: this._select(this._index - 1); break;
        case Clutter.KEY_Home: this._select(0); break;
        case Clutter.KEY_End: this._select(tiles.length - 1); break;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
            if (this._index < 0)
                return Clutter.EVENT_PROPAGATE;
            tiles[this._index].emit('clicked', 0);
            return Clutter.EVENT_STOP;
        default:
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    _searchKeys(symbol) {
        const next = this._rtl() ? Clutter.KEY_Left : Clutter.KEY_Right;
        if (symbol === Clutter.KEY_Tab || symbol === Clutter.KEY_Down) {
            this._searchView.navigateFocus(symbol === Clutter.KEY_Tab ? St.DirectionType.TAB_FORWARD : St.DirectionType.DOWN);
            return Clutter.EVENT_STOP;
        }
        if (symbol === next && this._text.cursor_position === -1) {
            this._searchView.navigateFocus(this._rtl() ? St.DirectionType.LEFT : St.DirectionType.RIGHT);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // Moves the selection to tile `index` (clamped; null/undefined keeps it). Returns the selected tile.
    _select(index) {
        const tiles = this._tiles;
        if (tiles.length === 0 || index === null || index === undefined)
            return null;
        const next = Math.max(0, Math.min(tiles.length - 1, index));
        this._setSelected(this._tiles[this._index], false);
        this._index = next;
        const tile = tiles[next];
        this._setSelected(tile, true);
        ensureVisible(this._folder ? this._folder.overlay.scroll : this._scroll, tile);
        return tile;
    }

    _clearSelection() {
        const had = this._index >= 0;
        this._setSelected(this._tiles[this._index], false);
        this._index = -1;
        if (had)
            this._fieldAccessible().notify_state_change(Atk.StateType.FOCUSED, true);
    }

    // The selection is drawn (:selected) and exposed to assistive technology. The field keeps the key focus, so the
    // selected tile is a "virtual focus": it carries the persistent SELECTED state (visible in the AT-SPI tree) and the
    // ATK focus event moves from the field to the tile and back, which is what a screen reader announces (the ATK
    // 'active-descendant-changed' signal would be the ARIA way, but its pointer argument cannot be emitted from GJS).
    _setSelected(tile, selected) {
        if (!tile)
            return;
        if (selected) {
            tile.add_style_pseudo_class('selected');
            tile.add_accessible_state(Atk.StateType.SELECTED);
            this._fieldAccessible().notify_state_change(Atk.StateType.FOCUSED, false);
            tile.get_accessible().notify_state_change(Atk.StateType.FOCUSED, true);
        } else {
            tile.remove_style_pseudo_class('selected');
            tile.remove_accessible_state(Atk.StateType.SELECTED);
            tile.get_accessible().notify_state_change(Atk.StateType.FOCUSED, false);
        }
    }

    _fieldAccessible() {
        return this._text.get_accessible();
    }

    // Focus on the field (open).
    focusSearch() {
        this._text.grab_key_focus();
    }
});
