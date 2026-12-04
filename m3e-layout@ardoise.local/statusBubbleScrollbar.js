// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The notification list's scroll bar in the status bubble (user, 2026-12-04: « s'il y a une scrollbar, elle est cachée par les
// notifications »). The Shell's list keeps a gutter for its overlay bar (.message-view has a 12 px end margin); the bubble's list is as wide
// as the card's content (16-shelf-status-bubble.css, margin 0), and St paints the content after the bar, so the cards covered it, the
// handle showing in the 2 px between two cards only. The bar is painted above the content, as the theme's GTK scroll bars are (overlaid on
// the content, nothing moves in the layout: overrides/src/gtk4/70-cross-cutting.css) and as Android's. The Shell's own rules draw it
// (the stock StScrollBar sheet: the theme does not restyle the Shell's bars).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {barToRaise} from './statusBubbleLogic.js';

export class ListScrollbar {
    // `list`: the Shell's CalendarMessageList (already in the bubble).
    constructor(list) {
        this._scroll = list._scrollView ?? null;
        this._raised = null;
        this._order = [];
        if (!this._scroll)
            return;
        const children = this._scroll.get_children();
        const bar = children.find(c => c instanceof St.ScrollBar && c.orientation === Clutter.Orientation.VERTICAL) ?? null;
        const raise = barToRaise(children, bar);
        if (!raise)
            return;
        this._order = children;
        this._scroll.set_child_above_sibling(raise, children[children.length - 1]);
        this._raised = raise;
    }

    destroy() {
        // Back where the Shell put it: just below the child that followed it.
        if (this._raised && this._raised.get_parent() === this._scroll)
            this._scroll.set_child_below_sibling(this._raised, this._order[this._order.indexOf(this._raised) + 1] ?? null);
        this._raised = null;
    }
}
