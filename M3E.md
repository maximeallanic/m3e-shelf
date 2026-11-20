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
