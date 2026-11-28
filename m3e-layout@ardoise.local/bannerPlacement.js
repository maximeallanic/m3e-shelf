// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Notification banners at the bottom right, as ChromeOS places its popups (AshMessagePopupCollection): anchored to the
// end edge of the primary monitor's work area, above the shelf. The Shell's tray (MessageTray) shows one banner at a
// time and queues the others, so what is placed here is that one banner (limit: no stack of three).
//   - the banner bin is aligned to the bottom and to the end edge (Clutter mirrors START/END with the text direction, so
//     RTL puts it at the bottom left, as GetPopupOriginX does); the distances to the edges are the theme's
//     (15-shelf.css, .m3e-banners-shelf, component.shelf.notification-*);
//   - the tray carries `m3e-banners-shelf` (placement) and `_m3eBannerPlacement` for m3e-motion: the entry then comes
//     from the anchored edge and the exit is a fade (message_popup_collection.cc, kFadeIn / kFadeOut);
//   - in tablet mode the hotseat floats above the work area's bottom (no strut): the banner stands above it, as
//     Chromium's popups stand above an extended hotseat (CalculateExtendedHotseatOffset). Chromium's fixed 16 for the
//     hotseat's home state (GetBubbleInsetHotseatCompensation) is not copied: the hotseat is measured instead;
//   - the Shell blocks the banners while a menu of their bar box is open (ui/panel.js: bannerBlocked). ChromeOS does not:
//     the popups stay above the open bubble (NotifierCollisionHandler). The block is ignored here and the tray moves up
//     over the open bubble instead, with the springs of the layout (FastSpatial; Chromium's kMoveDown is 120 ms);
//   - the OSD (volume, brightness) takes the same corner and is below the banner (osdPlacement.js): its box is one more
//     obstacle the banner stands above, a gap over it, as ChromeOS stacks shelf, slider bubble, popups;
//   - disabling puts alignment, block and classes back.
// Do-not-disturb, fullscreen and lock screen are decided by the Shell (sources' policies, sessionMode): untouched.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {animer, SPRING} from './motion.js';
import {POPUP_GAP, bubbleLift} from './bannerLogic.js';
import {OsdPlacement} from './osdPlacement.js';

export const PLACEMENT_CLASS = 'm3e-banners-shelf';
export const WIDE_CLASS = 'm3e-banners-wide';   // ChromeOS's popup width (component.shelf.notification-width-ash), behind a setting
const WIDE_KEY = 'notification-width-ash';
const MENUS = ['quickSettings', 'dateMenu'];   // the shelf's corner bubbles (IsAnchoredToShelfCorner)

export class BannerPlacement {
    // `settings`: the extension's own (Gio.Settings of org.gnome.shell.extensions.m3e-layout), for the width key.
    constructor(settings = null) {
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
        this._settings = settings;
        if (settings) {
            this._ids.push([settings, settings.connect(`changed::${WIDE_KEY}`, () => this._syncWidth())]);
            this._syncWidth();
        }
        for (const key of MENUS) {
            const menu = Main.panel.statusArea[key]?.menu;
            if (!menu)
                continue;
            this._ids.push([menu, menu.connect('open-state-changed', () => this._queueLift())]);
            this._ids.push([menu.actor, menu.actor.connect('notify::allocation', () => this._queueLift())]);
        }
        this._ids.push([bin, bin.connect('notify::allocation', () => this._queueLift())]);
        // The OSD takes the same corner: shown, it is one more thing a banner stands above (a banner arriving meanwhile enters
        // already lifted, an OSD arriving under a banner pushes it in one move).
        this._osd = new OsdPlacement(() => this._queueLift());
        // The shelf's box moves with the hotseat's reveal and its morph.
        const box = Main.layoutManager.panelBox;
        for (const signal of ['notify::translation-y', 'notify::y', 'notify::height', 'notify::visible'])
            this._ids.push([box, box.connect(signal, () => this._queueLift())]);
        this._queueLift();
    }

    // The width class follows the setting; the width itself is the theme's (15-shelf.css).
    _syncWidth() {
        if (this._settings.get_boolean(WIDE_KEY))
            this._tray.add_style_class_name(WIDE_CLASS);
        else
            this._tray.remove_style_class_name(WIDE_CLASS);
        this._queueLift();   // the card's width changes the bin's allocation
    }

    destroy() {
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        this._osd?.destroy();
        this._osd = null;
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
        tray.remove_style_class_name(WIDE_CLASS);
        this._bin.set_x_align(this._saved.x);
        this._bin.set_y_align(this._saved.y);
        // A bar menu opened meanwhile blocks nothing now: the panel sets the block again at its next change.
        tray._updateState();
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

    // The things the banner must stand above: the open bubbles and the OSD's box (a gap of POPUP_GAP above them) and the shelf's box where it
    // rises above the work area's bottom, i.e. the hotseat (the shelf's own bottom gap above it, like the clamshell's).
    _obstacles() {
        const out = MENUS.map(key => {
            const menu = Main.panel.statusArea[key]?.menu;
            return menu?.isOpen ? {top: (menu._boxPointer ?? menu.actor).get_allocation_box().y1, gap: POPUP_GAP} : null;
        });
        const box = Main.layoutManager.panelBox;
        const [, boxTop] = box.get_transformed_position();
        out.push(box.visible ? {top: boxTop, gap: this._edgeGap()} : null);
        out.push(this._osd?.obstacle() ?? null);
        return out;
    }

    // The theme's distance from the shelf to the banner (component.shelf.notification-bottom): the bin's bottom margin.
    _edgeGap() {
        return this._bin.get_theme_node().get_margin(St.Side.BOTTOM);
    }

    _lift() {
        const tray = this._tray;
        const [, trayY] = tray.get_transformed_position();
        const restBottom = trayY - tray.translation_y + this._bin.get_allocation_box().y2;
        const card = tray._banner;
        const binTop = card?.mapped ? card.get_transformed_position()[1] - tray.translation_y : null;
        const minTop = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex).y;
        const to = bubbleLift({binBottom: restBottom, binTop, minTop, obstacles: this._obstacles()});
        if (to === tray.translation_y)
            return;
        this._anim = animer(tray, {translation_y: to}, {ressort: SPRING.lift,
            fin: () => Main.layoutManager._queueUpdateRegions?.()});
    }
}
