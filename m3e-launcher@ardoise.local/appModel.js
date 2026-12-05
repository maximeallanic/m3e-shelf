// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// What the launcher lists, from the Shell's own app system: nothing is stored here. Apps = Shell.AppSystem installed
// apps (NoDisplay and hidden launchers already filtered out by the system, parental controls applied); folders =
// org.gnome.desktop.app-folders (the folders the grid of the Shell shows, same membership rules as appDisplay.js
// FolderView._loadApps: listed apps plus apps sharing a category, minus excluded-apps); order = the Shell's
// `app-picker-layout` (pages of {id: {position}}), apps and folders without a saved position sorted by name.
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as ParentalControlsManager from 'resource:///org/gnome/shell/misc/parentalControlsManager.js';

import {LayoutStore} from './layoutStore.js';

const FOLDER_SCHEMA = 'org.gnome.desktop.app-folders';
const FOLDER_CHILD = 'org.gnome.desktop.app-folders.folder';

const categoriesOf = appInfo => (appInfo.get_categories?.() ?? '').split(';').filter(c => c.length > 0);

const appInfoId = appInfo => {
    try {
        return appInfo.get_id();
    } catch {
        return null; // invalid file encoding, skipped like appDisplay.js does
    }
};

export class AppModel {
    constructor() {
        this._appSys = Shell.AppSystem.get_default();
        this._parental = ParentalControlsManager.getDefault();
        this._folderSettings = new Gio.Settings({schema_id: FOLDER_SCHEMA});
    }

    // Signals the caller re-reads the model on: {connect(), disconnect()}.
    watch(callback) {
        const ids = [
            [this._appSys, this._appSys.connect('installed-changed', callback)],
            [this._folderSettings, this._folderSettings.connect('changed', callback)],
            [global.settings, global.settings.connect('changed::app-picker-layout', callback)],
            [this._parental, this._parental.connect('app-filter-changed', callback)],
        ];
        return () => ids.forEach(([obj, id]) => obj.disconnect(id));
    }

    _visibleAppInfos() {
        return this._appSys.get_installed().filter(info =>
            appInfoId(info) !== null && this._parental.shouldShowApp(info));
    }

    _folder(id) {
        const path = `${this._folderSettings.path}folders/${id}/`;
        return new Gio.Settings({schema_id: FOLDER_CHILD, path});
    }

    // The settings the launcher arranges (drag and drop): see layoutStore.js.
    get store() {
        this._store ??= new LayoutStore(this._folderSettings, id => this._folder(id));
        return this._store;
    }

    // Renames a folder like the Shell's own dialog does (appDisplay.js AppFolderDialog._onNameEdited): the name is
    // stored as typed and no longer translated. Empty or unchanged names are refused by the caller.
    renameFolder(id, name) {
        const folder = this._folder(id);
        folder.set_string('name', name);
        folder.set_boolean('translate', false);
    }

    // [{type: 'folder', id, name, apps: [Shell.App]} | {type: 'app', id, name, app}], in grid order.
    entries() {
        const infos = this._visibleAppInfos();
        const entries = [];
        const inFolder = new Set();
        for (const id of this._folderSettings.get_strv('folder-children')) {
            const folder = this._folder(id);
            const excluded = new Set(folder.get_strv('excluded-apps'));
            const apps = [];
            const add = appId => {
                const app = this._appSys.lookup_app(appId);
                if (!app || excluded.has(appId) || apps.includes(app))
                    return;
                if (!this._parental.shouldShowApp(app.get_app_info()))
                    return;
                apps.push(app);
            };
            folder.get_strv('apps').forEach(add);
            const categories = folder.get_strv('categories');
            for (const info of infos) {
                if (categoriesOf(info).some(c => categories.includes(c)))
                    add(info.get_id());
            }
            if (apps.length === 0)
                continue; // empty folders are not shown, like the Shell's grid
            apps.forEach(a => inFolder.add(a.get_id()));
            const translated = folder.get_boolean('translate');
            const name = folder.get_string('name');
            // `raw`: what layoutModel.js keeps of the folder to write it back (arrangement by drag and drop).
            entries.push({type: 'folder', id, name: translated ? Shell.util_get_translated_folder_name(name) ?? name : name, apps,
                raw: {categories, excluded: [...excluded], name, translate: translated}});
        }
        for (const info of infos) {
            const id = info.get_id();
            if (inFolder.has(id))
                continue;
            const app = this._appSys.lookup_app(id);
            if (app)
                entries.push({type: 'app', id, name: app.get_name(), app});
        }
        return this._sorted(entries);
    }

    _sorted(entries) {
        const saved = new Map();
        const pages = global.settings.get_value('app-picker-layout').recursiveUnpack();
        pages.forEach((page, p) => {
            for (const [id, {position}] of Object.entries(page))
                saved.set(id, p * 1e4 + position);
        });
        return entries.sort((a, b) => {
            const pa = saved.get(a.id), pb = saved.get(b.id);
            if (pa !== undefined && pb !== undefined)
                return pa - pb;
            if (pa !== undefined)
                return -1;
            if (pb !== undefined)
                return 1;
            return a.name.localeCompare(b.name);
        });
    }

    // Most used apps (Shell.AppUsage, the ranking the Shell keeps), at most `count`, installed and visible only.
    recent(count) {
        const visible = new Set(this._visibleAppInfos().map(i => i.get_id()));
        return Shell.AppUsage.get_default().get_most_used()
            .filter(app => visible.has(app.get_id())).slice(0, count);
    }
}
