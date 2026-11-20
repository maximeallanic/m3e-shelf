// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The shelf <-> hotseat morph (FLIP, flipLogic.js). The change of settings (hotseat.js) relays the shelf out in one go:
// larger bar, bigger icons, the launcher button gone. Here the shelf is seen before the change (snapshot()), and from
// the first frame laid out after it (commit()) every element is shown where it was and springs to where it is, with
// M3E springs (motion.js): panelBox slides up by the extra height (its background, blur and shadow layers follow its
// translation), each icon and status button moves and scales from its old rect, an element that leaves is a clone that
// shrinks and fades, one that comes is faded in. Nothing is relaid out per frame: transforms only.
//
// While m3e-motion's screen hold shows its capture (tablet-mode's switch), the capture is clipped above the shelf's
// band, so that the live shelf, not its old image, is what the person sees animating.
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SPRING, animationsOn, animer} from './motion.js';
import {bandHeight, flipTransform, growSlide, moved} from './flipLogic.js';

const IDENTITY = {scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0};

function rectOf(actor) {
    const e = actor.get_transformed_extents();
    return {x: e.get_x(), y: e.get_y(), width: e.get_width(), height: e.get_height()};
}

// The elements that move on their own: the direct children of the shelf's bar (status buttons, boxes) and every icon of
// the taskbar (not its scroll container, which only holds them).
function elements(dtp) {
    const set = new Set(dtp.panel.get_children().filter(a => a !== dtp.taskbar.actor));
    for (const icon of dtp.taskbar._getTaskbarIcons(true))
        set.add(icon);
    return [...set].filter(a => a.mapped && a.visible && a.opacity > 0);
}

const isPrimaryCapture = actor => {
    const m = Main.layoutManager.primaryMonitor;
    return Boolean(m) && actor.x === m.x && actor.y === m.y && actor.width === m.width && actor.height === m.height;
};

export class Morph {
    constructor() {
        this._run = null;
    }

    // First: the shelf as displayed. Returns what commit() needs.
    snapshot(dtp) {
        if (!animationsOn() || !dtp.panelBox.visible)
            return null;
        const box = dtp.panelBox;
        return {
            dtp,
            box: rectOf(box),
            hidden: box.translation_y > 0,
            rects: new Map(elements(dtp).map(a => [a, rectOf(a)])),
            ghosts: new Map(elements(dtp).map(a => [a, this._ghost(a)])),
        };
    }

    // Last, Invert, Play: to call on the first frame laid out after the change (the allocations are the new ones, the
    // frame is not painted yet).
    commit(before) {
        if (!before)
            return;
        this._end();
        const {dtp} = before;
        const box = dtp.panelBox;
        const run = {pending: 0, saved: new Map(), ghosts: [], clip: 0, clipped: new Map(), dtp, addedId: 0, hideId: 0};
        this._run = run;
        const after = rectOf(box);
        const monitor = Main.layoutManager.primaryMonitor;
        run.clip = bandHeight(before.box, after, monitor);
        this._cover(run);
        const container = Main.layoutManager.screenTransition;
        run.addedId = container.connect('child-added', (_c, actor) => this._clip(run, actor));

        const go = (actor, from, targets, spring) => {
            run.pending++;
            actor.set(from);
            animer(actor, targets, {ressort: spring, fin: () => this._done(run)});
        };
        // panelBox: the extra height is taken by a slide up (it ends where intellihide wants it: at 0 when shown).
        if (!before.hidden && box.translation_y === 0 && moved(before.box, after)) {
            const slide = growSlide(before.box, after);
            go(box, {translation_y: slide.y}, {translation_y: 0}, SPRING.morph);
        }
        const shift = {x: 0, y: before.hidden ? 0 : box.translation_y};
        for (const [actor, was] of before.rects) {
            const ghost = before.ghosts.get(actor);
            if (!actor.mapped || !actor.visible) {
                if (ghost)
                    this._leave(run, ghost);
                continue;
            }
            ghost?.destroy();
            const now = rectOf(actor);
            if (!moved(was, now))
                continue;
            const pivot = actor.pivot_point;
            run.saved.set(actor, [pivot.x, pivot.y]);
            actor.set_pivot_point(0.5, 0.5);
            const start = flipTransform(was, now, shift);
            go(actor, start, IDENTITY, SPRING.morph);
        }
        for (const actor of elements(dtp)) {
            if (before.rects.has(actor))
                continue;
            run.saved.set(actor, null);
            go(actor, {opacity: 0, scale_x: 0.8, scale_y: 0.8}, {opacity: 255, scale_x: 1, scale_y: 1}, SPRING.morph);
        }
        if (run.pending === 0)
            this._end();
    }

    // A clone of `actor` as it is now, hidden until the shelf is relaid out.
    _ghost(actor) {
        const clone = new Clutter.Clone({source: actor, reactive: false});
        const r = rectOf(actor);
        clone.set({x: r.x, y: r.y, width: r.width, height: r.height, visible: false});
        Main.layoutManager.uiGroup.add_child(clone);
        return clone;
    }

    // The element that left: its clone, shown where it was, shrinks and fades.
    _leave(run, ghost) {
        ghost.show();
        ghost.set_pivot_point(0.5, 0.5);
        run.ghosts.push(ghost);
        run.pending++;
        animer(ghost, {opacity: 0, scale_x: 0.6, scale_y: 0.6}, {ressort: SPRING.morph, fin: () => this._done(run)});
    }

    _cover(run) {
        for (const actor of Main.layoutManager.screenTransition.get_children())
            this._clip(run, actor);
    }

    // The primary monitor's capture shows nothing in the shelf's band.
    _clip(run, actor) {
        if (!isPrimaryCapture(actor))
            return;
        actor.set_clip(0, 0, actor.width, Math.max(0, actor.height - run.clip));
        if (!run.clipped.has(actor))
            run.clipped.set(actor, actor.connect('destroy', () => run.clipped.delete(actor)));
    }

    _done(run) {
        if (this._run !== run || --run.pending > 0)
            return;
        // The capture, if any, stays clipped until it is gone.
        const container = Main.layoutManager.screenTransition;
        if (!container.visible)
            this._end();
        else if (!run.hideId)
            run.hideId = container.connect('hide', () => this._end());
    }

    _end() {
        const run = this._run;
        if (!run)
            return;
        this._run = null;
        const container = Main.layoutManager.screenTransition;
        if (run.addedId)
            container.disconnect(run.addedId);
        if (run.hideId)
            container.disconnect(run.hideId);
        for (const [actor, id] of run.clipped) {
            actor.disconnect(id);
            actor.remove_clip();
        }
        for (const [actor, pivot] of run.saved) {
            actor.set({...IDENTITY, opacity: 255});
            if (pivot)
                actor.set_pivot_point(...pivot);
        }
        for (const ghost of run.ghosts)
            ghost.destroy();
    }

    destroy() {
        this._end();
    }
}
