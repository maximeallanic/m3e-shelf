// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Notification banners at the bottom right, as ChromeOS places its popups (AshMessagePopupCollection): anchored to the
// end edge of the primary monitor's work area, above the shelf. The Shell's tray (MessageTray) shows one banner at a
// time and queues the others, so what is placed here is that one banner (limit: no stack of three).
//   - the banner bin is aligned to the bottom and to the end edge (Clutter mirrors START/END with the text direction, so
//     RTL puts it at the bottom left, as GetPopupOriginX does); the distances to the edges are the theme's
//     (15-shelf.css, .m3e-banners-shelf, component.shelf.notification-*);
//   - the tray carries `m3e-banners-shelf` (placement) and `m3e-banners-lift` while the hotseat shows its home state
//     (GetBubbleInsetHotseatCompensation, tray_utils.cc), and `_m3eBannerPlacement` for m3e-motion: the entry then comes
//     from the anchored edge and the exit is a fade (message_popup_collection.cc, kFadeIn / kFadeOut);
//   - the Shell blocks the banners while a menu of their bar box is open (ui/panel.js: bannerBlocked). ChromeOS does not:
//     the popups stay above the open bubble (NotifierCollisionHandler). The block is ignored here and the tray moves up
//     over the open bubble instead, with the springs of the layout (FastSpatial; Chromium's kMoveDown is 120 ms);
//   - disabling puts alignment, block and classes back.
// Do-not-disturb, fullscreen and lock screen are decided by the Shell (sources' policies, sessionMode): untouched.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animer, SPRING} from './motion.js';
import {POPUP_GAP, bubbleLift, bubbleTopOf} from './bannerLogic.js';
import {HOME_CLASS} from './hotseatHome.js';

export const PLACEMENT_CLASS = 'm3e-banners-shelf';
export const LIFT_CLASS = 'm3e-banners-lift';
const MENUS = ['quickSettings', 'dateMenu'];   // the shelf's corner bubbles (IsAnchoredToShelfCorner)

export class BannerPlacement {
    constructor() {
        const tray = this._tray = Main.messageTray;
        const bin = this._bin = tray._bannerBin;
        this._saved = {x: bin.get_x_align(), y: bin.get_y_align()};
        this._ids = [];
        this._queued = false;
        // Block and alignment are set by the panel (ui/panel.js _updatePanel / _onMenuSet): shadowed on the instance.
        Object.defineProperty(tray, 'bannerBlocked', {configurable: true, get: () => tray._bannerBlocked, set: () => {}});
        Object.defineProperty(tray, 'bannerAlignment', {configurable: true, get: () => bin.get_x_align(), set: () => {}});
        if (tray._bannerBlocked) {
            tray._bannerBlocked = false;
            tray._updateState();
        }
        bin.set_x_align(Clutter.ActorAlign.END);
        bin.set_y_align(Clutter.ActorAlign.END);
        tray.add_style_class_name(PLACEMENT_CLASS);
        tray._m3eBannerPlacement = {kind: 'shelf'};
        this._ids.push([Main.panel, Main.panel.connect('notify::style-class', () => this._syncLift())]);
        for (const key of MENUS) {
            const menu = Main.panel.statusArea[key]?.menu;
            if (!menu)
                continue;
            this._ids.push([menu, menu.connect('open-state-changed', () => this._queueLift())]);
            this._ids.push([menu.actor, menu.actor.connect('notify::allocation', () => this._queueLift())]);
        }
        this._ids.push([bin, bin.connect('notify::allocation', () => this._queueLift())]);
        this._syncLift();
    }

    destroy() {
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
        const tray = this._tray;
        this._anim?.stop();
        tray.translation_y = 0;
        delete tray.bannerBlocked;
        delete tray.bannerAlignment;
        delete tray._m3eBannerPlacement;
        tray.remove_style_class_name(PLACEMENT_CLASS);
        tray.remove_style_class_name(LIFT_CLASS);
        this._bin.set_x_align(this._saved.x);
        this._bin.set_y_align(this._saved.y);
        // A bar menu opened meanwhile blocks nothing now: the panel sets the block again at its next change.
        tray._updateState();
    }

    _syncLift() {
        if (Main.panel.has_style_class_name(HOME_CLASS))
            this._tray.add_style_class_name(LIFT_CLASS);
        else
            this._tray.remove_style_class_name(LIFT_CLASS);
    }

    // Moves the tray over the open bubble (or back), once the layout of the frame is done.
    _queueLift() {
        if (this._queued)
            return;
        this._queued = true;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._queued = false;
            this._laterId = 0;
            this._lift();
            return false;
        });
    }

    _lift() {
        const tray = this._tray;
        const tops = MENUS.map(key => {
            const menu = Main.panel.statusArea[key]?.menu;
            return menu?.isOpen ? menu.actor.get_allocation_box().y1 : null;
        });
        const [, trayY] = tray.get_transformed_position();
        const restBottom = trayY - tray.translation_y + this._bin.get_allocation_box().y2;
        const to = bubbleLift({binBottom: restBottom, bubbleTop: bubbleTopOf(tops), gap: POPUP_GAP});
        if (to === tray.translation_y)
            return;
        this._anim = animer(tray, {translation_y: to}, {ressort: SPRING.lift,
            fin: () => Main.layoutManager._queueUpdateRegions?.()});
    }
}
