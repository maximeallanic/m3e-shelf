// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the banners' placement on the ChromeOS layout (bannerPlacement.js). No GNOME import, unit-tested
// (tests/bannerLogic.test.mjs). Values are Chromium's (ash/system/notification_center/ash_message_popup_collection.cc,
// ui/message_center/public/cpp/message_center_constants.h, revision e33b88cc0c91); the theme's tokens carry the same
// numbers (component.shelf.notification-*, lint L12 compares POPUP_GAP).

// kMarginBetweenPopups on ChromeOS: the gap between two popups, and between a popup and an open shelf bubble
// (NotifierCollisionHandler::CalculateBaselineOffset: bubble height + kMarginBetweenPopups).
export const POPUP_GAP = 8;

// How far up a banner must move so that its bottom edge clears every obstacle by that obstacle's gap (0 when it already
// does). Positions are stage coordinates; `binBottom` is where the banner rests; `obstacles`: [{top, gap} | null], the
// top of an open bubble or of the hotseat and the gap to keep above it.
// `binTop` (with `minTop`, the top of the work area): the banner never rises off the screen: over a bubble as tall as the work
// area (calendar, notifications and quick settings in one) it stays on screen and overlaps the bubble, as Chromium's
// popups do when no room is left above it.
export function bubbleLift({binBottom, binTop = null, minTop = 0, obstacles}) {
    const rooms = obstacles.filter(Boolean).map(o => o.top - o.gap);
    if (rooms.length === 0)
        return 0;
    const room = Math.min(...rooms);
    const lift = binBottom > room ? room - binBottom : 0;
    return binTop === null ? lift : Math.max(lift, Math.min(0, minTop - binTop));
}

// The offset a banner starts from, along x: one width towards the edge it is anchored to (MessagePopupCollection::
// AddPopup: start_bounds = bounds + (IsFromLeft ? -1 : 1) * width). Chromium anchors left only for a left shelf or
// RTL (GetPopupOriginX), and its slide offset follows the shelf alignment, not the direction: in RTL the popup would
// slide from the inside. Here the slide always comes from the edge the banner is anchored to, so RTL mirrors it.
export function slideFrom({width, rtl}) {
    return rtl ? -width : width;
}

// What an OSD box (volume, brightness) makes of itself for a banner: ChromeOS stacks, from the shelf up, the slider bubble
// and then the popups, a margin between them (ash_message_popup_collection.cc, CalculateBaselineOffset: slider height +
// kMarginBetweenPopups). `top` is the box's top edge on the stage, null while no OSD is shown.
export function osdObstacle(top) {
    return Number.isFinite(top) ? {top, gap: POPUP_GAP} : null;
}

// How far up the OSD's own box must move to clear the shelf (or the hotseat above it): same rule as a banner, whose rest
// position it shares (the theme's distances to the shelf are the same, component.shelf.notification-bottom). `restBottom`
// is where the box rests (stage y), `shelfTop` the top edge of the shelf's box, null when there is none on that monitor,
// `gap` the distance to keep above it. Returns the translation up, as a positive number of pixels.
export function osdRise({restBottom, shelfTop, gap}) {
    if (!Number.isFinite(shelfTop))
        return 0;
    return Math.max(0, restBottom - (shelfTop - gap));
}
