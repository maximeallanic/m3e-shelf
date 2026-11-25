/*
 * M3E motion hook (m3e-shelf): the springs of m3e-layout@ardoise.local (its m3e/ base: animer, virtual properties,
 * reduced-motion handling) for what the taskbar draws itself, such as the running indicator. When that extension is not
 * enabled there is no engine: the caller changes at once (stock behaviour).
 */
import * as Main from 'resource:///org/gnome/shell/ui/main.js'

const UUID = 'm3e-layout@ardoise.local'
const ENABLED = 1 // ExtensionState.ACTIVE

// The motion API of the layout extension (see its `motion` getter), or null.
export function getMotion() {
  const ext = Main.extensionManager.lookup(UUID)
  return ext?.state === ENABLED ? (ext.stateObj?.motion ?? null) : null
}
