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
import {DestroyWatch} from './destroyWatch.js';
import {bandHeight, flipTransform, growSlide, moved, remember} from './flipLogic.js';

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

// What identifies an element across the change. A relayout of the taskbar (new panel size) destroys its icons and builds
// new ones: an app's icon is the same icon to the eye, so it is matched by its app; everything else is its own actor.
const keyOf = actor => actor.child?._delegate?.app?.get_id?.() ?? actor;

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
        if (!animationsOn())
            return null;
        const box = dtp.panelBox;
        // Hidden (the hotseat over an app): nothing to morph from; if the shelf appears, it slides in (commit()).
        if (!box.visible || box.translation_y > 0)
            return {dtp, hidden: true, rects: new Map(), ghosts: new Map(), box: null, watch: new DestroyWatch([box])};
        const shown = elements(dtp);
        const before = {
            dtp,
            box: rectOf(box),
            hidden: false,
            rects: new Map(shown.map(a => [keyOf(a), rectOf(a)])),
            ghosts: new Map(shown.map(a => [keyOf(a), this._ghost(a)])),
            watch: new DestroyWatch([box, dtp.taskbar._box]),
        };
        // The taskbar rebuilt before the first frame laid out (new panel size, monitor change): the shelf seen above is
        // gone, so are the clones of its icons; commit() finds the watch dead and plays nothing.
        before.watch.onDead(() => this.discard(before));
        return before;
    }

    // The snapshot will not be committed (nothing laid out, or its shelf is gone): its clones and its watch go.
    discard(before) {
        before?.watch?.release();
        for (const ghost of before?.ghosts.values() ?? [])
            ghost.destroy();
        before?.ghosts.clear();
    }

    // Last, Invert, Play: to call on the first frame laid out after the change (the allocations are the new ones, the
    // frame is not painted yet).
    commit(before) {
        if (!before)
            return;
        this._end();
        // The taskbar of the snapshot is destroyed (relayout in between): nothing to animate, nothing to read.
        if (before.watch && !before.watch.alive)
            return;
        before.watch?.release();
        const {dtp} = before;
        const box = dtp.panelBox;
        const run = {pending: 0, saved: new Map(), ghosts: [], clip: 0, clipped: new Map(), dtp, addedId: 0, hideId: 0};
        this._run = run;
        const after = rectOf(box);
        const monitor = Main.layoutManager.primaryMonitor;
        run.clip = bandHeight(before.box ?? after, after, monitor);
        this._cover(run);
        const container = Main.layoutManager.screenTransition;
        run.addedId = container.connect('child-added', (_c, actor) => this._clip(run, actor));

        const go = (actor, from, targets, spring) => {
            run.pending++;
            actor.set(from);
            animer(actor, targets, {ressort: spring, fin: () => this._done(run)});
        };
        // panelBox's translation is also driven by intellihide (hide / reveal), which takes it over without ending this
        // animation: not counted, the run does not wait for it.
        // The layout manager computes the struts from where panelBox is painted: asked again once it is at rest (a strut
        // computed while it slid is wrong, and nothing else asks again when intellihide is off).
        const slide = (from, to, spring) => {
            box.translation_y = from;
            animer(box, {translation_y: to}, {ressort: spring, fin: () => Main.layoutManager._queueUpdateRegions()});
        };
        // panelBox: a hidden hotseat that gives way to the shelf slides in; a shelf that grows takes its extra height as a
        // slide up. Both end where intellihide wants it: at 0 when shown.
        if (before.hidden && box.visible && box.translation_y === 0) {
            slide(after.height, 0, SPRING.reveal);
        } else if (!before.hidden && box.translation_y === 0 && moved(before.box, after)) {
            slide(growSlide(before.box, after).y, 0, SPRING.morph);
        }
        const now = new Map(elements(dtp).map(a => [keyOf(a), a]));
        for (const [key, was] of before.rects) {
            const ghost = before.ghosts.get(key);
            const actor = now.get(key);
            if (!actor) {
                this._leave(run, ghost);
                continue;
            }
            ghost.destroy();
            const rect = rectOf(actor);
            if (!moved(was, rect))
                continue;
            const pivot = actor.pivot_point;
            remember(run.saved, actor, [pivot.x, pivot.y]);
            actor.set_pivot_point(0.5, 0.5);
            go(actor, flipTransform(was, rect), IDENTITY, SPRING.morph);
        }
        for (const [key, actor] of now) {
            if (before.rects.has(key))
                continue;
            remember(run.saved, actor, null);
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
