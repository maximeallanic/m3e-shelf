// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The notification list of the status bubble shows nothing when it holds no notification (user, 2026-12-03: the "No Notifications"
// icon and text were too big and conspicuous; ChromeOS's tray shows none either). The Shell's list (CalendarMessageList) draws a
// Placeholder and hides its Clear button when its view is `empty`; here the whole list is out of the bubble then, so the card is
// the quick settings alone and the list takes no height:
//   - a notification arrives: the list is shown at once; the item reveals itself on its own motion (m3e-motion's notification-list.js);
//   - the last one is dismissed: the item has left on that same motion, the list (what remains is the Clear row and its gap) folds
//     away on the bubble's expand curve, then is hidden; a notification arriving during the fold stops it and the list is whole again;
//   - the bubble closed, or animations off: the list is shown or hidden at once.
// The Clear button goes with the list (nothing to clear); do-not-disturb is the quick settings' own tile and is untouched.
import {TOKENS} from './m3e/tokens.js';
import {animer, proprieteVirtuelle, retirerPropriete, animationsOn} from './motion.js';
import {foldHeight} from './statusBubbleLogic.js';

const SHELF = TOKENS.component.shelf;
const [CX1, CY1, CX2, CY2] = SHELF.bubbleExpandCurve;
const FOLD = {courbe: {segments: [[0, 0, CX1, CY1, CX2, CY2, 1, 1]]}, duree: SHELF.bubbleExpandDuration};
const HOLD = {courbe: {segments: [[0, 0, 1 / 3, 1 / 3, 2 / 3, 2 / 3, 1, 1]]}, duree: 1};
const PROPERTY = 'm3e-list-fold';
const SEUIL = 0.002;

export class ListPresence {
    // `list`: the Shell's CalendarMessageList (already in the bubble); `onChange`: called when the list's presence changed.
    constructor(list, onChange) {
        this._list = list;
        this._view = list._messageView;
        this._onChange = onChange;
        this._amount = 1;
        this._natural = 0;
        this._folding = false;
        this._path = proprieteVirtuelle(list, PROPERTY, {lire: () => this._amount, ecrire: v => this._set(v)});
        // The Shell's "No Notifications" placeholder is bound to `empty` and would show while the list folds away, and its natural height
        // would grow the list: it takes no room and is clipped, for good while the bubble lives.
        this._placeholder = list._placeholder ?? null;
        this._placeholder?.set({height: 0, clip_to_allocation: true});
        // The height the list had with its notifications: the Shell hides its Clear row in the very emission that tells the list is
        // empty, before any new layout, so the fold starts from what was on screen.
        this._shownHeight = 0;
        this._heightId = list.connect('notify::allocation', () => {
            if (!this._view.empty && !this._folding)
                this._shownHeight = list.height;
        });
        this._id = this._view.connect('notify::empty', () => this._sync(true));
        this._sync(false);
    }

    destroy() {
        this._view.disconnect(this._id);
        this._list.disconnect(this._heightId);
        this._settle();
        retirerPropriete(this._list, PROPERTY);
        this._reset();
        this._list.visible = true;
        this._placeholder?.set({height: -1, clip_to_allocation: false});
    }

    // True while the list takes room in the bubble.
    get shown() {
        return this._list.visible;
    }

    _sync(animate) {
        const list = this._list;
        if (!this._view.empty) {
            this._settle();
            this._reset();
            const was = list.visible;
            list.visible = true;
            if (!was)
                this._onChange();
            return;
        }
        if (!list.visible || this._folding)
            return;
        if (!animate || !list.mapped || !animationsOn()) {
            this._settle();
            this._reset();
            list.visible = false;
            this._onChange();
            return;
        }
        this._natural = Math.max(this._shownHeight, list.height);
        this._folding = true;
        list.clip_to_allocation = true;
        list.set_height(this._natural);
        animer(list, {[this._path]: 0}, {ressort: FOLD, seuil: SEUIL, fin: () => {
            if (!this._folding)
                return;
            this._reset();
            list.visible = false;
            this._onChange();
        }});
    }

    _set(amount) {
        this._amount = amount;
        this._list.set_height(foldHeight({natural: this._natural, amount}));
        this._list.opacity = Math.round(255 * Math.min(1, Math.max(0, amount)));
        this._onChange();
    }

    // Ends the fold where it is (a track belongs to one animation: this one takes it over, with no `fin` for the old one).
    _settle() {
        if (!this._folding)
            return;
        this._folding = false;
        animer(this._list, {[this._path]: this._amount}, {ressort: HOLD, seuil: SEUIL});
    }

    _reset() {
        this._folding = false;
        this._amount = 1;
        this._list.set_height(-1);
        this._list.opacity = 255;
        this._list.clip_to_allocation = false;
    }
}
