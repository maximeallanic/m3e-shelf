/*
 * M3E peek effect (m3e-shelf): what the window previews' peek (windowPreview.js) does to the windows. Hovering the card of a window
 * puts that window above the others, which go dark under a scrim; leaving puts everything back. Every change of what is seen goes
 * through the layout extension's springs (m3e-layout, SPRING.peek in, SPRING.peekOut out, the same pair as the other overlays), and
 * nothing is shown or taken away in one frame:
 *
 *  - the scrim (an St.Widget in the window group, above every window, its colour the sheet's component.shelf.preview-dim) fades in
 *    and out with its opacity;
 *  - a window that is not already the top one comes as a GHOST: a Clutter.Clone of its actor above the scrim that fades in. When the
 *    ghost is opaque the real actor is raised above the scrim and the ghost is destroyed in the same frame (the two paint the same
 *    pixels), so that the window is really on top while it is peeked. On the way out the real actor goes back to its place and a ghost
 *    takes over its look and fades out, so that the window does not drop out of sight in one frame;
 *  - a minimized window has nothing on screen to blank and a clone of a hidden actor paints nothing: its real actor is shown above the
 *    scrim at opacity 0 and fades in, and on the way out fades to 0 before it is hidden and put back;
 *  - from one window to the next the two fades cross over on the same spring;
 *  - every fade takes over from the value shown (animer), so leaving while a window is still coming turns back from where it is,
 *    without a jump.
 * Without the engine (m3e-layout not enabled) or with the animations off everything is set at once, as the stock peek did. When
 * nothing is peeked there is no actor, no timeline and no signal.
 */
import Clutter from 'gi://Clutter'
import St from 'gi://St'

import { getMotion } from './m3eMotion.js'

const SCRIM_CLASS = 'm3e-preview-scrim'
const FULL = 255

export class PeekEffect {
  constructor() {
    this._scrim = null
    this._current = null // the entry of the window peeked now
    this._ghosts = new Map() // every ghost alive (coming or going) -> the entry it belongs to
    this._raised = new Map() // every real window actor raised above the scrim -> its entry
  }

  // Peek `window`: the window the pointer is on comes, the one peeked before (if any) goes.
  show(window) {
    const actor = window.get_compositor_private()

    if (!actor || this._current?.window === window) return

    const previous = this._current

    if (previous) this._leave(previous, true)

    // A minimized window still fading out from the last peek comes back from where it is.
    const entry = this._raised.get(actor) ?? this._newEntry(window, actor)

    entry.leaving = false
    this._current = entry
    this._showScrim(actor.get_parent())

    if (entry.minimized) {
      // Shown above the scrim and faded in: the actor has no pixels on screen to blank.
      if (!entry.raised) {
        actor.opacity = 0
        this._raise(entry)
      }

      this._fade(actor, FULL, this._spring(false))
    } else if (this._isTop(entry) && !this._ghosts.size) {
      this._raise(entry)
    } else {
      this._come(entry)
    }
  }

  // End the peek: the window goes, then the scrim. `immediate`: at once (the workspace changed, the shelf is going).
  hide(immediate) {
    if (this._current) this._leave(this._current, false)
    this._hideScrim()
    if (immediate) this._flush()
  }

  destroy() {
    this.hide(true)
  }

  _newEntry(window, actor) {
    const windows = this._windows(actor.get_parent())
    const entry = {
      window,
      actor,
      // The window right above it, which it goes back under (an index would drift with the other windows coming and going).
      next: windows[windows.indexOf(actor) + 1] ?? null,
      minimized: window.minimized,
      raised: false,
      leaving: false,
      ghost: null,
      destroyId: 0,
    }

    entry.destroyId = actor.connect('destroy', () => this._gone(entry))

    return entry
  }

  _isTop(entry) {
    return this._windows(entry.actor.get_parent()).at(-1) === entry.actor
  }

  // The windows of the group, bottom to top: neither the scrim, nor a ghost, nor a window raised for the peek.
  _windows(parent) {
    return parent
      .get_children()
      .filter(
        (c) => c !== this._scrim && !this._ghosts.has(c) && !this._raised.has(c),
      )
  }

  _fade(actor, target, spring, done) {
    const motion = getMotion()

    if (!motion || !motion.animationsOn() || !actor.mapped) {
      actor.remove_all_transitions()
      actor.opacity = target
      done?.()
      return
    }

    motion.animer(actor, { opacity: target }, { ressort: spring, fin: done })
  }

  _spring(out) {
    const motion = getMotion()

    return motion ? (out ? motion.SPRING.peekOut : motion.SPRING.peek) : null
  }

  _showScrim(parent) {
    if (!this._scrim) {
      this._scrim = new St.Widget({
        style_class: SCRIM_CLASS,
        reactive: false,
        opacity: 0,
        width: global.stage.width,
        height: global.stage.height,
      })
      parent.add_child(this._scrim)
    } else if (this._scrim.get_parent() !== parent) {
      this._scrim.get_parent()?.remove_child(this._scrim)
      parent.add_child(this._scrim)
    }

    // Above every window that is not raised, under the ones raised and the ghosts.
    const last = this._windows(parent).at(-1)

    if (last) parent.set_child_above_sibling(this._scrim, last)

    this._fade(this._scrim, FULL, this._spring(false))
  }

  _hideScrim() {
    const scrim = this._scrim

    if (!scrim) return

    this._fade(scrim, 0, this._spring(true), () => {
      if (this._scrim === scrim) this._destroyScrim()
    })
  }

  _destroyScrim() {
    this._scrim?.destroy()
    this._scrim = null
  }

  // The real window above the scrim (the minimized one shown).
  _raise(entry) {
    const parent = entry.actor.get_parent()

    if (!parent) return

    if (entry.minimized) entry.actor.show()

    parent.set_child_above_sibling(entry.actor, this._scrim ?? null)
    entry.raised = true
    this._raised.set(entry.actor, entry)
  }

  _ghostOf(entry, opacity) {
    const ghost = new Clutter.Clone({
      source: entry.actor,
      reactive: false,
      opacity,
    })

    ghost.set_position(entry.actor.x, entry.actor.y)
    entry.actor.get_parent().add_child(ghost)
    this._ghosts.set(ghost, entry)
    entry.ghost = ghost

    return ghost
  }

  _dropGhost(entry) {
    const ghost = entry.ghost

    if (!ghost) return

    entry.ghost = null
    this._ghosts.delete(ghost)
    ghost.destroy()
  }

  // The window comes over its ghost, then stands up for real.
  _come(entry) {
    const ghost = this._ghostOf(entry, 0)

    this._fade(ghost, FULL, this._spring(false), () => {
      if (entry.ghost !== ghost) return

      this._raise(entry)
      this._dropGhost(entry)
    })
  }

  // The window goes. `crossfade`: another one comes at the same time, on the same spring.
  _leave(entry, crossfade) {
    if (this._current === entry) this._current = null

    entry.leaving = true

    const spring = this._spring(!crossfade)

    // A minimized window fades where it is, then is hidden and put back.
    if (entry.minimized) {
      if (entry.raised) {
        this._fade(entry.actor, 0, spring, () => {
          if (!entry.leaving) return

          this._restore(entry)
          entry.actor.opacity = FULL
        })
      }
      return
    }

    // Still coming: its ghost turns back from the value shown, the real window never left its place.
    if (!entry.raised) {
      this._goAway(entry, spring)
      return
    }

    // Raised for real: a ghost takes over its look above the scrim (the window would go dark under the scrim while it fades),
    // the real window goes back to its place.
    this._ghostOf(entry, FULL)
    this._restore(entry)
    this._goAway(entry, spring)
  }

  _goAway(entry, spring) {
    const ghost = entry.ghost

    if (!ghost) return

    this._fade(ghost, 0, spring, () => {
      if (entry.ghost === ghost) this._dropGhost(entry)
    })
  }

  // The real window in its place among the others, the minimized one hidden again.
  _restore(entry) {
    const actor = entry.actor
    const parent = actor.get_parent()

    this._raised.delete(actor)
    entry.raised = false

    if (parent) {
      const others = this._windows(parent).filter((c) => c !== actor)

      if (entry.next && others.includes(entry.next)) {
        parent.set_child_below_sibling(actor, entry.next)
      } else if (others.length) {
        parent.set_child_above_sibling(actor, others.at(-1))
      }
    }

    if (entry.minimized && entry.window.minimized) actor.hide()
  }

  // The peeked window was closed or destroyed under the peek.
  _gone(entry) {
    entry.destroyId = 0
    this._raised.delete(entry.actor)
    this._dropGhost(entry)

    if (this._current === entry) {
      this._current = null
      this._hideScrim()
    }
  }

  _flush() {
    for (const [ghost, entry] of [...this._ghosts]) {
      entry.ghost = null
      ghost.remove_all_transitions()
      ghost.destroy()
    }

    this._ghosts.clear()

    for (const entry of [...this._raised.values()]) {
      entry.actor.remove_all_transitions()
      entry.leaving = false
      this._restore(entry)
      entry.actor.opacity = FULL
    }

    this._destroyScrim()
  }
}
