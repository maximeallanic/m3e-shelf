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

## Bench

`bench/run.sh [DIR]` plays Pixel -> ChromeOS -> Pixel in a nested headless Shell (post-install `bench/lib/nested.sh`:
private bus/dconf/runtime dir, dconf guard) with the installed Dash to Dock, m3e-extensions, m3e-motion (patched),
barre-etat, three real client windows, and compares the first and last Pixel states (`bench/compare.py`: structure and
pixels, clock excluded). Output: PNG captures, `layouts.json`, `round-trip.json`, `shell.log`.

## Unified bench (post-install theme-material): cells for the ChromeOS layout

The layout is covered by the project's unified bench as the bench `shelf` (`outils/m3e-banc-shelf/` of post-install,
provider `lance.sh`, matrix entries `shelf.*`). `integration/bench.diff` is the change to post-install that adds it
(`patch -p1` from `post-install/`); it does not touch anything else than the bench, its pins, tests and the matrix.

* **Pinned input**: `bench/lib/bench-pins.json` pins `SHELF_COMMIT` (full hash) of this repository (`SHELF_REPO`,
  `~/Projets/Personal/m3e-shelf`). `bench/tools/fetch-bench-inputs.sh` takes `git archive` of that commit (never the working
  tree), lays out `zorin-taskbar@zorinos.com` (src + metadata + schemas + ui) and `m3e-layout@ardoise.local`, compiles the
  schemas and keeps `integration/` of the commit (the m3e-motion panel-background patch, applied by `lance.sh` unless the
  tree already carries it). **To bench new work: commit it, put the new hash in `SHELF_COMMIT`, run
  `bash post-install/theme-material/bench/tools/fetch-bench-inputs.sh`.** Merging this branch is not enough: the bench
  tests what the pinned commit is.
* **Scenarios** (checks cells, dark and light, scale 1 gating and 1.6 survey = the real 160 % screen): `shelf`
  (position, height = configured `panel-size`, centred, no top bar, work area), `launcher`, `indicators` (running apps
  have a centred indicator under the icon, stopped ones none, apps centred and evenly spaced), `status`, `menus` (quick
  settings and calendar open upward, arrow on the bottom side, on the monitor), `round-trip` (Pixel -> ChromeOS -> Pixel:
  structure identical + Pixel captures identical, clock excluded), `switch-motion` (frames of the switch with animations
  on). Every cell also fails on a JS error, a stylesheet error or an extension exception in the Shell log.
  Captures for the eye: `<output>/providers/shelf/<scale>/<mode>/shelf-<name>.png`.
* **Add a cell** (the style, tablet and launcher work do this against the same structure):
  1. measure: a function in `m3e-banc-shelf@ardoise.local/measure.js` (raw numbers in logical px, no verdict);
  2. scenario: an entry in `scenarios.js` (`async (bench, mode) => result`; `bench.ready(mode, 'chromeos'|'pixel')`,
     `bench.switchTo`, `bench.capture`, `bench.wait/waitUntil`, `bench.animations(true)` for motion, `bench.snap()`);
  3. judge: a function in `judge.py` returning `cells.measure(key, expected, measured, ok)` items, registered in `JUDGES`;
  4. its name in `DEFAULT` of `lance.sh` (ordered: `round-trip` last) and a matrix entry in `matrix/surfaces.json`
     (`bench` `shelf`, `scenario` the name, `states` `["checks"]`, scales `[1, 1.6]`), then `python3 matrix/report.py`;
  5. a unit test in `outils/m3e-banc-shelf/tests/` on synthetic measures (no Shell needed).
* **Tie a measure to the design contract** (heights, radii, colours of the shelf) once the style defines the tokens: add
  the token to `contract/tokens/`, then an entry in `EXPECTED` of `ties.py` in the same change, e.g.
  `{"shelf": {"hauteur": "@{size.shelf.height}", "rayon": "@{shape.shelf.radius}", "fond": "@{color.surface_container}"}}`
  (grammar of `bench/lib/expect.py`; `launcher` and `status` ties read the launcher and the quick settings button), and list
  the tokens in the entry's `contract` in the matrix. A token the contract lacks is an error cell, never a skip.
  Until then the geometry is judged against the shelf's own configuration and relations (centred, left of, upward).
* **Motion**: `frames.js` `recordFrames(sample, action, bench)` samples at every painted frame until the values settle;
  the tablet/transition work builds its scenarios on it (judge the trajectory: bounded, monotonic, settled in time).
* **Run** (under the bench lock, like every nested Shell): `python3 bench/run.py --cells 'shelf.*' --scales 1 --no-compare`
  for the new cells only; `--quick --compare` plays them with the style benches (bench `shelf` is in `QUICK_BENCHES`, so
  `deliver.sh` gates on it). The `bench/run.sh` of this repository stays as a stand-alone development tool.

