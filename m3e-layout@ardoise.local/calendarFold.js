// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The Shell's calendar (ui/calendar.js, the `.calendar` grid of the clock menu) folded to the week of its selected date, and
// unfolded again, in place:
//   - references: ChromeOS's calendar view shows one row of the month above its event list when the list opens
//     (ash/system/time/calendar_view.cc, Chromium e33b88cc0c91: OpenEventList / CloseEventList, GetSingleVisibleRowHeight, the
//     move animated for kAnimationDurationForEventsMoving 400 ms and closed in kAnimationDurationForClosingEvents 200 ms);
//     Android exposes an expandable node to accessibility through AccessibilityNodeInfo ACTION_EXPAND / ACTION_COLLAPSE, ATK
//     through the states EXPANDABLE and EXPANDED used here;
//   - the weeks are the Shell's: its grid already starts them on the locale's first day (Shell.util_get_week_start, or the
//     org.gnome.desktop.calendar key), so the folded week is the grid's row that holds the date, never a hardcoded Monday or Sunday;
//   - the fold keeps that row and takes the others off (invisible, so the grid's layout collapses them) after a fade; the height
//     and the row's position move on the layout's M3E springs (DefaultSpatial) and the fade on DefaultEffects, instantly when
//     animations are off or reduced; direction does not matter (the motion is vertical);
//   - unfolding: a click or tap on a day, on the month's arrows or on the calendar, or the keyboard on a focused day (its
//     `clicked`), asks for it (`onUnfold`); the owner decides when to fold (calendarFoldLogic.js);
//   - the state is exposed to assistive technologies: EXPANDABLE always, EXPANDED while the month shows;
//   - disabling puts the grid back as the Shell built it.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {animer, animationsOn, SPRING} from './motion.js';
import {foldDelta, weekRow} from './calendarFoldLogic.js';

const WEEK_LABEL = 'calendar-week-number';
const SPRINGS = {height: SPRING.morph, translation_y: SPRING.morph, opacity: 'DefaultEffects'};

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export class CalendarFold {
    // `onUnfold()`: a click, tap or key asked for the month; `onSettled()`: a fold or unfold ended (the heights are final).
    constructor(calendar, {onUnfold, onSettled}) {
        this._cal = calendar;
        this._onUnfold = onUnfold;
        this._onSettled = onSettled;
        this._folded = false;
        this._busy = 0;
        this._rowH = 0;
        this._kept = [];
        this._others = [];
        this._hooked = new WeakSet();
        this._laterId = 0;
        this._ids = [];
        this._hook();
        this._ids.push([calendar, calendar.connect('child-added', () => this._queueRehook())]);
        this._gesture = new Clutter.ClickGesture({enabled: false});
        this._gesture.connect('recognize', () => this._onUnfold());
        calendar.add_action(this._gesture);
        this._state();
    }

    get folded() {
        return this._folded;
    }

    get busy() {
        return this._busy > 0;
    }

    // What the fold takes off the calendar's height, 0 until the grid has been laid out once.
    delta() {
        const days = this._cal._buttons ?? [];
        if (days.length >= 14 && days[7].y - days[0].y > 0)
            this._rowH = days[7].y - days[0].y;
        return foldDelta({rows: Math.ceil(days.length / 7), rowHeight: this._rowH});
    }

    // Folds to the week of the selected date. `animate`: on the springs (false: at once).
    fold(animate) {
        if (this._folded || this._busy || this.delta() <= 0 || !this._pick())
            return false;
        this._folded = true;
        this._state();
        const cal = this._cal;
        const shift = this._keep * this._rowH;
        if (!animate || !animationsOn() || !cal.mapped) {
            this._settleFolded();
            return true;
        }
        const h0 = cal.height;
        cal.set({clip_to_allocation: true, height: h0});
        this._go([[cal, {height: h0 - this.delta()}], ...this._kept.map(a => [a, {translation_y: -shift}]),
            ...this._others.map(a => [a, {opacity: 0}])], () => this._settleFolded());
        return true;
    }

    unfold(animate) {
        if (!this._folded || this._busy)
            return false;
        this._folded = false;
        this._state();
        const cal = this._cal;
        const shift = this._keep * this._rowH;
        for (const a of this._others)
            a.visible = true;
        if (!animate || !animationsOn() || !cal.mapped) {
            this._reset();
            return true;
        }
        // Clutter's preferred height includes the margins; the height set here is the allocation's, without them.
        const node = cal.get_theme_node();
        const h1 = cal.get_preferred_height(-1)[1] - node.get_margin(St.Side.TOP) - node.get_margin(St.Side.BOTTOM);
        cal.set({clip_to_allocation: true, height: h1 - this.delta()});
        for (const a of this._kept)
            a.translation_y = -shift;
        for (const a of this._others)
            a.opacity = 0;
        this._go([[cal, {height: h1}], ...this._kept.map(a => [a, {translation_y: 0}]),
            ...this._others.map(a => [a, {opacity: 255}])], () => this._reset());
        return true;
    }

    destroy() {
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
        for (const [obj, id] of this._ids)
            obj.disconnect(id);
        this._ids = [];
        for (const a of [this._cal, ...this._kept, ...this._others])
            a.remove_all_transitions?.();
        this._folded = false;
        this._busy = 0;
        for (const a of this._others)
            a.visible = true;
        this._reset();
        this._cal.remove_action(this._gesture);
        for (const s of [Atk.StateType.EXPANDABLE, Atk.StateType.EXPANDED])
            this._cal.remove_accessible_state(s);
    }

    // Which actors stay (the selected date's week, its week-number label) and which go.
    _pick() {
        const days = this._cal._buttons ?? [];
        const keep = weekRow(days.map(b => b._date), this._cal._selectedDate, sameDay);
        if (keep < 0)
            return false;
        const kept = days.slice(keep * 7, keep * 7 + 7);
        const labels = this._cal.get_children().filter(c => c.has_style_class_name?.(WEEK_LABEL));
        const y = kept[0].y;
        this._keep = keep;
        for (const l of labels) {
            if (Math.abs(l.y - y) < 1)
                kept.push(l);
        }
        this._kept = kept;
        this._others = [...days, ...labels].filter(a => !kept.includes(a));
        return true;
    }

    _go(moves, done) {
        this._busy = moves.length;
        for (const [actor, props] of moves) {
            animer(actor, props, {ressort: SPRINGS[Object.keys(props)[0]], fin: () => {
                if (--this._busy === 0)
                    done();
            }});
        }
    }

    // Folded, at rest: only the week's row is visible, in place at the top of the grid.
    _settleFolded() {
        this._busy = 0;
        for (const a of this._others) {
            a.visible = false;
            a.opacity = 255;
        }
        for (const a of this._kept)
            a.translation_y = 0;
        this._cal.set({height: -1, clip_to_allocation: false});
        this._gesture.enabled = true;
        this._onSettled?.();
    }

    // Unfolded, at rest.
    _reset() {
        this._busy = 0;
        for (const a of [...this._kept, ...this._others]) {
            a.translation_y = 0;
            a.opacity = 255;
        }
        this._cal.set({height: -1, clip_to_allocation: false});
        this._gesture.enabled = false;
        this._onSettled?.();
    }

    _state() {
        this._cal.add_accessible_state(Atk.StateType.EXPANDABLE);
        if (this._folded)
            this._cal.remove_accessible_state(Atk.StateType.EXPANDED);
        else
            this._cal.add_accessible_state(Atk.StateType.EXPANDED);
    }

    // A click (or Enter or Space on a focused day) on a day or an arrow asks for the month.
    _hook() {
        const cal = this._cal;
        for (const b of [...(cal._buttons ?? []), cal._backButton, cal._forwardButton]) {
            if (!b || this._hooked.has(b))
                continue;
            this._hooked.add(b);
            b.connect('clicked', () => {
                if (this._folded)
                    this._onUnfold();
            });
        }
    }

    // The Shell rebuilds the days (a month, an event source change): new buttons are hooked, and a folded calendar folds them too.
    _queueRehook() {
        if (this._laterId)
            return;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laterId = 0;
            this._hook();
            const days = this._cal._buttons ?? [];
            if (this._folded && !this._busy && days.some(b => !this._kept.includes(b) && !this._others.includes(b))) {
                this._folded = false;
                this._kept = [];
                this._others = [];
                this.fold(false);
            }
            return GLib.SOURCE_REMOVE;
        });
    }
}
