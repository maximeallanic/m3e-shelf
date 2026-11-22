// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the status bubble's height (statusBubble.js): the bubble stacks the notification list, the calendar and
// the quick settings in one card that must fit the work area; what yields first is the notification list (it scrolls),
// then whatever the Shell's own scrolling (qsScroll.js) cuts. No GNOME import, unit-tested (tests/statusBubbleLogic.test.mjs).
// All lengths are in the same unit (actor pixels).

// The notification list never shrinks below this (a card and a half of the Shell's list, logical px): below it the
// bubble overflows and the quick settings' own scrolling takes the rest, rather than leaving a slit of list.
export const LIST_MIN = 120;

// The largest height the notification list may take: what the card's content may hold (`available`, the card's own
// max-height, or null when none is set) minus what the other cards need at their natural height. Null `available`
// leaves the list unbounded (the list then grows with its notifications, the work area bounds the whole popup).
export function listMax({available, others, min = LIST_MIN}) {
    if (available == null || !Number.isFinite(available) || available <= 0)
        return null;
    return Math.max(min, Math.floor(available - others));
}

// The card's content height when nothing bounds it: the work area less a gap above the shelf and one at the top.
export function contentLimit({workAreaHeight, gap, chrome}) {
    return workAreaHeight - 2 * gap - chrome;
}
