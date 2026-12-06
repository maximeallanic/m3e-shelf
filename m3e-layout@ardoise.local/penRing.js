// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The pen menu's ring: round items on a circle (or an arc of it near an edge) around the launcher button's centre (penLogic.js lays them out), over a clear scrim
// that takes the Shell's modal grab. An item is reached by the pen's tap, by hover (its label appears), or by the keyboard
// (arrows in the ring's order, mirrored in right-to-left; Enter or Space picks; Escape or a tap outside closes). Each item has
// its translated name as accessible name and as label. Items fly out of the launcher button's centre on the M3E springs and back.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animer, animationsOn, SPRING} from './motion.js';
import {ITEM_SIZE, labelPosition, nextIndex, ringLayout} from './penLogic.js';

const STAGGER_MS = 24;   // between one item and the next on the way out; the ring opens like a fan, not at once

export class PenRing {
    // `tools`: [{id, icon, label}]; `at`: {x, y} the ring's centre; `monitor`: its rect; `onPick(id)`, `onClose()`; `title`: name of the menu;
    // `direction`: the session's text direction (the bench plays the other one).
    constructor({tools, at, monitor, onPick, onClose, title, direction = Clutter.get_default_text_direction()}) {
        this._tools = tools;
        this._onPick = onPick;
        this._onClose = onClose;
        this._closed = false;
        this._rtl = direction === Clutter.TextDirection.RTL;
        this._layout = ringLayout({center: at, count: tools.length, bounds: monitor, rtl: this._rtl});
        this._monitor = monitor;
        const stage = global.stage;
        this.actor = new St.Widget({
            style_class: 'm3e-pen-ring', reactive: true, can_focus: true, x: 0, y: 0, width: stage.width, height: stage.height,
            accessible_role: Atk.Role.MENU, accessible_name: title,
        });
        this.actor.set_text_direction(direction);
        // A press on the scrim closes the ring; a press on an item reaches the ring too (it bubbles) and must not.
        this.actor.connect('button-press-event', (_a, event) => {
            if (event.get_source() !== this.actor)
                return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('key-press-event', (_a, e) => this._key(e));
        this._label = new St.Label({style_class: 'm3e-pen-label', visible: false, accessible_role: Atk.Role.TOOL_TIP});
        this._items = tools.map((tool, i) => this._item(tool, i));
        this.actor.add_child(this._label);
        Main.layoutManager.uiGroup.add_child(this.actor);
        this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.POPUP});
        this._focus(0);
        this._fly(true);
    }

    get items() {
        return this._items;
    }

    get layout() {
        return this._layout;
    }

    _item(tool, i) {
        const p = this._layout.items[i];
        const button = new St.Button({
            style_class: 'm3e-pen-item', can_focus: true, reactive: true, track_hover: true,
            x: Math.round(p.x - ITEM_SIZE / 2), y: Math.round(p.y - ITEM_SIZE / 2), width: ITEM_SIZE, height: ITEM_SIZE,
            accessible_name: tool.label, accessible_role: Atk.Role.MENU_ITEM,
            child: new St.Icon({icon_name: tool.icon, style_class: 'm3e-pen-item-icon'}),
        });
        button.connect('clicked', () => this._pick(i));
        button.connect('notify::hover', () => button.hover && this._focus(i));
        button.connect('key-focus-in', () => this._showLabel(i));
        button.connect('key-focus-out', () => this._label.hide());
        this.actor.add_child(button);
        return button;
    }

    _focus(i) {
        this._index = i;
        this._items[i].grab_key_focus();
        this._showLabel(i);
    }

    _showLabel(i) {
        this._label.text = this._tools[i].label;
        this._label.show();
        const [, w] = this._label.get_preferred_width(-1);
        const [, h] = this._label.get_preferred_height(w);
        const at = labelPosition({center: this._layout.center, item: this._layout.items[i], size: {width: w, height: h}, bounds: this._monitor});
        this._label.set_position(Math.round(at.x), Math.round(at.y));
    }

    _key(event) {
        const symbol = event.get_key_symbol();
        if (symbol === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter || symbol === Clutter.KEY_space) {
            this._pick(this._index);
            return Clutter.EVENT_STOP;
        }
        const name = Clutter.keyval_name(symbol);
        const next = nextIndex(this._index, name, this._tools.length, this._rtl);
        if (next === this._index)
            return Clutter.EVENT_PROPAGATE;
        this._focus(next);
        return Clutter.EVENT_STOP;
    }

    _pick(i) {
        const id = this._tools[i].id;
        this.close(() => this._onPick(id));
    }

    // Items from the ring's centre to their places (open) or back to it (close).
    _fly(open, done) {
        const c = this._layout.center;
        const moving = animationsOn();
        this._items.forEach((button, i) => {
            const p = this._layout.items[i];
            const from = {translation_x: c.x - p.x, translation_y: c.y - p.y, scale_x: 0.4, scale_y: 0.4, opacity: 0};
            const rest = {translation_x: 0, translation_y: 0, scale_x: 1, scale_y: 1, opacity: 255};
            button.set_pivot_point(0.5, 0.5);
            if (!moving) {
                button.set(open ? rest : from);
                return;
            }
            if (open)
                button.set(from);
            animer(button, open ? rest : from, {
                ressort: open ? SPRING.ringIn : SPRING.ringOut,
                retard: open ? i * STAGGER_MS : 0,
                fin: !open && i === this._items.length - 1 ? done : undefined,
            });
        });
        if (!open && !moving)
            done?.();
    }

    close(then) {
        if (this._closed)
            return;
        this._closed = true;
        this._label.hide();
        this._fly(false, () => {
            Main.popModal(this._grab);
            this.actor.destroy();
            this._onClose?.();
            then?.();
        });
    }
}
