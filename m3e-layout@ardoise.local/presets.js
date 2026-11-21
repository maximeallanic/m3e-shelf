// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later (same licence as the Zorin Taskbar code it configures).
//
// Settings of the ChromeOS layout, applied to the schema of Zorin Taskbar (org.gnome.shell.extensions.zorin-taskbar).
// Zorin's own "Windows icons" preset (zorin-appearance-layouts-shell-core 4.5.5, GPL-2) is the model of the behaviour
// keys; Zorin's ChromeOS preset belongs to the paid Pro layouts, which are not published, so the placement keys below
// are written from the documented behaviour of that layout (launcher bottom-left, centred apps, status area
// bottom-right) and the schema of the taskbar, not copied from Zorin.

// panel-element-positions: JSON {<monitor id or index>: [{element, visible, position}]}. '{}' means "defaults for
// every monitor"; the "0" index key is read through panelSettings.getPanelElementPositions (monitor index fallback).
const ELEMENTS = [
    {element: 'showAppsButton', visible: true, position: 'stackedTL'},
    {element: 'activitiesButton', visible: false, position: 'stackedTL'},
    {element: 'leftBox', visible: false, position: 'stackedTL'},
    {element: 'taskbar', visible: true, position: 'centerMonitor'},
    {element: 'centerBox', visible: false, position: 'stackedBR'},
    {element: 'rightBox', visible: true, position: 'stackedBR'},
    {element: 'systemMenu', visible: true, position: 'stackedBR'},
    {element: 'dateMenu', visible: true, position: 'stackedBR'},
    {element: 'desktopButton', visible: false, position: 'stackedBR'},
];

// key -> [GVariant type string, value]
export const CHROMEOS = {
    'panel-position': ['s', 'BOTTOM'],
    'panel-element-positions': ['s', JSON.stringify({0: ELEMENTS})],
    'panel-element-positions-monitors-sync': ['b', true],
    'panel-positions': ['s', '{}'],
    'panel-lengths': ['s', '{}'],
    'panel-sizes': ['s', '{}'],
    'panel-size': ['i', 48],
    'stockgs-keep-top-panel': ['b', false],
    'stockgs-keep-dash': ['b', false],
    'show-favorites': ['b', true],
    'show-running-apps': ['b', true],
    'show-favorites-all-monitors': ['b', true],
    'group-apps': ['b', true],
    'group-apps-use-launchers': ['b', false],
    'multi-monitors': ['b', false],
    'dot-style-focused': ['s', 'CILIORA'],
    'dot-style-unfocused': ['s', 'DOTS'],
    'click-action': ['s', 'CYCLE-MIN'],
    'activate-single-window': ['b', true],
    'intellihide': ['b', false],
    'peek-mode': ['b', true],
    'show-tooltip': ['b', true],
    'show-window-previews': ['b', true],
    'window-preview-size': ['i', 200],
};
