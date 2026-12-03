// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Notification indicators of the ChromeOS layout's status pill, to the left of the clock (NotificationCenterTray with its
// NotificationIconsController and NotificationCounterView, ash/system/notification_center and ash/system/unified,
// Chromium revision e33b88cc0c91):
//   - up to two app icons for the notifications that are pinned (resident) or critical, then a round counter of the
//     others (or of all of them when no icon shows: a small display, or no such notification), a plus above nine;
//   - a do-not-disturb icon instead of both while do-not-disturb is on;
//   - what counts is what the notification list shows: every notification of every source of the message tray (the
//     list is one group per source, each holding source.notifications), updated as notifications come and go;
//   - an item appears by a scale-in and fades out (TrayItemView::PerformVisibilityAnimation: 400 ms in, 100 ms out), here
//     on the layout's M3E springs (Spatial for the scale, Effects for the opacity);
//   - the digits are the user's locale's (Intl.NumberFormat), the name states the count through ngettext;
//   - the box is a child of the clock button, so it sits left of the clock in LTR and mirrors itself in RTL, and a click
//     on it is a click on the clock: it opens the calendar menu, where the notification list is.
// The Shell's own unread dot (right of the clock) would say the same thing twice: kept hidden while this runs. The Pixel layout's bar is not touched (this class only lives while the ChromeOS layout does).
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {centreInk} from './inkCentre.js';
import {animer, animationsOn, SPRING} from './motion.js';
import {MAX_ICONS, accessibleName, formatNumber, localeTag, plan} from './notificationLogic.js';

export const CLASS = 'm3e-shelf-notifications';
const DND_ICON = 'notifications-disabled-symbolic';
const FALLBACK_ICON = 'dialog-information-symbolic';   // a notification without an icon of its own nor its source's

export class NotificationStatus {
    // `t`: {_, ngettext} of the extension's catalog.
    constructor(t) {
        this._t = t;
        this._tag = localeTag(GLib.get_language_names()[0]);
        // The box of the clock button (.clock-display-box): the clock may sit in a wrapper of m3e-motion's digit animation, so
        // the box is found from the label up, and ours goes in front of the child that holds the label.
        let clock = Main.panel.statusArea.dateMenu?._clockDisplay ?? null;
        while (clock?.get_parent() && !clock.get_parent().has_style_class_name('clock-display-box'))
            clock = clock.get_parent();
        this._parent = clock?.get_parent() ?? null;
        if (!this._parent)
            return;
        this._items = [];
        this._sources = new Map();
        this._box = new St.BoxLayout({style_class: CLASS, y_align: Clutter.ActorAlign.CENTER, y_expand: true,
            accessible_role: Atk.Role.LABEL});
        this._icons = Array.from({length: MAX_ICONS}, () => this._item(new St.Icon({style_class: `${CLASS}-icon`})));
        const counter = new St.Label({style_class: `${CLASS}-counter`, y_align: Clutter.ActorAlign.CENTER});
        centreInk(counter);   // the digit's ink, not its line box, is what sits in the middle of the disc
        this._counter = this._item(counter);
        this._dnd = this._item(new St.Icon({style_class: `${CLASS}-icon`, icon_name: DND_ICON}));
        this._parent.insert_child_below(this._box, clock);
        // The Shell's unread dot (and its pad, bound to its visibility) would say the same as the counter: kept hidden.
        this._dot = Main.panel.statusArea.dateMenu._indicator ?? null;
        this._dotId = this._dot?.connect('notify::visible', () => this._hideDot()) ?? 0;
        this._hideDot();
        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._ids = [
            [this._settings, this._settings.connect('changed::show-banners', () => this._sync())],
            [Main.messageTray, Main.messageTray.connect('source-added', (_t, source) => this._addSource(source))],
            [Main.messageTray, Main.messageTray.connect('source-removed', (_t, source) => this._removeSource(source))],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._sync())],
        ];
        Main.messageTray.getSources().forEach(source => this._addSource(source));
        this._sync();
    }

    destroy() {
        if (!this._parent)
            return;
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        for (const [source, ids] of this._sources)
            ids.forEach(id => source.disconnect(id));
        this._sources.clear();
        for (const item of this._items)
            item.actor.remove_all_transitions();
        if (this._dotId)
            this._dot.disconnect(this._dotId);
        this._dot?._sync?.();   // the Shell's own rule for its dot
        this._box.destroy();
        this._settings.run_dispose();
        this._parent = null;
    }

    // An indicator of the box: hidden until `show()`d, with the target state its animations head for.
    _item(actor) {
        actor.visible = false;
        actor.set_pivot_point(0.5, 0.5);
        const item = {actor, shown: false};
        this._items.push(item);
        this._box.add_child(actor);
        return item;
    }

    // Scale-in and fade-in, or fade-out then hidden (the springs of the layout; instant when animations are off).
    _show(item, on) {
        if (item.shown === on)
            return;
        item.shown = on;
        const actor = item.actor;
        if (on) {
            actor.visible = true;
            if (animationsOn()) {
                actor.set({opacity: 0, scale_x: 0, scale_y: 0});
                animer(actor, {opacity: 255, scale_x: 1, scale_y: 1}, {ressort: SPRING.notification});
            } else {
                actor.set({opacity: 255, scale_x: 1, scale_y: 1});
            }
        } else if (animationsOn()) {
            animer(actor, {opacity: 0}, {ressort: SPRING.notificationOut,
                fin: () => {
                    if (!item.shown)
                        actor.visible = false;
                    this._refresh();
                }});
        } else {
            actor.visible = false;
        }
    }

    _hideDot() {
        if (this._dot?.visible)
            this._dot.hide();
    }

    _addSource(source) {
        if (this._sources.has(source))
            return;
        this._sources.set(source, [
            source.connect('notification-added', () => this._sync()),
            source.connect('notification-removed', () => this._sync()),
            source.connect('notify::count', () => this._sync()),
        ]);
        this._sync();
    }

    _removeSource(source) {
        for (const id of this._sources.get(source) ?? [])
            source.disconnect(id);
        this._sources.delete(source);
        this._sync();
    }

    // Every notification the list shows, oldest first.
    _notifications() {
        const all = [];
        for (const source of Main.messageTray.getSources())
            all.push(...source.notifications);
        return all.sort((a, b) => a.datetime.difference(b.datetime));
    }

    _sync() {
        if (!this._parent)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        const notifications = this._notifications();
        const view = notifications.map(n => ({id: n.id ?? n, notification: n, resident: n.resident,
            critical: n.urgency === MessageTray.Urgency.CRITICAL}));
        const state = plan({notifications: view, quiet: !this._settings.get_boolean('show-banners'),
            longSide: monitor ? Math.max(monitor.width, monitor.height) : 0});
        this._icons.forEach((item, i) => {
            const entry = state.icons[i];
            if (entry) {
                const n = entry.notification;
                const gicon = n.gicon ?? n.source?.getIcon?.() ?? n.source?.icon ?? null;
                if (gicon)
                    item.actor.gicon = gicon;
                else
                    item.actor.icon_name = FALLBACK_ICON;
            }
            this._show(item, Boolean(entry));
        });
        if (state.counter)
            this._counter.actor.text = state.counter.plus ? '+' : formatNumber(state.counter.value, this._tag);
        this._show(this._counter, Boolean(state.counter));
        this._show(this._dnd, state.dnd);
        this._box.accessible_name = accessibleName(state, state.icons.map(i => i.notification.title ?? ''),
            this._t, this._tag);
        this._refresh();
    }

    // The box takes room (the clock box's spacing) only while an indicator is shown or still fading out.
    _refresh() {
        if (this._parent)
            this._box.visible = this._items.some(item => item.actor.visible);
    }
}
