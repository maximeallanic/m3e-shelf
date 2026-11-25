// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Sizes of the launcher, from Chromium's ash/app_list (AppListBubblePresenter, AppListBubbleView, the dense
// AppListConfig, the bubble apps page). No GNOME import, unit-tested. Every number is a token of the theme
// (component.launcher.*, contract/tokens/launcher.json) that lint L12 checks against this file: keep the names.

export const BUBBLE = {
    width: 640,
    widthNarrow: 544,
    narrowBelow: 1200,
    height: 688,
    margin: 8,
    topGap: 16,
    searchHeight: 48,
    searchInset: 12,
    sectionGap: 16,
    tileWidth: 80,
    tileHeight: 88,
    tileRowGap: 16,
    tileIcon: 48,
    columns: 5,
};

// Size of the bubble on a work area (the monitor minus the shelf): width by the work area's width, height shortened
// when the work area cannot hold it with the shelf's height and the gap above (AppListBubblePresenter::ComputeBubbleSize).
// `shelf`: the shelf's height (the monitor's minus the work area's).
export function bubbleSize(work, shelf) {
    const width = work.width < BUBBLE.narrowBelow ? BUBBLE.widthNarrow : BUBBLE.width;
    const room = work.height - shelf - BUBBLE.topGap;
    const height = work.height < BUBBLE.height + shelf + BUBBLE.topGap ? room : BUBBLE.height;
    return {width, height: Math.max(0, height)};
}

// Folders: the Pixel Launcher's open folder look (Launcher3 dimens.xml folder_blur_radius 20dp, in the theme's px at the app
// icon's size: 20 dp x tileIcon / 60.67 dp). Checked against component.launcher.folder-blur-radius (lint L12).
// `duration`: ChromeOS's folder transition (ash app_list_folder_view.cc:92, 250 ms, FAST_OUT_SLOW_IN), component.launcher.folder-duration.
export const FOLDER = {
    blurRadius: 20,
    duration: 250,
    iconDp: 182 / 3, // the phone's app icon, 182 px at density 3 (m3e-motion folder-geometry.js)
};

// The blur radius of the rest of the launcher behind an open folder, in logical px, for an icon of `icon` px.
export const folderBlur = icon => Math.round(FOLDER.blurRadius * icon / FOLDER.iconDp);
