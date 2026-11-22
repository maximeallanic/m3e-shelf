// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Settings of the hotseat (the ChromeOS shelf in tablet mode), written into Zorin Taskbar's schema while tablet mode is
// on and put back afterwards. No GNOME import, unit-tested (tests/hotseatPreset.test.js).
//   - panel-sizes: the shelf is taller (larger touch targets, larger icons: the taskbar derives the icon size from it);
//   - intellihide on, hiding from windows: windows are always maximized in tablet mode, so the hotseat hides over an
//     app, shows on the home screen (overview, empty desktop) and is revealed by a swipe up from the bottom edge;
//   - no pointer reveal, no reveal on notification: the hotseat is a touch surface;
//   - the launcher button leaves the shelf (the home gesture replaces it), the status area stays.

// ash::ShelfConfig, tablet mode, not dense: the hotseat's buttons are 56 with 44 icons (padding 6); the shelf is 48 (presets.js).
// Tokens component.shelf.hotseat-height / hotseat-icon, checked by lint L12.
export const HOTSEAT_SIZE = 56;
export const HOTSEAT_ICON_PADDING = 6;

// panel-element-positions (JSON of presets.js ELEMENTS) with the launcher button hidden. The elements come from the
// shelf's current value, so a user's own layout of the other elements is kept.
export function hotseatElements(json) {
    const all = JSON.parse(json);
    for (const list of Object.values(all)) {
        for (const e of list) {
            if (e.element === 'showAppsButton')
                e.visible = false;
        }
    }
    return JSON.stringify(all);
}

// key -> [GVariant type string, value], from the current values of the schema (`current(key)` returns the JSON text
// of the two JSON keys). `monitor`: the index the shelf's size is keyed by (panel-sizes).
export function hotseatPreset(current, monitor) {
    return {
        'panel-sizes': ['s', JSON.stringify({[monitor]: HOTSEAT_SIZE})],
        'appicon-padding': ['i', HOTSEAT_ICON_PADDING],
        'panel-element-positions': ['s', hotseatElements(current('panel-element-positions'))],
        'intellihide': ['b', true],
        'intellihide-hide-from-windows': ['b', true],
        'intellihide-behaviour': ['s', 'ALL_WINDOWS'],
        'intellihide-use-pointer': ['b', false],
        'intellihide-show-on-notification': ['b', false],
    };
}

// What to write back: the snapshot of the keys the preset changed (key -> [type, value]).
export const snapshotOf = (preset, read) => Object.fromEntries(Object.keys(preset).map(k => [k, read(k)]));

// A key in the snapshot that is not in the preset is ignored (a snapshot written by a newer version).
export function restoreEntries(snapshot, preset) {
    return Object.entries(snapshot ?? {}).filter(([k]) => k in preset);
}
