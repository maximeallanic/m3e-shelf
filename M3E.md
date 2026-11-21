# m3e-shelf

Fork of [ZorinOS/zorin-taskbar](https://github.com/ZorinOS/zorin-taskbar) (GPL-2.0-or-later, itself a fork of
Dash to Panel) with the changes needed to offer the Zorin "ChromeOS" shelf as an optional layout of the M3E desktop.
Upstream history is kept; our work lives on the `m3e` branch.

## Why a zorin-taskbar fork (and not Dash to Panel + a preset)

* zorin-taskbar already declares GNOME Shell 46-51 (v74, 2026-10-08), so no port is needed, only integration.
* It has its own UUID and its own GSettings schema (`org.gnome.shell.extensions.zorin-taskbar`): it coexists with
  Dash to Dock and with a Dash to Panel install.
* Zorin's "Windows icons" preset (the public `zorin-appearance-layouts-shell-core`) targets this schema; the ChromeOS
  preset is a Pro layout that is not published, so it is rebuilt here (`m3e-layout@ardoise.local/presets.js`).
* Zorin Menu (launcher) only supports GNOME 46-48 and is not used: without `m3e-launcher` the show-apps button of the
  taskbar opens the Shell app grid (overview on its app page, via `Main.overview.show(APP_GRID)`), which is what the M3E
  desktop uses for Super. With `m3e-launcher@ardoise.local` enabled the button opens the launcher instead (see below).

## Layout

* `src/`, `ui/`, `schemas/`, `po/`: the taskbar (upstream, minimal edits, headers kept).
* `m3e-layout@ardoise.local/`: layout switch (key `layout` = `pixel` | `chromeos`) and the ChromeOS preset.
* `bench/`: nested-Shell bench (`bench/run.sh`), driven through post-install's `bench/lib/nested.sh`.

## Choosing the layout

One key: `org.gnome.shell.extensions.m3e-layout layout` = `pixel` (default) | `chromeos`.

    gsettings set org.gnome.shell.extensions.m3e-layout layout chromeos   # shelf
    gsettings set org.gnome.shell.extensions.m3e-layout layout pixel      # top bar + Dash to Dock

`m3e-layout` writes the ChromeOS preset into the taskbar's own schema, then goes through the extension manager:
`chromeos` = disable Dash to Dock, enable Zorin Taskbar; `pixel` = the reverse. The state therefore survives a session
restart in `enabled-extensions` and every extension runs its own `disable()`. With the default key nothing changes:
Dash to Dock stays the dock and Zorin Taskbar stays disabled. The preset is `m3e-layout@ardoise.local/presets.js`.

## What was changed in the taskbar

* `src/panel.js`: `disable()` also removes the position class (`zorintaskbarBottom`...) it added to the stock panel; before,
  the class outlived the extension on `Main.panel` (found by the round-trip bench).

## Integration patches for post-install (not applied here)

* `integration/m3e-motion-panel-background.patch` (`composants/panel-background.js` of m3e-motion): the bar background layer
  is bound to `Layout.panelBox`; Zorin Taskbar moves `panelBox` into its own container, which made `place()` throw
  (`box.get_parent() is null`) and left a 48 px dark strip at the top of the screen. The patch makes the layer follow
  `panelBox` to its new parent and guards the detached state and the re-entrancy of `remove_child`.

* `integration/tablet-mode-transition-shelf.patch` (`transition.js` of tablet-mode): on the ChromeOS layout the top bar's
  FLIP and capture clip are skipped (the bar is at the bottom; its morph is the hotseat's, `docs/tablette.md`).
* `integration/ombres-detached-panelbox.patch` (`ombres/extension.js`): `_place()` threw while the shelf moves panelBox.

## Tablet mode (hotseat)

`m3e-layout` turns the shelf into the ChromeOS hotseat while tablet mode is on, morphs it with M3E springs and plays the
layout switch under m3e-motion's screen hold: see `docs/tablette.md`. `m3e-layout@ardoise.local/m3e/` is generated
(`make m3e-layout-motion`), not versioned.

## Bench

`bench/run.sh [DIR]` plays Pixel -> ChromeOS -> Pixel in a nested headless Shell (post-install `bench/lib/nested.sh`:
private bus/dconf/runtime dir, dconf guard) with the installed Dash to Dock, m3e-extensions, m3e-motion (patched),
barre-etat, three real client windows, and compares the first and last Pixel states (`bench/compare.py`: structure and
pixels, clock excluded). Output: PNG captures, `layouts.json`, `round-trip.json`, `shell.log`.

## Launcher (`m3e-launcher@ardoise.local`)

ChromeOS-style app launcher, an extension of its own so the taskbar keeps one hook (`src/m3eLauncher.js`, `taskbar.js`
`_onShowAppsButtonToggled`: with the extension enabled and the overview hidden the show-apps button opens/closes the
launcher and mirrors its state; otherwise the stock grid). Nothing of the Shell is duplicated: tiles are the Shell's
`AppDisplay.AppIcon` (menu, running dot), folders and their order come from `org.gnome.desktop.app-folders` and
`app-picker-layout` (the 5 folders of install-app-folders.sh, hidden launchers already filtered by the app system),
search is the Shell's `SearchResultsView` (apps, GNOME and remote providers; providers that extensions register with the
overview's search controller, Google Hub's, are mirrored by proxies, see `searchBridge.js`), motion is the m3e-extensions
spring engine (loaded from that extension, plain easing without it; reduced motion honoured by the engine).
Launches go through `Shell.App.activate_full(-1, event time)`, which builds the launch context itself
(`shell_global_create_app_launch_context`, what `global.create_app_launch_context` wraps), so the window takes the focus.

Modes: `bubble` (clamshell: card above the launcher button, bottom-left, 5 columns, 48 px icons, closes on a click
outside, Escape, a launch, another window taking the focus, the overview opening) and `fullscreen` (tablet: covers the
work area, 64 px icons, up to 8 columns).

### Launcher API (for the tablet agent and the rest of the shell)

```js
const ext = Main.extensionManager.lookup('m3e-launcher@ardoise.local');
const launcher = ext?.state === 1 /* ACTIVE */ ? ext.stateObj.launcher : null;   // same object as ext.stateObj.open() etc.
launcher.open({fullscreen, source, monitor, modal});  // all optional
launcher.close();  launcher.toggle(options);
launcher.isOpen;                // true while opening or open
launcher.mode;                  // 'bubble' | 'fullscreen' (mode of the last open)
launcher.fullscreenByDefault = true;   // tablet mode: open() and the Super key then open full screen
launcher.registerAnchor(actor); // the launcher button (bubble origin, Super key placement); the taskbar does it
launcher.superKey();            // true when the launcher took the key (ChromeOS layout = Zorin Taskbar active)
launcher.connect('open-state-changed', (_l, open) => ...);
```

* `fullscreen`: default `fullscreenByDefault`; `source`: actor the bubble grows from (default: the anchor); `monitor`: index
  (default: the source's, else primary); `modal: false` leaves pointer and keyboard to the rest of the shell (no grab: the
  hotseat stays tappable, but the field then only gets keys if something gave it the focus).
* Tablet mode needs nothing from the tablet branch: the launcher follows the `m3e-tablet` class that its hotseat puts on
  `Main.layoutManager.uiGroup` (`fullscreenByDefault` is set from it, and an open launcher whose mode no longer fits is
  closed). Setting `fullscreenByDefault` by hand is still possible. While open in modal mode a tap outside the work area (the hotseat) closes the launcher.
* Super key: `super-grille` asks `launcher.superKey()` first (patch `integration/launcher-post-install.patch`); in the Pixel
  layout it returns false and Super still opens the Shell grid.
* GSettings `org.gnome.shell.extensions.m3e-launcher`: `show-recent` (most used apps row), `super-key`.
* Strings: gettext domain `m3e-launcher` (`m3e-launcher@ardoise.local/po`, `build-locale.sh`); the search hint is the
  Shell's own translation.

Theme: `integration/post-install-new/theme-material/shell/src-extensions/65-launcher.css` (new fragment, token based; the
bench reads it from there). `integration/launcher-post-install.patch` (`patch -p1` from post-install) adds the fragment to
theme-material, its lint budget entry (12 `visual:` declarations) and the super-grille change; then run contract/build.py and
material-sync. Without the fragment the launcher still works, unstyled (stock colours).

Bench: `bench/run-launcher.sh [DIR]` (scenario `launcher`: click, keyboard, search + launch, folder, light/dark, full
screen, 15 open cycles, frames) builds a private copy of theme-material with the fragment, renders it with the live
palette and plays everything in a nested Shell.

Accessibility: the search field keeps the key focus. The selected tile carries the ATK SELECTED state and receives the ATK
focus event (the field loses it), so a screen reader announces it; verified in the AT-SPI tree of the nested Shell
(`bench/atspi_dump.py`: tile role button state `selected`, field role text state `focused`). `bench/prepare-a11y.sh` turns
accessibility on for the private bus and starts at-spi2-registryd there (nothing else does in a nested session). ATK's
`active-descendant-changed` signal (the ARIA way) cannot be emitted from GJS (pointer argument), hence the focus event.
Not tested with Orca itself.

Search results view: the launcher sets the horizontal scroll policy of the Shell's results scroll view to NEVER, found by
type through the public child list (`tree.js`, `tests/test_tree.mjs`); without it a one-tile-wide view shows no result.

Taskbar: the Escape override of `SearchController._onStageKeyPress` (grid opened from the show-apps button) now uses the
Shell 51 signature (no argument, key read from `_stageKeyController`); checked with the launcher disabled: the grid opens
from the button, Escape closes it, the override is installed while it is open and removed after, no error in the log.
