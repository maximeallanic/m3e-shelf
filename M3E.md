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
* Zorin Menu (launcher) only supports GNOME 46-48 and is not needed: the show-apps button of the taskbar opens the
  Shell app grid, which is what the M3E desktop already uses for Super.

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
