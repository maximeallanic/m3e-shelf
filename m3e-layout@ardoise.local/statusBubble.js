// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// One status button, one bubble (ChromeOS's unified system tray: the notifications above the quick settings, opened from one button at
// the shelf's end corner; the calendar is a bubble of its own, opened from the date). The Shell has two buttons with a menu each, the
// clock's (dateMenu: notification list + calendar + events) and the quick settings'; on the ChromeOS layout this module makes them one
// pill, without a copy and without replacing a method of the Shell's menus:
//   - the pill: the quick settings button (statusArea.quickSettings) takes the clock's box (indicators of the notifications and the
//     clock) next to its own indicators, in a row; the clock's button stays in the panel, empty and hidden (the layout preset hides it,
//     presets.js). A press on the pill opens the quick settings bubble, a press on the DATE opens the calendar (below);
//   - the bubble: the quick settings menu's card gets, above its grid, the clock menu's notification list (the very actor, moved):
//     notifications, then the quick settings nearest the button, as ChromeOS stacks them. The quick settings' own code (the submenu
//     overlay bound to the grid, qsScroll.js wrapping the grid in a scroll view) is untouched: only a sibling is added above the grid.
//     The quick settings open collapsed (the header, the sliders and one row of tiles); the expand control and a drag expand them to the whole
//     grid, and back, on ChromeOS's own motion (statusBubbleExpand.js);
//   - the calendar: the clock menu's own popover, whose notification list has moved to the bubble: the calendar and its events, anchored
//     on the date in the pill (as ChromeOS's DateTray opens its calendar bubble from the date), one menu at a time with the quick
//     settings';
//   - the entry points: Super+N (toggle-message-tray) and Super+S call Main.panel.toggleCalendar / toggleQuickSettings, and the
//     notification code calls Main.panel.closeCalendar when one is activated: the notifications are in the quick settings' bubble now,
//     so all three act on it;
//   - the height: the card is bounded by the work area (qsScroll.js sets its max-height; without it the work area less the gaps); the
//     notification list takes what the quick settings leave (statusBubbleLogic.js), at the height they have now (collapsed: the room the
//     folded rows free, growing and shrinking with them as they slide, the card keeping its height), and scrolls, so it shrinks first;
//   - the overview closes the bubble, so that the pill leaves the selected state its open menu holds;
//   - disabling puts every actor, signal, class and method back where the Shell had it (the clock's menu is whole again).
// Do-not-disturb is the quick settings' tile (as ChromeOS's), the lock and power buttons stay in the quick settings' header, and the
// media controls (GNOME has none in these menus) are not added. The Pixel layout is never touched: this class only lives while the
// ChromeOS layout does (extension.js).
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {QuickSettingsExpand} from './statusBubbleExpand.js';
import {contentLimit, listMax} from './statusBubbleLogic.js';

export const SINGLE_CLASS = 'm3e-shelf-status-single';   // on the pill: one button
export const BUBBLE_CLASS = 'm3e-status-bubble';         // on the card (the quick settings menu's box)
export const NOTIFICATIONS_CLASS = 'm3e-bubble-notifications';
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
        const hbox = messages?.get_parent();
        if (!menu?._grid || !menu.box || !qs._indicators || !clockBox || !hbox || !dm._clockDisplay) {
            console.warn('m3e-layout: status bubble: the quick settings or clock menu has not the expected tree, left as it is');
            this._qs = null;
            return;
        }
        this._hbox = hbox;
        this._messagesIndex = hbox.get_children().indexOf(messages);
        this._clockBox = clockBox;
        this._ids = [];
        this._fitId = 0;
        this._lastMax = undefined;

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

        // The bubble: the notification list above the quick settings' grid (or its scroll view).
        const box = menu.box;
        const at = Math.max(0, box.get_children().indexOf(this._gridSlot()));
        hbox.remove_child(messages);
        messages.add_style_class_name(NOTIFICATIONS_CLASS);
        box.insert_child_at_index(messages, at);
        box.add_style_class_name(BUBBLE_CLASS);
        messages.setCaptureContainer(menu.actor);

        // The quick settings open collapsed; the expand control and a drag expand them.
        this._expand = new QuickSettingsExpand(menu, () => this._queueFit());

        // The calendar: the clock menu's popover anchors on the date, which a press on the pill opens it from.
        this._zone = dm._clockDisplay;
        while (this._zone.get_parent() && this._zone.get_parent() !== clockBox)
            this._zone = this._zone.get_parent();
        // The date is a target of its own for the keyboard and the screen reader too (ChromeOS's DateTray is a tray button): focusable,
        // named, and Enter or Space opens the calendar.
        this._zoneState = {can_focus: this._zone.can_focus, accessible_role: this._zone.accessible_role, accessible_name: this._zone.accessible_name,
            reactive: this._zone.reactive};
        this._zone.set({can_focus: true, reactive: true, accessible_role: Atk.Role.PUSH_BUTTON, accessible_name: dm.accessible_name || this._name});
        this._ids.push([this._zone, this._zone.connect('key-press-event', (_a, event) => {
            const key = event.get_key_symbol();
            if (key !== Clutter.KEY_Return && key !== Clutter.KEY_KP_Enter && key !== Clutter.KEY_space)
                return Clutter.EVENT_PROPAGATE;
            this.toggleCalendar();
            return Clutter.EVENT_STOP;
        })]);
        this._sourceActor = dm.menu.sourceActor;
        this._pointerSource = dm.menu._boxPointer.sourceActor;
        dm.menu.sourceActor = this._zone;
        dm.menu._boxPointer.sourceActor = this._zone;
        this._ids.push([qs, qs.connect('captured-event', (_a, event) => this._pressed(event))]);
        // The pill is selected while either of its bubbles is open (the Shell sets this on the button of the menu that opens).
        this._ids.push([dm.menu, dm.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                qs.add_style_pseudo_class('active');
            else if (!menu.isOpen)
                qs.remove_style_pseudo_class('active');
        })]);

        // (the quick settings' own handler takes the selected state off when its menu closes to give way to the calendar's)
        this._ids.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (!open && dm.menu.isOpen)
                qs.add_style_pseudo_class('active');
            this._queueFit();
        })]);
        for (const actor of [messages, menu._grid, box])
            this._ids.push([actor, actor.connect('notify::height', () => this._queueFit())]);
        this._ids.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queueFit())]);
        // The overview takes the stage's grab and the key focus and says nothing to an open menu: nothing in the Shell closes it, so
        // the bubble stayed open under (over) the overview and its button kept the selected state the open menu holds. A bubble
        // gives way to the overview, as the launcher's does (launcher.js _connectClosers), and the button follows its menu's state.
        this._ids.push([Main.overview, Main.overview.connect('showing', () => {
            menu.close(BoxPointer.PopupAnimation.FULL);
            dm.menu.close(BoxPointer.PopupAnimation.FULL);
        })]);

        // Super+N, Super+S and the notification code's closeCalendar() act on the one bubble.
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
        const {_qs: qs, _dm: dm, _menu: menu, _messages: messages, _row: row} = this;
        menu.close(false);
        dm.menu.close(false);
        this._expand.destroy();
        qs.remove_style_pseudo_class('active');

        dm.menu.sourceActor = this._sourceActor;
        dm.menu._boxPointer.sourceActor = this._pointerSource;
        this._zone.set(this._zoneState);
        const box = menu.box;
        box.remove_style_class_name(BUBBLE_CLASS);
        box.remove_child(messages);
        messages.remove_style_class_name(NOTIFICATIONS_CLASS);
        messages.style = null;
        messages.setCaptureContainer(dm.menu.actor);
        this._hbox.insert_child_at_index(messages, this._messagesIndex);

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

    // A press (or a touch) on the date opens the calendar; anywhere else on the pill the bubble.
    _pressed(event) {
        const type = event.type();
        if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
            return Clutter.EVENT_PROPAGATE;
        if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        if (!this._zone.contains(global.stage.get_event_actor(event)))
            return Clutter.EVENT_PROPAGATE;
        this.toggleCalendar();
        return Clutter.EVENT_STOP;
    }

    // The calendar bubble: opened from the date, which closes the quick settings' (the Shell's menu manager does).
    toggleCalendar() {
        if (!this._qs)
            return;
        const dm = this._dm;
        if (dm.menu.isOpen) {
            dm.menu.close(BoxPointer.PopupAnimation.FULL);
            return;
        }
        // What the clock menu did when it opened: today selected.
        const now = new Date();
        dm._calendar.setDate(now);
        dm._date.setDate(now);
        dm._eventsItem.setDate(now);
        dm.menu.open(BoxPointer.PopupAnimation.FULL);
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

    // The notification list's bound: the card's content height less the quick settings at the height they have now, so that the list takes
    // all the room the collapsed form frees (the control is a tile of the grid).
    _fit() {
        const {_menu: menu, _messages: messages} = this;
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
        const others = this._expand.visibleHeight();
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
