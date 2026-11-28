// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The volume and brightness OSD in the corner of the notification banners, as ChromeOS shows its slider bubble
// (UnifiedSliderBubbleController: a secondary bubble anchored to the shelf's corner, ash/system/unified/
// unified_slider_bubble_controller.cc:322-323), and below the banners (AshMessagePopupCollection::CalculateSliderOffset:
// the popups stand above the slider bubble, ash_message_popup_collection.cc:203-212).
//   - the Shell's OsdWindow is an actor the size of its monitor, its box (`_hbox`) a CSS margin from the edge. Each box
//     gets the class `m3e-osd-shelf` (15-shelf.css: width and margins of a banner), each window and `_m3eOsdPlacement` for m3e-motion
//     (the entry then comes from the end edge, m3e-motion mouvement/osd.js) and for m3e-extensions (osdDock.js leaves the
//     window to this module: the corner does not meet the dock), aligned to the end edge and to the bottom (Clutter mirrors
//     START/END with the text direction, so RTL puts it at the bottom left);
//   - the box is as wide as a banner and its level fills what the icon leaves (its column and the level take the room: x_expand,
//     which CSS cannot set), as a slider of the bubble fills the bubble;
//   - the box clears the shelf (or the hotseat floating above the work area's bottom) with the same rule as a banner
//     (bannerLogic.js osdRise) and sets `_m3eLift`, which m3e-motion reads;
//   - `obstacle()` is the OSD's top edge for the banners (bannerPlacement.js): a banner stands above it, POPUP_GAP over.
// Windows come and go with the monitors: they are marked again at each `monitors-changed`. Disabling puts everything back.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animer, SPRING} from './motion.js';
import {osdObstacle, osdRise} from './bannerLogic.js';

export const OSD_CLASS = 'm3e-osd-shelf';

export class OsdPlacement {
    // `onChange`: called when what the banners must stand above may have changed (an OSD shown, hidden or moved).
    constructor(onChange) {
        this._onChange = onChange;
        this._marked = new Map();   // window → {x, y} alignments to give back
        this._owner = {};
        this._queued = false;
        this._laterId = 0;
        this._anims = new Map();
        this._mark();
        Main.layoutManager.connectObject('monitors-changed', () => this._mark(), this._owner);
        // The shelf's box moves with the hotseat's reveal and its morph.
        const box = Main.layoutManager.panelBox;
        for (const signal of ['notify::translation-y', 'notify::y', 'notify::height', 'notify::visible'])
            box.connectObject(signal, () => this._queueLift(), this._owner);
    }

    destroy() {
        Main.layoutManager.disconnectObject(this._owner);
        Main.layoutManager.panelBox.disconnectObject(this._owner);
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
        for (const anim of this._anims.values())
            anim.stop();
        this._anims.clear();
        for (const [win, saved] of this._marked)
            this._unmark(win, saved);
        this._marked.clear();
        this._onChange();
    }

    _windows() {
        return (Main.osdWindowManager._osdWindows ?? []).filter(win => win);
    }

    _mark() {
        const now = new Set(this._windows());
        for (const win of [...this._marked.keys()]) {
            if (now.has(win))
                continue;
            // Destroyed by the Shell with its monitor: nothing to give back, only what we hold.
            this._marked.delete(win);
            this._anims.get(win)?.stop();
            this._anims.delete(win);
        }
        for (const win of now) {
            if (this._marked.has(win))
                continue;
            this._marked.set(win, {x: win.x_align, y: win.y_align, column: win._vbox.x_expand, level: win._level.x_expand});
            win.set_x_align(Clutter.ActorAlign.END);
            win.set_y_align(Clutter.ActorAlign.END);
            win._vbox.x_expand = true;
            win._level.x_expand = true;
            win._hbox.add_style_class_name(OSD_CLASS);
            win._m3eOsdPlacement = {kind: 'shelf'};
            win.connectObject('notify::visible', () => this._shown(win), 'destroy', () => this._marked.delete(win), this._owner);
            win._hbox.connectObject('notify::allocation', () => this._onChange(), this._owner);
        }
        this._queueLift();
    }

    _unmark(win, saved) {
        win.disconnectObject(this._owner);
        win._hbox?.disconnectObject(this._owner);
        this._anims.get(win)?.stop();
        win.set_x_align(saved.x);
        win.set_y_align(saved.y);
        win._vbox.x_expand = saved.column;
        win._level.x_expand = saved.level;
        win._hbox?.remove_style_class_name(OSD_CLASS);
        delete win._m3eOsdPlacement;
        win._m3eLift = 0;
        win.translation_y = 0;
    }

    _shown(win) {
        if (win.visible)
            this._lift(win, false);
        else
            win._m3eLift = 0;
        this._onChange();
    }

    // The OSD's top edge on the stage while one is shown on the primary monitor, else null: what a banner stands above.
    obstacle() {
        const win = this._windows()[Main.layoutManager.primaryIndex];
        if (!win?._m3eOsdPlacement || !win.visible || !win._hbox.mapped)
            return null;
        return osdObstacle(win._hbox.get_transformed_position()[1]);
    }

    _queueLift() {
        if (this._queued)
            return;
        this._queued = true;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._queued = false;
            this._laterId = 0;
            for (const win of this._marked.keys()) {
                if (win.visible)
                    this._lift(win, true);
            }
            return false;
        });
    }

    // The window's translation up, from where its box rests (the monitor's bottom edge less the box's own margin: the
    // allocation of a box shown again is that of its last display until it is laid out, so it is not read).
    _lift(win, animate) {
        const monitor = Main.layoutManager.monitors[win._monitorIndex];
        if (!monitor)
            return;
        const restBottom = monitor.y + monitor.height - win._hbox.get_theme_node().get_margin(St.Side.BOTTOM);
        const panel = Main.layoutManager.panelBox;
        const onShelf = win._monitorIndex === Main.layoutManager.primaryIndex && panel.visible;
        const rise = osdRise({restBottom, shelfTop: onShelf ? panel.get_transformed_position()[1] : null,
            gap: win._hbox.get_theme_node().get_margin(St.Side.BOTTOM)});
        win._m3eLift = rise;
        if (win.translation_y === -rise)
            return;
        this._anims.get(win)?.stop();
        if (animate && win.mapped)
            this._anims.set(win, animer(win, {translation_y: -rise}, {ressort: SPRING.lift, fin: () => this._onChange()}));
        else
            win.translation_y = -rise;
        this._onChange();
    }
}
