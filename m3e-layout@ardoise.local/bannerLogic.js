// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the banners' placement on the ChromeOS layout (bannerPlacement.js). No GNOME import, unit-tested
// (tests/bannerLogic.test.mjs). Values are Chromium's (ash/system/notification_center/ash_message_popup_collection.cc,
// ui/message_center/public/cpp/message_center_constants.h, revision e33b88cc0c91); the theme's tokens carry the same
// numbers (component.shelf.notification-*, lint L12 compares POPUP_GAP).

// kMarginBetweenPopups on ChromeOS: the gap between two popups, and between a popup and an open shelf bubble
// (NotifierCollisionHandler::CalculateBaselineOffset: bubble height + kMarginBetweenPopups).
export const POPUP_GAP = 8;

// How far up a banner must move so that its bottom edge stands POPUP_GAP above the top of an open bubble (0 when it
// already clears it). Positions are stage coordinates; `binBottom` is where the banner rests, `bubbleTop` the top of
// the bubble (null: no bubble open).
export function bubbleLift({binBottom, bubbleTop, gap = POPUP_GAP}) {
    if (bubbleTop === null || bubbleTop === undefined)
        return 0;
    const room = bubbleTop - gap;
    return binBottom > room ? room - binBottom : 0;
}

// The offset a banner starts from, along x: one width towards the edge it is anchored to (MessagePopupCollection::
// AddPopup: start_bounds = bounds + (IsFromLeft ? -1 : 1) * width). Chromium anchors left only for a left shelf or
// RTL (GetPopupOriginX), and its slide offset follows the shelf alignment, not the direction: in RTL the popup would
// slide from the inside. Here the slide always comes from the edge the banner is anchored to, so RTL mirrors it.
export function slideFrom({width, rtl}) {
    return rtl ? -width : width;
}

// The topmost visible bubble: the smallest `top` of the open ones (null when none).
export function bubbleTopOf(tops) {
    const open = tops.filter(t => t !== null && t !== undefined);
    return open.length ? Math.min(...open) : null;
}
