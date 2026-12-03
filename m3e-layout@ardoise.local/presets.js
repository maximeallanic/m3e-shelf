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
    // The clock is a button of its own (calendar menu), next to the quick settings button (user, 2026-12-03).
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
    // Geometry of Chromium's ash::ShelfConfig (clamshell, dense): shelf 48, app button 48 with a 36 icon (padding 6), 8 between
    // buttons (margin 4 on each side), launcher button 36 with its 20 glyph. Each number is a token of the theme
    // (component.shelf.*, contract/tokens/shelf.json); lint L12 and delivery/shelf_build.sh check them.
    'panel-size': ['i', 48],
    'appicon-padding': ['i', 6],
    'appicon-margin': ['i', 4],
    'showapps-button-size': ['i', 36],
    'showapps-icon-size': ['i', 20],
    // The glyph of the launcher key printed on the keyboard: a dot inside a ring (ash/resources/vector_icons/
    // ks_launcher.icon). Other keyboards: m3e-launcher-everything (the "G" of the "Everything button", campbell_hero.icon)
    // or m3e-launcher-ring (the plain ring), both in img/ of the taskbar.
    'showapps-glyph': ['s', 'm3e-launcher-dot'],
    'stockgs-keep-top-panel': ['b', false],
    'stockgs-keep-dash': ['b', false],
    'show-favorites': ['b', true],
    'show-running-apps': ['b', true],
    'show-favorites-all-monitors': ['b', true],
    'group-apps': ['b', true],
    'group-apps-use-launchers': ['b', false],
    'multi-monitors': ['b', false],
    'dot-style-focused': ['s', 'CILIORA'],
    'dot-style-unfocused': ['s', 'CILIORA'],
    'click-action': ['s', 'CYCLE-MIN'],
    'activate-single-window': ['b', true],
    'intellihide': ['b', false],
    'peek-mode': ['b', true],
    'show-tooltip': ['b', true],
    'show-window-previews': ['b', true],
    'window-preview-size': ['i', 200],
    // The taskbar paints a background of its own on its container (transparency.js, inline style: the sheet cannot beat it)
    // over the theme's background layer, which carries the shelf's tint, blur and shadow and fades with the overview: none.
    'trans-use-custom-opacity': ['b', true],
    'trans-panel-opacity': ['d', 0],
};
