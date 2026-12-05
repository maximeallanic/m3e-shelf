// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
// Which entry of a per-monitor JSON setting (panel-element-positions...) a monitor reads. No GNOME import, unit-tested
// (tests/monitorEntry.test.js).
//
// The entries are keyed by monitor id (vendor-serial) or, from a preset, by index; panelSettings.adjustMonitorSettings turns an index
// key into the id of the monitor that had that index at the time, and drops the index key. A monitor that arrives later (a dock
// plugged in as the Shell starts, an external monitor that becomes the primary one) then matches nothing, and read Zorin's own
// defaults: the apps at the left, GNOME's Activities button back, no launcher button (seen on the ChromeOS layout, 2026-12-05).
// When the setting is synced across monitors (the schema's `...-monitors-sync`, which the preset turns on), a monitor with no
// entry of its own reads the shared one: the entry of the first monitor that has one.
export function monitorEntry(entries, {id, index, availableId, sync, fallback}) {
    const own = entries[id] || entries[index] || entries[availableId];
    if (own)
        return own;
    if (sync) {
        const shared = Object.values(entries).find(Boolean);
        if (shared)
            return shared;
    }
    return fallback;
}
