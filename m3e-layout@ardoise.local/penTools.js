// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The six tools of the pen menu, what each does, and why it is there. Functional reference: ChromeOS's stylus tools
// (ash/system/palette: PaletteToolId CREATE_NOTE, LASER_POINTER, MAGNIFY, ENTER_CAPTURE_MODE) and Android's stylus actions
// (note-taking role and the screen-capture shortcuts); the menu around them is ours.
//   annotate    draw on the screen over the windows; nothing is kept unless a screenshot is taken (penAnnotate.js)
//   screenshot  the Shell's own screenshot UI, on the whole screen (Main.screenshotUI)
//   region      the same UI on a selection, the stylus's natural drag
//   notebook    the user's handwriting app (Rnote by default), or an offer to install it from the software centre
//   magnifier   the Shell's screen magnifier (a11y), for reading small print a stylus points at
//   laser       a fading red trail that follows the pen, for presenting (penLaser.js)
// Strings go through the extension's catalog; the code never compares them.
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Handwriting apps, best first. Rnote: GTK 4 + libadwaita, pressure and tilt, Flathub (not in Debian's archive).
// Xournal++: in Debian, GTK 3. The first installed one opens; the key `pen-notebook-app` puts another first.
export const NOTEBOOK_APPS = ['com.github.flxzt.rnote', 'com.github.xournalpp.xournalpp'];
const MAGNIFIER_SCHEMA = 'org.gnome.desktop.a11y.applications';

export function notebookCandidates(preferred) {
    return [...new Set([preferred, ...NOTEBOOK_APPS].filter(Boolean))];
}

export function findNotebook(preferred) {
    const apps = Shell.AppSystem.get_default();
    for (const id of notebookCandidates(preferred)) {
        const app = apps.lookup_app(`${id}.desktop`);
        if (app)
            return app;
    }
    return null;
}

// `_`: the catalog's gettext. Returns [{id, icon, label}] in ring order.
export function toolList(_, {notebookInstalled}) {
    return [
        {id: 'annotate', icon: 'document-edit-symbolic', label: _('Annotate')},
        {id: 'screenshot', icon: 'screenshot-ui-display-symbolic', label: _('Screenshot')},
        {id: 'region', icon: 'screenshot-ui-area-symbolic', label: _('Capture a region')},
        {id: 'notebook', icon: 'accessories-text-editor-symbolic', label: notebookInstalled ? _('Notebook') : _('Install a notebook app')},
        {id: 'magnifier', icon: 'zoom-in-symbolic', label: _('Magnifier')},
        {id: 'laser', icon: 'laser-pointer-symbolic', label: _('Laser pointer')},
    ];
}

// The Shell's screenshot UI, on the whole screen or on a selection. The Shell's own keybindings choose the mode through
// these two buttons (screenshot.js, ScreenshotUI): there is no public call for it.
export async function openScreenshot(mode) {
    const ui = Main.screenshotUI;
    await ui.open();
    if (mode === 'screen' && ui._screenButton)
        ui._screenButton.checked = true;
    else if (mode === 'region' && ui._selectionButton)
        ui._selectionButton.checked = true;
}

export function toggleMagnifier() {
    const source = Gio.SettingsSchemaSource.get_default();
    if (!source?.lookup(MAGNIFIER_SCHEMA, true))
        return false;
    const settings = new Gio.Settings({schema_id: MAGNIFIER_SCHEMA});
    settings.set_boolean('screen-magnifier-enabled', !settings.get_boolean('screen-magnifier-enabled'));
    return true;
}

// The notebook app, or the software centre on the app's page when none is installed (an appstream: link, never a path).
export function openNotebook(preferred) {
    const app = findNotebook(preferred);
    if (app) {
        app.activate();
        return true;
    }
    const id = notebookCandidates(preferred)[0];
    try {
        Gio.AppInfo.launch_default_for_uri(`appstream://${id}`, global.create_app_launch_context(0, -1));
    } catch (e) {
        console.warn(`m3e-layout: no software centre handles appstream://${id}: ${e.message}`);
        return false;
    }
    return true;
}
