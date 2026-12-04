// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// One bubble for the notifications and the quick settings (ChromeOS's unified system tray: the notifications above the quick
// settings, opened from the quick settings button at the shelf's end corner). The status area is TWO buttons (user, 2026-12-03):
// the clock's (dateMenu: its own calendar menu, anchored on it, the Shell's own behaviour) and the quick settings', each with its own
// pill, hover, focus and selected states (15-shelf.css, m3e-shelf-status-start / -end). This module changes nothing of the clock
// button; it only makes the quick settings' menu the notifications' home, without a copy and without replacing a method of the
// Shell's menus:
//   - the bubble: the quick settings menu's card gets, above its grid, the clock menu's notification list (the very actor, moved):
//     notifications, then the quick settings nearest the button, as ChromeOS stacks them. The quick settings' own code (the submenu
//     overlay bound to the grid, qsScroll.js wrapping the grid in a scroll view) is untouched: only a sibling is added above the grid.
//     The quick settings open collapsed (the header, the sliders and one row of tiles); the expand control and a drag expand them to the whole
//     grid, and back, on ChromeOS's own motion (statusBubbleExpand.js). The clock's menu keeps the calendar and its events;
//   - the entry points: Super+N (toggle-message-tray) opens the notifications, which are in the quick settings' bubble now, so
//     Main.panel.toggleCalendar acts on it (the notification code's closeCalendar too); Super+S is the quick settings' own;
//   - the height: the card is bounded by the work area (qsScroll.js sets its max-height; without it the work area less the gaps); the
//     notification list takes what the quick settings leave (statusBubbleLogic.js), at the height they have now (collapsed: the room the
//     folded rows free, growing and shrinking with them as they slide, the card keeping its height), and scrolls, so it shrinks first;
//   - with no notification the list shows nothing (no placeholder) and takes no room; it folds away when the last one is dismissed
//     (statusBubbleList.js);
//   - the overview closes both bubbles, so that the buttons leave the selected state their open menu holds;
//   - disabling puts every actor, signal, class and method back where the Shell had it (the clock's menu is whole again).
// Do-not-disturb is the quick settings' tile (as ChromeOS's), the lock and power buttons stay in the quick settings' header, and the
// media controls (GNOME has none in these menus) are not added. The Pixel layout is never touched: this class only lives while the
// ChromeOS layout does (extension.js).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {QuickSettingsExpand} from './statusBubbleExpand.js';
import {ListPresence} from './statusBubbleList.js';
import {ListScrollbar} from './statusBubbleScrollbar.js';
import {contentLimit, listMax} from './statusBubbleLogic.js';

export const BUBBLE_CLASS = 'm3e-status-bubble';         // on the card (the quick settings menu's box)
export const NOTIFICATIONS_CLASS = 'm3e-bubble-notifications';
const GAP = 8;   // logical px kept above the shelf and at the top when nothing else bounds the card

const scaleFactor = () => St.ThemeContext.get_for_stage(global.stage).scale_factor;

export class StatusBubble {
    // `t`: {_} of the extension's catalog.
    constructor(t) {
        const area = Main.panel.statusArea;
        const qs = this._qs = area.quickSettings;
        const dm = this._dm = area.dateMenu;
        const menu = this._menu = qs?.menu;
        const messages = this._messages = dm?._messageList;
        const hbox = messages?.get_parent();
        if (!menu?._grid || !menu.box || !qs._indicators || !hbox) {
            console.warn('m3e-layout: status bubble: the quick settings or clock menu has not the expected tree, left as it is');
            this._qs = null;
            return;
        }
        this._hbox = hbox;
        this._messagesIndex = hbox.get_children().indexOf(messages);
        this._ids = [];
        this._fitId = 0;
        this._lastMax = undefined;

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
        // With no notification the list shows nothing and takes no room: the card is the quick settings alone.
        this._presence = messages._messageView ? new ListPresence(messages, () => this._queueFit()) : null;

        // The list's scroll bar is painted above its cards, which are as wide as the card's content.
        this._scrollbar = new ListScrollbar(messages);

        // (the quick settings' own handler takes the selected state off its button when its menu closes)
        this._ids.push([menu, menu.connect('open-state-changed', () => this._queueFit())]);
        for (const actor of [messages, menu._grid, box])
            this._ids.push([actor, actor.connect('notify::height', () => this._queueFit())]);
        this._ids.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queueFit())]);
        // The overview takes the stage's grab and the key focus and says nothing to an open menu: nothing in the Shell closes it, so
        // a bubble stayed open under (over) the overview and its button kept the selected state the open menu holds. A bubble
        // gives way to the overview, as the launcher's does (launcher.js _connectClosers), and the button follows its menu's state.
        this._ids.push([Main.overview, Main.overview.connect('showing', () => {
            menu.close(BoxPointer.PopupAnimation.FULL);
            dm.menu.close(BoxPointer.PopupAnimation.FULL);
        })]);

        // Super+N and the notification code's closeCalendar() act on the bubble the notifications are in.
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
        const {_menu: menu, _messages: messages, _dm: dm} = this;
        menu.close(false);
        dm.menu.close(false);
        this._presence?.destroy();
        this._scrollbar.destroy();
        this._expand.destroy();

        const box = menu.box;
        box.remove_style_class_name(BUBBLE_CLASS);
        box.remove_child(messages);
        messages.remove_style_class_name(NOTIFICATIONS_CLASS);
        messages.style = null;
        messages.setCaptureContainer(dm.menu.actor);
        this._hbox.insert_child_at_index(messages, this._messagesIndex);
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
    // all the room the collapsed form frees.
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
