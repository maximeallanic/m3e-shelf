// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The status bubble's quick settings in their collapsed and expanded forms, as ChromeOS's UnifiedSystemTrayView has them
// (Chromium 108, ash/system/unified: unified_system_tray_controller.cc, unified_system_tray_view.cc; the collapsed form is the
// one the bubble opens in, the notifications above it):
//   - collapsed: the header, the sliders (kept: the user's « compact sliders »; Chromium 108 folds them away at 0, UnifiedSlidersContainerView)
//     and ONE row of tiles; expanded: the whole grid;
//   - one expanded amount from 0 to 1 drives it. The quick settings' height goes linearly from the collapsed one to the expanded one
//     (CalculatePreferredSize); the tiles of the rows under the first one fade as the visible height crosses them
//     (UnifiedSlidersContainerView::UpdateOpacity) and the bubble, anchored on the shelf, grows upward with them;
//   - the chevron (ChromeOS's collapse button) toggles it: a SlideAnimation of component.shelf.bubble-expand-duration (500 ms) on
//     EASE_IN_OUT (component.shelf.bubble-expand-curve), interruptible: a toggle during the motion turns it round from where it is;
//   - a drag (a finger on the bubble, vertical) follows the finger: the amount is where the finger has taken it, a release settles
//     on the nearer end, a fling on the side of its direction (statusBubbleLogic.js); a tile menu that opens expands the quick
//     settings, since it unfolds in the grid.
// The state the user left is the one the bubble opens in (ChromeOS: set_expanded_on_open); the first opening is collapsed.
// Nothing of the Shell's quick settings is replaced: the grid keeps its layout and its children, only its height (clipped) and the
// opacity of its tiles are driven, and are given back whole when this is destroyed.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {animer, proprieteVirtuelle, retirerPropriete, animationsOn} from './motion.js';
import {TOKENS} from './m3e/tokens.js';
import {childOpacity, clamp01, collapsedBottom, dragAmount, heightAt, settle} from './statusBubbleLogic.js';

export const CHEVRON_CLASS = 'm3e-bubble-chevron';
// What the Shell's quick settings tiles are: a QuickToggle ('quick-toggle') or a QuickMenuToggle, a button around one ('quick-toggle-has-menu'); the
// header (system item) and the sliders are the others.
export const isTile = actor => Boolean(actor.has_style_class_name?.('quick-toggle') || actor.has_style_class_name?.('quick-toggle-has-menu'));
const SHELF = TOKENS.component.shelf;
const [CX1, CY1, CX2, CY2] = SHELF.bubbleExpandCurve;
const MOTION = {courbe: {segments: [[0, 0, CX1, CY1, CX2, CY2, 1, 1]]}, duree: SHELF.bubbleExpandDuration};
const HOLD = {courbe: {segments: [[0, 0, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 1, 1]]}, duree: 1};
const LAYOUT_TRIES = 30;   // frames the grid is waited for to be laid out
const DRAG_SLOP = 8;   // px of vertical travel before a touch is a drag (and not a tap on a tile)
const PROPERTY = 'm3e-bubble-expanded';

// What the user left, for the next opening (ChromeOS: the model's expanded_on_open): the first opening is collapsed.
let expandedOnOpen = false;

export class QuickSettingsExpand {
    // `menu`: the quick settings menu; `onChange`: called when the quick settings' height changed.
    constructor(menu, onChange) {
        this._menu = menu;
        this._grid = menu._grid;
        this._onChange = onChange;
        this._amount = expandedOnOpen ? 1 : 0;
        this._ids = [];
        this._tileMenus = new WeakSet();
        this._measured = null;
        this._clipped = false;
        this._drag = null;

        // The chevron: a round icon button under the grid, turned half a turn with the amount.
        // Named by the Shell's own catalog (« Quick Settings »: every language the Shell speaks) and exposed as a toggle: its state says
        // whether the quick settings are expanded.
        this._chevron = new St.Button({style_class: CHEVRON_CLASS, can_focus: true, x_align: Clutter.ActorAlign.CENTER,
            toggle_mode: true, accessible_role: Atk.Role.TOGGLE_BUTTON, accessible_name: GLib.dgettext('gnome-shell', 'Quick Settings'),
            child: new St.Icon({icon_name: 'pan-up-symbolic'})});
        this._chevron.connect('clicked', () => this.toggle());
        this._chevron.child.set_pivot_point(0.5, 0.5);
        // The chevron carries the virtual property the engine animates: its timeline runs while the chevron is mapped, with the bubble.
        this._holder = this._chevron;
        this._path = proprieteVirtuelle(this._holder, PROPERTY, {lire: () => this._amount, ecrire: v => this.setAmount(v)});
        const box = menu.box;
        box.add_child(this._chevron);

        this._ids.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._opened();
            else
                this._closed();
        })]);
        this._ids.push([box, box.connect('captured-event', (_a, event) => this._touch(event))]);
        this._ids.push([this._grid, this._grid.connect('notify::allocation', () => this._fade())]);
    }

    get amount() {
        return this._amount;
    }

    get expanded() {
        return this._target ?? this._amount >= 0.5;
    }

    // The quick settings as tall as the chevron row, for the list's bound.
    chevronHeight() {
        return this._chevron.get_preferred_height(-1)[1];
    }

    // Natural height of the whole grid: what the layout asks, whatever height the grid is given.
    expandedHeight() {
        return this._grid.layout_manager.get_preferred_height(this._grid, this._grid.width > 0 ? this._grid.width : -1)[1];
    }

    // The tiles and the rest of the grid's children, in the grid's coordinates, once it is laid out at its natural height.
    _items() {
        return this._grid.get_children().filter(c => c.visible).map(c => ({actor: c, y: c.y, bottom: c.y + c.height,
            tile: isTile(c)}));
    }

    // The collapsed height, measured while the grid is whole (expanded and not clipped): the header, the sliders and the first row.
    measure() {
        if (this._clipped)   // positions are the layout's whatever the grid's height, but only the whole grid is measured
            return this._measured ?? this.expandedHeight();
        const items = this._items();
        if (items.length === 0)
            return this._measured ?? 0;
        this._measured = collapsedBottom(items);
        for (const {actor} of items.filter(i => i.tile)) {
            if (actor.menu && !this._tileMenus.has(actor)) {
                this._tileMenus.add(actor);
                actor.menu.connect('open-state-changed', (_m, open) => open && this.animateTo(1));
            }
        }
        return this._measured;
    }

    // The grid is measured once it is laid out (mapped, with its tiles in their rows), and given its form before the frame is painted.
    _opened() {
        this._release();   // the grid whole, to measure its natural heights
        this._grid.queue_relayout();
        this._tries = 0;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            if (!this._grid.mapped && ++this._tries < LAYOUT_TRIES)
                return GLib.SOURCE_CONTINUE;
            this._laterId = 0;
            this._collapsed = this.measure();
            this._expanded = this.expandedHeight();
            this._amount = expandedOnOpen ? 1 : 0;
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    _closed() {
        this._stop();
        this._endDrag(false);
        expandedOnOpen = this._amount >= 0.5;
    }

    toggle() {
        this.animateTo(this.expanded ? 0 : 1);
    }

    // Slides to `target` (0 or 1) over bubble-expand-duration on the curve; a slide in progress turns round from where it is.
    animateTo(target) {
        if (this._measured === null || (this.expanded === Boolean(target) && this._amount === target))
            return;
        this._target = target;
        if (!animationsOn()) {
            this.setAmount(target);
            this._target = null;
            return;
        }
        animer(this._holder, {[this._path]: target}, {ressort: MOTION, fin: () => { this._target = null; }});
    }

    // Ends the slide where it is: the property is taken over by a motion that is already there (a track belongs to one animation).
    _stop() {
        animer(this._holder, {[this._path]: this._amount}, {ressort: HOLD});
        this._target = null;
    }

    // Sets the expanded amount: the grid's visible height and the opacity of its tiles, the chevron's turn.
    setAmount(amount) {
        this._amount = clamp01(amount);
        this._apply();
    }

    _apply() {
        if (this._collapsed === undefined)
            return;
        const grid = this._grid;
        const amount = this._amount;
        const visible = heightAt({collapsed: this._collapsed, expanded: this._expanded, amount});
        if (amount >= 1) {
            this._release();
        } else {
            this._clipped = true;
            grid.clip_to_allocation = true;
            grid.set_height(Math.round(visible));
            this._fade();
        }
        this._chevron.child.rotation_angle_z = 180 * amount;
        this._chevron.checked = amount >= 0.5;
        this._onChange();
    }

    // The tiles under the first row fade as the visible height crosses them; read again whenever the grid is laid out (the first
    // opening lays it out after the form is applied).
    _fade() {
        if (!this._clipped)
            return;
        const visible = heightAt({collapsed: this._collapsed, expanded: this._expanded, amount: this._amount});
        for (const {actor, y, bottom, tile} of this._items())
            actor.opacity = tile && y > this._collapsed - 1 ? Math.round(255 * childOpacity({y, bottom, visible})) : 255;
    }

    // The grid as the Shell made it: its natural height, no clip, every child opaque.
    _release() {
        this._clipped = false;
        this._grid.set_height(-1);
        this._grid.clip_to_allocation = false;
        for (const child of this._grid.get_children())
            child.opacity = 255;
    }

    // --- the drag --------------------------------------------------------------------------------------------------------------
    // A touch on the bubble that travels vertically (more than DRAG_SLOP, more up or down than sideways) is a drag: it follows the
    // finger, and what the tiles under it were to receive is not sent (a tap that does not travel goes through).
    _touch(event) {
        const type = event.type();
        if (this._measured === null || ![Clutter.EventType.TOUCH_BEGIN, Clutter.EventType.TOUCH_UPDATE, Clutter.EventType.TOUCH_END,
            Clutter.EventType.TOUCH_CANCEL].includes(type))
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        const sequence = event.get_event_sequence();
        if (type === Clutter.EventType.TOUCH_BEGIN) {
            if (!this._drag)
                this._drag = {sequence, x, y, startY: y, active: false, last: [{y, t: GLib.get_monotonic_time()}]};
            return Clutter.EVENT_PROPAGATE;
        }
        if (!this._drag || this._drag.sequence !== sequence)
            return Clutter.EVENT_PROPAGATE;
        const drag = this._drag;
        if (type === Clutter.EventType.TOUCH_UPDATE) {
            drag.last.push({y, t: GLib.get_monotonic_time()});
            drag.last = drag.last.slice(-4);
            if (!drag.active && Math.abs(y - drag.y) > DRAG_SLOP && Math.abs(y - drag.y) > Math.abs(x - drag.x))
                this.beginDrag(drag.y);
            if (drag.active)
                this.updateDrag(y);
            return drag.active ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }
        const wasActive = drag.active;
        if (wasActive)
            this.endDrag(type === Clutter.EventType.TOUCH_END ? y : drag.startY, this._velocity());
        this._drag = null;
        return wasActive ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    _velocity() {
        const l = this._drag.last;
        const [a, b] = [l[0], l.at(-1)];
        return b.t > a.t ? (b.y - a.y) / ((b.t - a.t) / 1e6) : 0;
    }

    // Public for the bench, which drives a drag without a touch device. `startY`, `y`: stage coordinates.
    beginDrag(startY) {
        this._stop();
        this._drag ??= {last: [], x: 0, y: startY, startY};
        Object.assign(this._drag, {active: true, startY, from: this._amount >= 0.5 ? 1 : 0});
        this._range = Math.max(1, this._expanded - this._collapsed);
    }

    updateDrag(y) {
        if (!this._drag?.active)
            return;
        this.setAmount(dragAmount({from: this._drag.from, startY: this._drag.startY, y, range: this._range}));
    }

    endDrag(y, velocity = 0) {
        if (!this._drag?.active)
            return;
        this._drag.active = false;
        const amount = dragAmount({from: this._drag.from, startY: this._drag.startY, y, range: this._range});
        this.animateTo(settle({amount, velocity}));
    }

    _endDrag(settleToo) {
        if (this._drag?.active && settleToo)
            this.endDrag(this._drag.startY);
        this._drag = null;
    }

    destroy() {
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        this._stop();
        this._release();
        retirerPropriete(this._holder, PROPERTY);
        this._menu.box.remove_child(this._chevron);
        this._chevron.destroy();
    }
}
