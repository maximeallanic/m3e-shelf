// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The launcher's arrangement (what the grid shows, in which order, which folder holds which app) and the edits a drag
// makes to it. Pure functions, no GNOME import: unit-tested with node.
//
// The data is the Shell's own, so the launcher, the overview grid and install-app-folders.sh agree:
//   * order of the grid  = org.gnome.shell `app-picker-layout` (pages of {id: {position}}, apps and folders alike);
//   * folders            = org.gnome.desktop.app-folders (`folder-children`, and per folder `apps`, `categories`,
//                          `excluded-apps`, `name`, `translate`), the same membership rule as appDisplay.js FolderView.
// A `state` is {order: [id], folders: {id: {apps, categories, excluded, name, translate}}}: `order` lists the top level
// entries of the grid (an app id or a folder id), `folders[id].apps` the effective members of a folder in order. A state
// is never mutated: every edit returns a new one. `plan(before, after)` turns two states into the setting writes, written the
// way the Shell's FolderView does (addApp / removeApp / acceptDrop, createFolder) so the Shell reads them back unchanged.

const clone = state => ({
    order: [...state.order],
    folders: Object.fromEntries(Object.entries(state.folders).map(([id, f]) => [id, {...f, apps: [...f.apps]}])),
});

export const isFolder = (state, id) => Object.hasOwn(state.folders, id);

// Where an app or folder is: {where: 'grid', index} or {where: 'folder', folder, index}; null when it is nowhere.
export function locate(state, id) {
    const index = state.order.indexOf(id);
    if (index >= 0)
        return {where: 'grid', index};
    for (const [folder, f] of Object.entries(state.folders)) {
        const at = f.apps.indexOf(id);
        if (at >= 0)
            return {where: 'folder', folder, index: at};
    }
    return null;
}

// Takes `id` out of wherever it is; a folder left empty goes away (like FolderView.removeApp). Returns the removed
// folder's id, or null.
function detach(state, id) {
    const at = locate(state, id);
    if (!at)
        return null;
    if (at.where === 'grid') {
        state.order.splice(at.index, 1);
        return null;
    }
    const folder = state.folders[at.folder];
    folder.apps.splice(at.index, 1);
    if (folder.apps.length > 0)
        return null;
    delete state.folders[at.folder];
    state.order.splice(state.order.indexOf(at.folder), 1);
    return at.folder;
}

// Inserts before `beforeId` (null: at the end). An anchor that is not in the list falls back to the end.
function insertBefore(list, id, beforeId) {
    const at = beforeId === null ? -1 : list.indexOf(beforeId);
    if (at < 0)
        list.push(id);
    else
        list.splice(at, 0, id);
}

// `id` (an app or a folder of the grid) goes before `beforeId` in the grid; an app of a folder comes out of it.
export function moveInGrid(state, id, beforeId = null) {
    if (id === beforeId)
        return state;
    const next = clone(state);
    // The anchor folder is the one the app leaves and empties: the app takes its place.
    const at = locate(next, id);
    if (beforeId !== null && at?.where === 'folder' && at.folder === beforeId && next.folders[beforeId].apps.length === 1)
        beforeId = next.order[next.order.indexOf(beforeId) + 1] ?? null;
    detach(next, id);
    insertBefore(next.order, id, beforeId);
    return next;
}

// An app goes into folder `folderId`, before `beforeId` (null: last). It comes from the grid or from another folder.
export function intoFolder(state, appId, folderId, beforeId = null) {
    if (!isFolder(state, folderId) || isFolder(state, appId) || appId === folderId)
        return state;
    const next = clone(state);
    const at = locate(next, appId);
    if (at?.where === 'folder' && at.folder === folderId) {
        const apps = next.folders[folderId].apps;
        apps.splice(at.index, 1);
        insertBefore(apps, appId, beforeId);
        return next;
    }
    detach(next, appId);
    const folder = next.folders[folderId];
    if (!folder)
        return state; // the folder was the one that emptied: cannot happen when source and target differ
    insertBefore(folder.apps, appId, beforeId);
    folder.excluded = folder.excluded.filter(e => e !== appId);
    return next;
}

// Order within an open folder.
export const moveInFolder = (state, folderId, appId, beforeId = null) => intoFolder(state, appId, folderId, beforeId);

// An app comes out of its folder into the grid, before `beforeId` (null: last).
export function outOfFolder(state, appId, beforeId = null) {
    if (locate(state, appId)?.where !== 'folder')
        return state;
    return moveInGrid(state, appId, beforeId);
}

// Drop an app on another app: a folder takes the target's place and holds both (target first, like the Shell's
// createFolder: apps = [target, dragged]). `folderId` and `name` come from the caller (random id, best name).
export function createFolder(state, targetId, draggedId, folderId, name) {
    if (targetId === draggedId || isFolder(state, targetId) || isFolder(state, draggedId) || isFolder(state, folderId))
        return state;
    if (locate(state, targetId)?.where !== 'grid')
        return state;
    const next = clone(state);
    detach(next, draggedId);
    const place = next.order.indexOf(targetId);
    next.order.splice(place, 1, folderId);
    next.folders[folderId] = {apps: [targetId, draggedId], categories: [], excluded: [], name, translate: false};
    return next;
}

// What an app is dropped on, in the grid: another app makes a folder, a folder takes the app in.
export function dropOn(state, draggedId, targetId, newFolder) {
    if (draggedId === targetId)
        return state;
    if (isFolder(state, targetId))
        return intoFolder(state, draggedId, targetId);
    return createFolder(state, targetId, draggedId, newFolder.id, newFolder.name);
}

// The order after moving the entry at `from` so that it ends up at index `to` of the grid (the keyboard's Ctrl+arrow):
// index of the entry it must be placed before, or null for the end.
export function anchorForIndex(order, id, to) {
    const rest = order.filter(x => x !== id);
    const clamped = Math.max(0, Math.min(rest.length, to));
    return clamped >= rest.length ? null : rest[clamped];
}

// The name of a folder made of `apps`: the translated name of a category they all share (Shell.util_get_translated_folder_name
// of `<Category>.directory`, which is what the Shell's _findBestFolderName does), else `fallback`. `categoriesOf(app)` is a
// list; `translate(directory)` returns the translated name or null.
export function bestFolderName(apps, categoriesOf, translate, fallback) {
    const counter = new Map();
    const common = [];
    for (const app of apps) {
        for (const category of categoriesOf(app)) {
            const n = (counter.get(category) ?? 0) + 1;
            counter.set(category, n);
            if (category.length > 0 && n === apps.length)
                common.push(category);
        }
    }
    for (const category of common) {
        const name = translate(`${category}.directory`);
        if (name !== null && name !== undefined)
            return name;
    }
    return fallback;
}

// `app-picker-layout` pages for an order: linear positions, cut into pages of the sizes the saved layout had (the Shell
// keeps paging, the launcher scrolls: the last page takes the rest). Without any saved page, one page.
export function pagesFor(order, pageSizes) {
    const sizes = pageSizes.length > 0 ? pageSizes : [order.length];
    const pages = [];
    let start = 0;
    sizes.forEach((size, i) => {
        const end = i === sizes.length - 1 ? order.length : Math.min(order.length, start + size);
        const page = {};
        order.slice(start, end).forEach((id, n) => { page[id] = n; });
        pages.push(page);
        start = end;
    });
    return pages.filter((page, i) => i === 0 || Object.keys(page).length > 0);
}

// The writes that turn `before` into `after`:
//   layout:   the new order's pages (always, positions are cheap), via pagesFor();
//   folders:  {id: {apps, excluded, name, translate}} for every folder that is new or whose members changed;
//   removed:  ids of the folders to delete (reset their keys, drop them from folder-children);
//   children: the new `folder-children` (existing order kept, new ids appended, removed ones dropped) or null if unchanged.
// A category based folder (categories not empty) keeps an app that left it from coming back through its category: the
// app is added to `excluded`; an app that enters is taken off it (FolderView.removeApp / addApp).
export function plan(before, after, {pageSizes = [], children = Object.keys(before.folders)} = {}) {
    const folders = {};
    for (const [id, f] of Object.entries(after.folders)) {
        const was = before.folders[id];
        if (was && was.apps.length === f.apps.length && was.apps.every((a, i) => a === f.apps[i]))
            continue;
        let excluded = [...f.excluded];
        if (was) {
            const gone = was.apps.filter(a => !f.apps.includes(a));
            if (f.categories.length > 0)
                excluded.push(...gone.filter(a => !excluded.includes(a)));
            excluded = excluded.filter(a => !f.apps.includes(a));
        }
        folders[id] = {apps: [...f.apps], excluded, name: f.name, translate: f.translate, created: !was};
    }
    const removed = Object.keys(before.folders).filter(id => !(id in after.folders));
    const kept = children.filter(id => !removed.includes(id));
    const added = Object.keys(after.folders).filter(id => !(id in before.folders));
    const next = [...kept, ...added];
    return {
        layout: pagesFor(after.order, pageSizes),
        folders,
        removed,
        children: next.length === children.length && next.every((id, i) => id === children[i]) ? null : next,
    };
}
