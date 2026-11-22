/*
 * M3E: the shelf is never on the lock screen.
 *
 * The Shell pushes the unlock-dialog session mode at the first moment of a lock, and the Shell patched for this desktop
 * (extensionSystem-Disable-session-extensions-after-the-lock-transition) disables the extensions that mode does not
 * support only once the lock screen is shown, up to 5 s later. Until then the taskbar's panel box keeps its place over the
 * lock screen; when the extension is finally disabled the panel returns to the top, and when the session is unlocked the
 * extension is enabled again after the unlock transition and the shelf pops up on the bare desktop.
 *
 * Here the shelf leaves at once when the session becomes locked (before the next frame is painted), and a shelf born after
 * a lock slides in instead of popping up. The slide is Chromium's shelf animation: ShelfConfig::shelf_animation_duration()
 * (ash/shelf/shelf_config.cc, 300 ms), EASE_OUT (ash/shelf/shelf_view.cc, bounds animator); Clutter's `ease` is instant when
 * the session turned animations off (Settings > Accessibility > Reduce animation).
 */
import Clutter from 'gi://Clutter'
import St from 'gi://St'

import * as Main from 'resource:///org/gnome/shell/ui/main.js'

import { PERSISTENTSTORAGE } from './extension.js'

const SLIDE_MS = 300
// Where the shelf was disabled while the session was locked: the next one starts hidden and slides in. Kept in the
// extension's persistent storage (it outlives the disable) under this key.
const KEY = 'lockedAtDisable'

// The direction a panel on `position` leaves the screen in, and how far (its own thickness, shadow included in the
// margin the theme gives it: the panel box is taken out of sight, `visible`, as soon as it is out of the way).
const away = (panel) => {
  const side = panel.geom.position
  const sign = side == St.Side.TOP || side == St.Side.LEFT ? -1 : 1
  return sign * panel.geom.outerSize
}

export class LockHide {
  constructor(panelManager) {
    this._manager = panelManager
    this._hidden = new Map()
    this._sessionId = Main.sessionMode.connect('updated', () => this._sync())

    if (PERSISTENTSTORAGE[KEY]) {
      delete PERSISTENTSTORAGE[KEY]

      if (!Main.sessionMode.isLocked) {
        // Born after a lock: out of sight, then in, before the first frame.
        this._hide()
        this._reveal(true)
      }
    }

    this._sync()
  }

  // The shelf's last act: out of the way when the extension goes while the session is locked (the Shell shows its own bar
  // again), and the next one will slide in.
  destroy(reset) {
    Main.sessionMode.disconnect(this._sessionId)

    if (!reset && Main.sessionMode.isLocked) PERSISTENTSTORAGE[KEY] = true

    this._restore()
  }

  _sync() {
    if (Main.sessionMode.isLocked) this._hide()
    else if (this._hidden.size) this._reveal(true)
  }

  _hide() {
    for (const panel of this._manager.allPanels) {
      const box = panel.panelBox

      if (this._hidden.has(panel)) continue

      // The Shell's chrome tracking (fullscreen, overview) sets `visible` itself: the shelf stays out of sight meanwhile.
      const id = box.connect('notify::visible', () => {
        if (box.visible) box.visible = false
      })

      this._hidden.set(panel, { id, prop: panel.geom.vertical ? 'translation_x' : 'translation_y', saved: 0 })
      const entry = this._hidden.get(panel)

      entry.saved = box[entry.prop]
      box.remove_all_transitions()
      box[entry.prop] = away(panel)
      box.visible = false
    }

    Main.layoutManager._queueUpdateRegions()
  }

  // Back in place: from out of the way by the panel's thickness, over SLIDE_MS (instant when animations are off).
  _reveal(animate) {
    for (const [panel, entry] of this._hidden) {
      const box = panel.panelBox

      box.disconnect(entry.id)
      box[entry.prop] = away(panel)
      box.visible = true

      if (animate)
        box.ease({
          [entry.prop]: entry.saved,
          duration: SLIDE_MS,
          mode: Clutter.AnimationMode.EASE_OUT_QUAD,
          // Whatever stops the slide (a relayout of the panel, the extension manager), the box ends in its place.
          onStopped: () => {
            box[entry.prop] = entry.saved
            Main.layoutManager._queueUpdateRegions()
          },
        })
      else box[entry.prop] = entry.saved
    }

    this._hidden.clear()
    Main.layoutManager._queueUpdateRegions()
  }

  // The panel boxes as they were (the shelf is going away: the stock bar takes the box over).
  _restore() {
    for (const [panel, entry] of this._hidden) {
      const box = panel.panelBox

      box.disconnect(entry.id)
      box.remove_all_transitions()
      box[entry.prop] = entry.saved
      box.visible = true
    }

    this._hidden.clear()
  }
}
