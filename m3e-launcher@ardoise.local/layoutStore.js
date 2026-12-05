// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Reads and writes the settings the launcher arranges, the very ones the Shell's grid uses (appDisplay.js): the order in
// org.gnome.shell `app-picker-layout`, the folders in org.gnome.desktop.app-folders. The decisions are layoutModel.js's
// (pure, tested); this file only moves values between it and GSettings, written the way the Shell's FolderView and
// PageManager write them, so the overview's grid, install-app-folders.sh and the launcher stay one store.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {bestFolderName, plan} from './layoutModel.js';

const categoriesOf = app => (app.get_app_info()?.get_categories?.() ?? '').split(';').filter(c => c.length > 0);

export class LayoutStore {
    // `folderSettings`: Gio.Settings of org.gnome.desktop.app-folders; `folderAt(id)`: the settings of one folder.
    constructor(folderSettings, folderAt) {
        this._folders = folderSettings;
        this._folderAt = folderAt;
    }

    get writable() {
        return global.settings.is_writable('app-picker-layout') && this._folders.is_writable('folder-children');
    }

    // layoutModel state of `entries` (AppModel.entries()).
    state(entries) {
        const folders = {};
        for (const e of entries) {
            if (e.type === 'folder')
                folders[e.id] = {apps: e.apps.map(a => a.get_id()), ...e.raw};
        }
        return {order: entries.map(e => e.id), folders};
    }

    // Sizes of the pages of the saved layout (layoutModel.pagesFor keeps them).
    pageSizes() {
        return global.settings.get_value('app-picker-layout').recursiveUnpack().map(page => Object.keys(page).length);
    }

    // A new folder for `apps` (Shell.App): a random id like the Shell's, and the name it would give (the translated name
    // of the category they share, else its own "Unnamed Folder").
    newFolder(apps) {
        const fallback = GLib.dgettext('gnome-shell', 'Unnamed Folder');
        return {id: GLib.uuid_string_random(), name: bestFolderName(apps, categoriesOf,
            directory => Shell.util_get_translated_folder_name(directory), fallback)};
    }

    // Writes the change from state `before` to `after`. Folders first (a folder exists before it is listed), then
    // folder-children, then the order.
    write(before, after) {
        const p = plan(before, after, {pageSizes: this.pageSizes(), children: this._folders.get_strv('folder-children')});
        for (const id of p.removed) {
            // Resetting every key deletes the relocatable schema's values (FolderView.removeApp).
            const folder = this._folderAt(id);
            for (const key of folder.settings_schema.list_keys())
                folder.reset(key);
        }
        for (const [id, f] of Object.entries(p.folders)) {
            const folder = this._folderAt(id);
            folder.delay();
            if (f.created) {
                folder.set_string('name', f.name);
                folder.set_boolean('translate', f.translate);
            }
            folder.set_strv('apps', f.apps);
            if (!arraysEqual(folder.get_strv('excluded-apps'), f.excluded))
                folder.set_strv('excluded-apps', f.excluded);
            folder.apply();
        }
        if (p.children)
            this._folders.set_strv('folder-children', p.children);
        global.settings.set_value('app-picker-layout', pagesVariant(p.layout));
        return p;
    }
}

const arraysEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// aa{sv}: pages of {id: {position: int32}}, as PageManager.set pages packs them.
function pagesVariant(pages) {
    const packed = pages.map(page => Object.fromEntries(Object.entries(page).map(([id, position]) =>
        [id, new GLib.Variant('a{sv}', {position: GLib.Variant.new_int32(position)})])));
    return new GLib.Variant('aa{sv}', packed);
}
