// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the notification indicators of the shelf's status area (notificationStatus.js): which notifications get
// an icon, what the counter shows, how numbers and names are formatted. No GNOME import, unit-tested
// (tests/notificationLogic.test.mjs). Values are Chromium's (ash/system/unified/notification_icons_controller.cc,
// notification_counter_view.cc/.h; revision e33b88cc0c91); the theme's tokens carry the same numbers
// (component.shelf.notification-max-icons, -max-count, -icons-min-display, lint L12).

export const MAX_ICONS = 2;               // kMaxNotificationIconsShown (notification_icons_controller.cc:46)
export const MAX_COUNT = 9;               // kTrayNotificationMaxCount (notification_counter_view.h:30, used at notification_counter_view.cc:96,166): more shows the plus
export const ICONS_MIN_DISPLAY = 768;     // kIconsViewDisplaySizeThreshold (notification_icons_controller.cc:43): below it the counter alone shows the total

// A notification gets an icon only when it is pinned or a critical warning (ShouldShowNotification, :52-83): in GNOME terms a
// resident notification (it stays until the user dismisses it) or one of critical urgency.
export const qualifies = n => Boolean(n.resident || n.critical);

// What the indicators show. `notifications`: every notification the list shows, oldest first, as {id, resident,
// critical}. `quiet`: do not disturb. `longSide`: the primary monitor's longest side in logical pixels.
// Returns {dnd, icons: [notification], counter: null | {value, plus, total}}; icons run oldest -> newest (the newest
// last, next to the counter: UpdateNotificationIcons gives the newest pinned notification the last item).
export function plan({notifications, quiet, longSide}) {
    const total = notifications.length;
    if (quiet)
        return {dnd: true, icons: [], counter: null};
    const iconsVisible = longSide >= ICONS_MIN_DISPLAY;
    const icons = iconsVisible
        ? notifications.filter(qualifies).slice(-MAX_ICONS)
        : [];
    const count = icons.length > 0 ? total - icons.length : total;
    if (count <= 0)
        return {dnd: false, icons, counter: null};
    return {dnd: false, icons, counter: {value: Math.min(count, MAX_COUNT + 1), plus: count > MAX_COUNT, total: count}};
}

// BCP 47 tag of the user's language from GLib.get_language_names()[0] ("fr_FR.UTF-8@euro" -> "fr-FR"; "C" -> undefined,
// the engine's default).
export function localeTag(name) {
    const base = String(name ?? '').split(/[.@]/)[0].replace('_', '-');
    return base === '' || base === 'C' || base === 'POSIX' ? undefined : base;
}

// A number in the user's digits (Arabic-Indic, Devanagari... as the locale says), never a fixed digit set.
export function formatNumber(n, tag) {
    try {
        return new Intl.NumberFormat(tag).format(n);
    } catch (e) {
        return new Intl.NumberFormat().format(n);
    }
}

// Items of a list joined as the user's language does (Intl.ListFormat), empty items dropped.
export function joinList(items, tag) {
    const kept = items.filter(s => s);
    try {
        return new Intl.ListFormat(tag, {style: 'long', type: 'conjunction'}).format(kept);
    } catch (e) {
        return kept.join(', ');
    }
}

// The accessible name (the count in words, through the catalog's plural forms). `t`: {ngettext, _}; `titles`:
// the icons' notification titles.
export function accessibleName(state, titles, t, tag) {
    if (state.dnd)
        return t._('Do not disturb');
    const parts = [];
    if (state.icons.length > 0)
        parts.push(t.ngettext('%s important notification', '%s important notifications', state.icons.length)
            .replace('%s', formatNumber(state.icons.length, tag)), ...titles);
    if (state.counter) {
        const n = state.counter.total;
        parts.push(state.icons.length > 0
            ? t.ngettext('%s other notification', '%s other notifications', n).replace('%s', formatNumber(n, tag))
            : t.ngettext('%s notification', '%s notifications', n).replace('%s', formatNumber(n, tag)));
    }
    return joinList(parts, tag);
}
