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
//   - the expand control toggles it. It is a button of the quick settings' system row (the Shell's SystemItem: battery, screenshot, settings,
//     lock, power), the one just before the screenshot button, an `icon-button` like them: the theme draws it as its neighbours (34-system-buttons.css)
//     and m3e-motion plays their press on it. Its icon turns half a turn with the amount; it is not in the grid, which holds tiles only
//     (the chevron under the grid of Chromium 108, then the last tile of the grid of F-f2-02, were both replaced by it). A SlideAnimation of component.shelf.bubble-expand-duration (500 ms) on
//     EASE_IN_OUT (component.shelf.bubble-expand-curve), interruptible: a toggle during the motion turns it round from where it is;
//   - a drag (a finger on the bubble, vertical) follows the finger: the amount is where the finger has taken it, a release settles
//     on the nearer end, a fling on the side of its direction (statusBubbleLogic.js); a tile menu that opens expands the quick
//     settings, since it unfolds in the grid.
// The state the user left is the one the bubble opens in (ChromeOS: set_expanded_on_open); the first opening is collapsed.
// Nothing of the Shell's quick settings is replaced: the grid keeps its layout and its children, only its height (clipped) and the
// opacity of its tiles are driven, and are given back whole when this is destroyed.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Atk from 'gi://Atk';
import St from 'gi://St';

import {animer, proprieteVirtuelle, retirerPropriete, animationsOn} from './motion.js';
import {TOKENS} from './m3e/tokens.js';
import {clamp01, collapsedBottom, dragAmount, heightAt, rowSlot, settle} from './statusBubbleLogic.js';
import {CollapsedTiles} from './statusBubbleTiles.js';

// The expand control's class (a hook for the theme and the bench: its look is the system row's `icon-button`).
export const CONTROL_CLASS = 'm3e-qs-expand';
// The system row of the quick settings (the Shell's SystemItem, a child of the menu's grid) and the class of its buttons.
const SYSTEM_ITEM_CLASS = 'quick-settings-system-item';
const ROW_BUTTON_CLASS = 'icon-button';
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
const EFFECTS_PROPERTY = 'm3e-bubble-effects';
// The expanded amount and the effects run 0..1: the engine's default threshold for a virtual property (0.5, in px) would end a curve
// or a spring half way, and an interruption between 0 and 0.5 of the course would jump to its target in one frame.
const AMOUNT_SEUIL = 0.005;

// What the user left, for the next opening (ChromeOS: the model's expanded_on_open): the first opening is collapsed.
let expandedOnOpen = false;

export class QuickSettingsExpand {
    // `menu`: the quick settings menu; `onChange`: called when the quick settings' height changed.
    constructor(menu, onChange) {
        this._menu = menu;
        this._grid = menu._grid;
        this._onChange = onChange;
        this._amount = expandedOnOpen ? 1 : 0;
        this._effects = this._amount;   // what fades with the labels (statusBubbleTiles.js): its own spring, the finger's in a drag
        this._ids = [];
        this._tileMenus = new WeakSet();
        this._measured = null;
        this._clipped = false;
        this._drag = null;

        // The control: an icon button of the system row, before the screenshot button, the icon alone. Named by the Shell's own catalog
        // (« Quick Settings »: every language the Shell speaks); a toggle whose state says whether the quick settings are expanded (it is
        // `checked` with the target, so a press answers at once; the theme gives `:checked` no look of its own on these buttons).
        const name = GLib.dgettext('gnome-shell', 'Quick Settings');
        // The chevron shows where the panel goes: the panel sits on the shelf and grows upward, so collapsed it points up (expand) and
        // the half turn of _apply makes it point down (fold). pan-down was the way of a panel that hangs from the top bar.
        this._icon = new St.Icon({icon_name: 'pan-up-symbolic'});
        this._icon.set_pivot_point(0.5, 0.5);
        this._control = new St.Button({style_class: `${ROW_BUTTON_CLASS} ${CONTROL_CLASS}`, child: this._icon, can_focus: true,
            accessible_name: name, accessible_role: Atk.Role.TOGGLE_BUTTON});
        this._control.connect('clicked', () => this.toggle());
        this._tiles = new CollapsedTiles(this._grid, isTile, () => this._tilesChanged());
        // The control carries the virtual property the engine animates: its timeline runs while the control is mapped, with the bubble.
        this._holder = this._control;
        this._path = proprieteVirtuelle(this._holder, PROPERTY, {lire: () => this._amount, ecrire: v => this.setAmount(v)});
        this._effectsPath = proprieteVirtuelle(this._holder, EFFECTS_PROPERTY, {lire: () => this._effects,
            ecrire: v => this.setEffects(v)});
        const box = menu.box;
        this._ids.push([this._grid, this._grid.connect('child-added', (_g, actor) => this._place(actor))]);
        this._grid.get_children().forEach(actor => this._place(actor));

        this._ids.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._opened();
            else
                this._closed();
        })]);
        this._ids.push([box, box.connect('captured-event', (_a, event) => this._touch(event))]);
        this._ids.push([this._grid, this._grid.connect('notify::allocation', () => this._pose())]);
    }

    get amount() {
        return this._amount;
    }

    get expanded() {
        return this._target ?? this._amount >= 0.5;
    }

    // The control goes into the system row once the Shell has built it (async, after the menu: the grid's children are checked at start and
    // each one joining later is): just before the first button of the row, the screenshot one (nothing here reads an icon or a label).
    _place(actor) {
        if (!actor.has_style_class_name?.(SYSTEM_ITEM_CLASS) || !actor.child || this._control.get_parent())
            return;
        const row = actor.child;
        const children = row.get_children();
        const slot = rowSlot(children.map(c => c.has_style_class_name?.(ROW_BUTTON_CLASS) ?? false));
        if (slot < 0) {
            logError(new Error('no button in the system row of the quick settings'), 'm3e-layout: statusBubbleExpand');
            return;
        }
        row.insert_child_below(this._control, children[slot]);
    }

    // Natural height of the whole grid: what the layout asks, whatever height the grid is given.
    expandedHeight() {
        return this._grid.layout_manager.get_preferred_height(this._grid, this._grid.width > 0 ? this._grid.width : -1)[1];
    }

    // Height the grid has now: the collapsed one, the expanded one, or between them while it slides or follows a finger. What the notification
    // list has to share the card with (statusBubble.js): collapsed, the room the folded rows free goes to the list. Before the grid is
    // measured (the bubble not opened yet) it is the natural height.
    visibleHeight() {
        if (this._collapsed === undefined)
            return this.expandedHeight();
        return heightAt({collapsed: this._collapsed, expanded: this._expanded, amount: this._amount});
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
        this._measured = collapsedBottom(this._tiles.measure());
        // Every item of the grid that carries a menu expands the panel when it opens: the tiles' menus and the system row's power menu
        // (the Shell's SystemItem.menu). These menus are laid out in the grid, which collapsed is clipped at its first row: one that
        // opened there would be cut (user, 2026-12-06: the power menu of the collapsed quick settings showed only part of its items).
        for (const {actor} of items.filter(i => i.tile || i.actor.menu)) {
            if (actor.menu && !this._tileMenus.has(actor)) {
                this._tileMenus.add(actor);
                // Disconnected in destroy(): the menus belong to the Shell and outlive this object (the power menu, a tile that stays).
                this._ids.push([actor.menu, actor.menu.connect('open-state-changed', (_m, open) => open && this.animateTo(1))]);
            }
        }
        return this._measured;
    }

    // The grid is measured once it is laid out (mapped, with its tiles in their rows), and given its form before the frame is painted.
    // `again`: the tiles of the grid changed while it is open (one appeared, one went): measured again, the amount kept.
    _opened(again = false) {
        this._release();   // the grid whole, to measure its natural heights
        this._grid.queue_relayout();
        this._tries = 0;
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            if (!this._grid.mapped && ++this._tries < LAYOUT_TRIES)
                return GLib.SOURCE_CONTINUE;
            this._laterId = 0;
            // The boxes read below are the layout's: asking for the grid's allocation runs the stage's layout if one is pending (the
            // first opening reads tiles that were never laid out, all at y = 0, otherwise).
            this._grid.get_allocation_box();
            this._collapsed = this.measure();
            this._expanded = this.expandedHeight();
            this._width = this._grid.width;
            if (!again) {
                this._amount = expandedOnOpen ? 1 : 0;
                this._effects = this._amount;
            }
            this._apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A tile appeared or went while the bubble is open: its pose and the heights are measured again (a BEFORE_REDRAW later, after
    // every change of the frame), the amount stays where it is.
    _tilesChanged() {
        if (this._menu.isOpen && this._measured !== null && !this._laterId && !this._tiles.sameTiles())
            this._opened(true);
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
        this._control.checked = Boolean(target);
        if (!animationsOn()) {
            this._effects = target;
            this.setAmount(target);
            this._target = null;
            return;
        }
        animer(this._holder, {[this._path]: target}, {ressort: MOTION, seuil: AMOUNT_SEUIL, fin: () => { this._target = null; }});
        // The labels come in on the default effects spring and go out on the fast one, as the tiles that enter or leave a scene do.
        animer(this._holder, {[this._effectsPath]: target}, {ressort: target ? 'DefaultEffects' : 'FastEffects', seuil: AMOUNT_SEUIL});
    }

    // Ends the slide where it is: the property is taken over by a motion that is already there (a track belongs to one animation).
    _stop() {
        animer(this._holder, {[this._path]: this._amount}, {ressort: HOLD, seuil: AMOUNT_SEUIL});
        animer(this._holder, {[this._effectsPath]: this._effects}, {ressort: HOLD, seuil: AMOUNT_SEUIL});
        this._target = null;
    }

    // Sets the expanded amount: the grid's visible height and the opacity of its tiles, the control's turn.
    setAmount(amount) {
        this._amount = clamp01(amount);
        if (this._drag?.active)
            this._effects = this._amount;   // under the finger the labels are where the tiles are
        this._apply();
    }

    // What fades with the labels (their opacity, the tiles of the hidden rows) at `effects`, 0 collapsed to 1 expanded.
    setEffects(effects) {
        this._effects = clamp01(effects);
        this._pose();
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
            // The width the grid has expanded stays its own: the layout sizes its columns from the tiles' preferred widths, and a tile
            // that is given a width of its own (statusBubbleTiles.js) would make the grid, and the card with it, wider or narrower.
            grid.set_width(this._width);
            this._pose();
        }
        this._icon.rotation_angle_z = 180 * amount;
        this._control.checked = this.expanded;
        this._onChange();
    }

    // The tiles in their pose between the two forms; read again whenever the grid is laid out (the first opening lays it out after
    // the form is applied).
    _pose() {
        if (this._clipped)
            this._tiles.pose(this._amount, this._effects);
    }

    // The grid as the Shell made it: its natural height, no clip, every child opaque.
    _release() {
        this._clipped = false;
        this._grid.set_height(-1);
        this._grid.set_width(-1);
        this._grid.clip_to_allocation = false;
        this._tiles.rest();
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
        this._tiles.destroy();
        retirerPropriete(this._holder, EFFECTS_PROPERTY);
        retirerPropriete(this._holder, PROPERTY);
        this._control.destroy();
    }
}
