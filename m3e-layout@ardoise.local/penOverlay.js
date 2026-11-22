// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// A transparent overlay over the whole stage that the pen draws on, with a small bar of buttons above the shelf. It is the
// base of the two drawing tools (annotation and laser pointer). The overlay is a modal actor of the Shell: it gets every
// pointer and key event, Escape leaves it, and everything drawn on it is gone when it closes (nothing is saved: a screenshot
// taken meanwhile is what keeps an annotation).
// There is no maintained annotation extension to reuse for this (see docs/etat/rapports/2026-11-23-pen-menu.md): Draw On
// Gnome / Draw On Your Screen run their own keybinding, panel and settings and expose no call to start them.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animer, animationsOn, SPRING} from './motion.js';
import {pressureOf} from './penInput.js';

export class PenOverlay {
    // `bar`: [{icon, name, run}] the buttons (the last one closes); `onClose()` is called once the overlay is gone.
    constructor({styleClass, bar, onClose, name}) {
        this._onClose = onClose;
        this._closed = false;
        const stage = global.stage;
        this.actor = new St.Widget({
            style_class: `m3e-pen-overlay ${styleClass}`, reactive: true, can_focus: true, track_hover: false,
            x: 0, y: 0, width: stage.width, height: stage.height,
            accessible_role: Atk.Role.CANVAS, accessible_name: name,
        });
        this.canvas = new St.DrawingArea({x_expand: true, y_expand: true, width: stage.width, height: stage.height});
        this.actor.add_child(this.canvas);
        this._repaintId = this.canvas.connect('repaint', () => this._paint());
        this._bar = this._buildBar(bar);
        this.actor.add_child(this._bar);
        for (const [signal, handler] of [
            ['button-press-event', (_a, e) => this._input('begin', e)],
            ['motion-event', (_a, e) => this._input('extend', e)],
            ['button-release-event', (_a, e) => this._input('end', e)],
            ['key-press-event', (_a, e) => this._key(e)],
        ])
            this.actor.connect(signal, handler);
        Main.layoutManager.uiGroup.add_child(this.actor);
        this._place();
        this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.NORMAL});
        this.actor.grab_key_focus();
        this._down = false;
        if (animationsOn()) {
            this.actor.opacity = 0;
            animer(this.actor, {opacity: 255}, {ressort: SPRING.overlay});
        }
    }

    // The bar stands above the shelf, centred on the monitor of the pointer.
    _place() {
        const monitor = Main.layoutManager.currentMonitor;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const [, natural] = this._bar.get_preferred_width(-1);
        this._bar.set_position(Math.round(area.x + (area.width - natural) / 2), Math.round(area.y + area.height - this._bar.height - 16));
    }

    _buildBar(items) {
        const box = new St.BoxLayout({style_class: 'm3e-pen-bar', reactive: true, accessible_role: Atk.Role.TOOL_BAR});
        for (const {icon, name, run} of items) {
            const button = new St.Button({
                style_class: 'm3e-pen-bar-button', can_focus: true, reactive: true,
                accessible_name: name, accessible_role: Atk.Role.PUSH_BUTTON,
                child: new St.Icon({icon_name: icon, style_class: 'm3e-pen-bar-icon'}),
            });
            button.connect('clicked', () => run());
            box.add_child(button);
        }
        return box;
    }

    // The ink colour: the `color` the stylesheet gives the overlay's class (primary for the annotation, error for the laser).
    ink() {
        const c = this.canvas.get_theme_node().get_foreground_color();
        return [c.red / 255, c.green / 255, c.blue / 255, c.alpha / 255];
    }

    _input(phase, event) {
        // The bar's own buttons take their clicks; the rest of the overlay is the drawing surface.
        const [x, y] = event.get_coords();
        const over = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        if (over && (over === this._bar || this._bar.contains(over)))
            return Clutter.EVENT_PROPAGATE;
        if (phase === 'begin') {
            this._down = true;
            this.begin(x, y, pressureOf(event), event);
        } else if (phase === 'extend' && this._down) {
            this.extend(x, y, pressureOf(event), event);
        } else if (phase === 'end' && this._down) {
            this._down = false;
            this.end(x, y, event);
        } else if (phase === 'extend') {
            this.hover?.(x, y, event);
        }
        return Clutter.EVENT_STOP;
    }

    _key(event) {
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return this.key?.(event) ?? Clutter.EVENT_PROPAGATE;
    }

    redraw() {
        this.canvas.queue_repaint();
    }

    _paint() {
        const cr = this.canvas.get_context();
        this.paint(cr, this.canvas.width, this.canvas.height, this.ink());
        cr.$dispose();
    }

    close() {
        if (this._closed)
            return;
        this._closed = true;
        this.stop?.();
        const finish = () => {
            this.canvas.disconnect(this._repaintId);
            Main.popModal(this._grab);
            this.actor.destroy();
            this._onClose?.();
        };
        if (animationsOn())
            animer(this.actor, {opacity: 0}, {ressort: SPRING.overlayOut, fin: finish});
        else
            finish();
    }
}
