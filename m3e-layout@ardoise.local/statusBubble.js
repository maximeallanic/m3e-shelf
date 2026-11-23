// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// One status button, one bubble (ChromeOS's unified system tray bubble: notifications, calendar and quick settings in one
// panel, opened from one button at the shelf's end corner). The Shell has two buttons with a menu each, the clock's
// (dateMenu: notification list + calendar + events) and the quick settings'; on the ChromeOS layout this module makes them one,
// without a copy and without replacing a method of the Shell's menus:
//   - the button (named by the extension's catalog, as it holds the three): the quick settings button (statusArea.quickSettings) takes the clock's box (indicators of the notifications
//     and the clock) next to its own indicators, in a row; the clock's button stays in the panel, empty and hidden (the layout
//     preset hides it, presets.js), so a click, a touch or the keyboard on the pill is one target and one menu;
//   - the bubble: two columns in the quick settings menu's card (2026-11-23, « le calendrier prend trop de place »): the
//     first holds the clock menu's notification list above its calendar (the very actors, moved), the second the quick
//     settings' grid and sliders, full height. The first column is a box of this module put before the grid in the
//     card, which is laid out horizontally while the layout lives (Clutter mirrors the order in RTL: the notifications
//     are at the start side). The quick settings' own code (the submenu overlay bound to the grid, qsScroll.js wrapping
//     the grid in a scroll view) is untouched: only a sibling is added and the card's orientation turned;
//   - the entry points: Super+N (toggle-message-tray) and Super+S call Main.panel.toggleCalendar / toggleQuickSettings, and the
//     notification code calls Main.panel.closeCalendar when one is activated: all three now act on the one menu;
//   - the height: the card is bounded by the work area (qsScroll.js sets its max-height; without it the work area less the
//     gaps); the notification list takes what the calendar leaves of it in its column (statusBubbleLogic.js), and scrolls,
//     so it shrinks first; the grid's column is as tall as the card (the grid scrolls in its own view when it alone is too tall);
//   - the overview closes the bubble (the menu's own state drives the button's selected state);
//   - disabling puts every actor, signal, class and method back where the Shell had it (the clock's menu is whole again).
// Do-not-disturb is the quick settings' tile (as ChromeOS's), the lock and power buttons stay in the quick settings' header,
// and the media controls (GNOME has none in these menus) are not added. The Pixel layout is never touched: this class only
// lives while the ChromeOS layout does (extension.js).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CalendarFold} from './calendarFold.js';
import {foldNeeded} from './calendarFoldLogic.js';
import {LIST_MIN, contentLimit, listMax} from './statusBubbleLogic.js';

export const SINGLE_CLASS = 'm3e-shelf-status-single';   // on the pill: one button
export const BUBBLE_CLASS = 'm3e-status-bubble';         // on the card (the quick settings menu's box)
export const NOTIFICATIONS_CLASS = 'm3e-bubble-notifications';
export const CALENDAR_CLASS = 'm3e-bubble-calendar';
export const START_COLUMN_CLASS = 'm3e-bubble-column-start';   // the notifications and calendar column
export const END_COLUMN_CLASS = 'm3e-bubble-column-end';       // the quick settings' column (the grid's slot)
const ROW_CLASS = 'm3e-status-pill-row';
const GAP = 8;   // logical px kept above the shelf and at the top when nothing else bounds the card

const scaleFactor = () => St.ThemeContext.get_for_stage(global.stage).scale_factor;

export class StatusBubble {
    // `t`: {_} of the extension's catalog.
    constructor(t) {
        const area = Main.panel.statusArea;
        const qs = this._qs = area.quickSettings;
        const dm = this._dm = area.dateMenu;
        const menu = this._menu = qs?.menu;
        const clockBox = dm?.get_first_child();
        const messages = this._messages = dm?._messageList;
        const bin = this._bin = messages?.get_parent()?.get_parent();
        if (!menu?._grid || !menu.box || !qs._indicators || !clockBox || !bin || bin.get_parent() !== dm.menu.box) {
            console.warn('m3e-layout: status bubble: the quick settings or clock menu has not the expected tree, left as it is');
            this._qs = null;
            return;
        }
        this._hbox = messages.get_parent();
        this._messagesIndex = this._hbox.get_children().indexOf(messages);
        this._binIndex = dm.menu.box.get_children().indexOf(bin);
        this._clockBox = clockBox;
        this._ids = [];
        this._fitId = 0;
        this._lastMax = undefined;
        this._userUnfolded = false;   // the month was asked for: it stays until the bubble closes
        this._openedAt = 0;

        // The pill: indicators of the quick settings, then the clock's box, in one row (ButtonBox lays out its first child only).
        const row = this._row = new St.BoxLayout({style_class: ROW_CLASS, y_expand: true});
        qs.remove_child(qs._indicators);
        dm.remove_child(clockBox);
        row.add_child(qs._indicators);
        row.add_child(clockBox);
        qs.add_child(row);
        qs.add_style_class_name(SINGLE_CLASS);
        this._name = qs.accessible_name;
        qs.accessible_name = t._('Notifications, calendar and quick settings');

        // The bubble: notifications above the calendar in a first column, the quick settings' grid (or its scroll view) in the
        // second, the card laid out in a row.
        const box = menu.box;
        const slot = this._gridSlot();
        const at = Math.max(0, box.get_children().indexOf(slot));
        const column = this._column = new St.BoxLayout({style_class: START_COLUMN_CLASS, orientation: Clutter.Orientation.VERTICAL,
            y_expand: true});
        this._hbox.remove_child(messages);
        dm.menu.box.remove_child(bin);
        messages.add_style_class_name(NOTIFICATIONS_CLASS);
        bin.add_style_class_name(CALENDAR_CLASS);
        column.add_child(messages);
        column.add_child(bin);
        box.insert_child_at_index(column, at);
        slot.add_style_class_name(END_COLUMN_CLASS);
        this._orientation = box.orientation;
        box.orientation = Clutter.Orientation.HORIZONTAL;
        box.add_style_class_name(BUBBLE_CLASS);
        messages.setCaptureContainer(menu.actor);
        // The calendar stays compact: the big date header repeats the pill's clock, the month's own header names the month.
        this._dateShown = dm._date.visible;
        dm._date.visible = false;

        // The calendar folds to the current week when the month leaves the list no room (calendarFold.js).
        this._fold = new CalendarFold(dm._calendar, {
            onUnfold: () => {
                this._userUnfolded = true;
                this._fold.unfold(true);
            },
            onSettled: () => this._queueFit(),
        });

        // What the clock menu did when it opened: today selected.
        this._ids.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (open) {
                this._userUnfolded = false;
                this._openedAt = GLib.get_monotonic_time();
                this._opened();
            }
            this._queueFit();
        })]);
        for (const actor of [bin, messages, menu._grid, box])
            this._ids.push([actor, actor.connect('notify::height', () => this._queueFit())]);
        this._ids.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queueFit())]);
        // The overview takes the stage's grab and the key focus and says nothing to an open menu: nothing in the Shell closes it, so
        // the bubble stayed open under (over) the overview and its button kept the selected state the open menu holds. A bubble
        // gives way to the overview, as the launcher's does (launcher.js _connectClosers), and the button follows its menu's state.
        this._ids.push([Main.overview, Main.overview.connect('showing', () => menu.close(BoxPointer.PopupAnimation.FULL))]);

        // Super+N, Super+S and the notification code's closeCalendar() act on the one menu.
        const panel = this._panel = Main.panel;
        panel.toggleCalendar = () => panel.toggleQuickSettings();
        panel.closeCalendar = () => panel.closeQuickSettings();
        if (menu.isOpen)
            this._queueFit();
    }

    destroy() {
        if (!this._qs)
            return;
        if (this._fitId)
            global.compositor.get_laters().remove(this._fitId);
        this._fitId = 0;
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        const panel = this._panel;
        delete panel.toggleCalendar;
        delete panel.closeCalendar;
        const {_qs: qs, _dm: dm, _menu: menu, _messages: messages, _bin: bin, _row: row} = this;
        menu.close(false);
        this._fold.destroy();

        const box = menu.box;
        box.remove_style_class_name(BUBBLE_CLASS);
        box.orientation = this._orientation;
        this._gridSlot().remove_style_class_name(END_COLUMN_CLASS);
        this._column.remove_child(messages);
        this._column.remove_child(bin);
        box.remove_child(this._column);
        this._column.destroy();
        this._column = null;
        messages.remove_style_class_name(NOTIFICATIONS_CLASS);
        bin.remove_style_class_name(CALENDAR_CLASS);
        messages.style = null;
        messages.setCaptureContainer(dm.menu.actor);
        dm._date.visible = this._dateShown;
        this._hbox.insert_child_at_index(messages, this._messagesIndex);
        dm.menu.box.insert_child_at_index(bin, this._binIndex);

        qs.remove_style_class_name(SINGLE_CLASS);
        qs.accessible_name = this._name;
        row.remove_child(qs._indicators);
        row.remove_child(this._clockBox);
        qs.remove_child(row);
        qs.add_child(qs._indicators);
        dm.add_child(this._clockBox);
        row.destroy();
        this._qs = null;
    }

    // The card's child that holds the quick settings grid: the grid itself, or the scroll view qsScroll.js wraps it in.
    _gridSlot() {
        const box = this._menu.box;
        let slot = this._menu._grid;
        while (slot.get_parent() && slot.get_parent() !== box)
            slot = slot.get_parent();
        return slot;
    }

    // Opening the clock menu selected today; the calendar is part of this bubble now.
    _opened() {
        const dm = this._dm;
        const now = new Date();
        dm._calendar.setDate(now);
        dm._date.setDate(now);
        dm._eventsItem.setDate(now);
    }

    // Once the layout of the frame is done (the sizes it reads are the laid-out ones).
    _queueFit() {
        if (this._fitId || !this._qs)
            return;
        this._fitId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._fitId = 0;
            this._fit();
            return GLib.SOURCE_REMOVE;
        });
    }

    // The notification list's bound: the card's content height less the calendar, in the same column (with its margins).
    _fit() {
        const {_menu: menu, _messages: messages, _bin: bin} = this;
        if (!this._qs || !menu.isOpen)
            return;
        const scale = scaleFactor();
        const node = menu.box.get_theme_node();
        let available = node.get_max_height();
        if (!(available > 0)) {
            const monitor = Main.layoutManager.findMonitorForActor(menu.box) ?? Main.layoutManager.primaryMonitor;
            const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
            const chrome = menu._boxPointer.get_preferred_height(-1)[1] - menu.box.get_preferred_height(-1)[1];
            available = contentLimit({workAreaHeight: area.height, gap: GAP, chrome}) -
                (node.get_vertical_padding() + node.get_border_width(St.Side.TOP) + node.get_border_width(St.Side.BOTTOM));
        }
        // Clutter's preferred height of an actor already includes its margins.
        const bound = a => a.get_preferred_height(-1)[1];
        // The calendar folds to the week when, month shown, the list would fall under its minimum; the month the user asked for stays.
        if (this._fold.busy)
            return;
        const delta = this._fold.delta();
        if (delta > 0) {
            const month = bound(bin) + (this._fold.folded ? delta : 0);
            const fold = !this._userUnfolded && foldNeeded({available, calendar: month, rest: 0, min: LIST_MIN});
            if (fold !== this._fold.folded) {
                // Right after the opening the bubble is not shown yet: no animation then.
                const animate = GLib.get_monotonic_time() - this._openedAt > 400000;
                if (fold)
                    this._fold.fold(animate);
                else
                    this._fold.unfold(animate);
                return;   // the layout changes: fitted again once the fold has settled (onSettled)
            }
        }
        const others = bound(bin);
        const max = listMax({available, others});
        // St's max-height bounds the content box: the list's own padding, border and margins come on top of it.
        const listNode = messages.get_theme_node();
        const frame = listNode.get_vertical_padding() + listNode.get_border_width(St.Side.TOP) + listNode.get_border_width(St.Side.BOTTOM) +
            listNode.get_margin(St.Side.TOP) + listNode.get_margin(St.Side.BOTTOM);
        const css = max === null ? null : Math.max(0, Math.floor((max - frame) / scale));
        if (css === this._lastMax)
            return;
        this._lastMax = css;
        messages.style = css === null ? null : `max-height: ${css}px;`;
    }
}
