// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Pure rules of the calendar's fold to the current week (calendarFold.js, statusBubble.js): when the month no longer leaves the
// notification list its minimum, the calendar shows only the week of the selected date. No GNOME import, unit-tested
// (tests/calendarFoldLogic.test.mjs). All lengths are in the same unit (actor pixels).

// Whether the calendar must be folded: with the month shown, the card's content (`available`) holds the unfolded calendar and
// the rest of the bubble (quick settings) and still leaves the list `min`. `available` null (no bound on the card): never.
export function foldNeeded({available, calendar, rest, min}) {
    if (available == null || !Number.isFinite(available) || available <= 0)
        return false;
    return available - (calendar + rest) < min;
}

// Index (0-based) of the week row that holds `date` among the calendar's days, 7 per row in the order the Shell lays them out
// (the first day of the week being the locale's: the grid is the Shell's, this only counts). `days`: dates in grid order;
// `same(a, b)`: whether two dates are the same day. -1 when the date is not in the grid.
export function weekRow(days, date, same) {
    const i = days.findIndex(d => same(d, date));
    return i < 0 ? -1 : Math.floor(i / 7);
}

// What the fold takes off the calendar's height: every row but one.
export function foldDelta({rows, rowHeight}) {
    return Math.max(0, rows - 1) * rowHeight;
}
