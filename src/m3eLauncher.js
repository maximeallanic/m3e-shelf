/*
 * M3E launcher hook (m3e-shelf): the show-apps button of the shelf opens m3e-launcher@ardoise.local when that
 * extension is enabled, and the Shell app grid otherwise (stock behaviour, unchanged).
 */
import * as Main from 'resource:///org/gnome/shell/ui/main.js'

const UUID = 'm3e-launcher@ardoise.local'
const ENABLED = 1 // ExtensionState.ACTIVE

// The running Launcher (see m3e-launcher@ardoise.local/extension.js for its API), or null.
export function getLauncher() {
  const ext = Main.extensionManager.lookup(UUID)
  return ext?.state === ENABLED ? (ext.stateObj?.launcher ?? null) : null
}
