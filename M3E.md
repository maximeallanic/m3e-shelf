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

## Geometry (fidelity to the ChromeOS shelf)

Numbers are Chromium's `ash::ShelfConfig` in clamshell (dense: the clamshell shelf always is), reference table and citations in
`docs/etat/rapports/2026-11-22-shelf-fidelity.md` of post-install's repository. The taskbar fork got schema keys for them
(defaults = upstream): `appicon-padding` (8; ChromeOS 6: icon 36 in a 48 button), `appicon-margin` (4: 8 between buttons),
`showapps-button-size` / `showapps-icon-size` (0 = like an app; ChromeOS launcher 36 / glyph 20), `showapps-glyph` (empty = the
icon theme's grid; `m3e-launcher-dot` = the dot inside a ring of the launcher key printed on the keyboard, the preset's value,
Chromium `ks_launcher.icon`; `m3e-launcher-everything` = the "G" of the Everything button, `campbell_hero.icon`;
`m3e-launcher-ring` = the plain ring; files in
`img/`, Chromium BSD notice in `img/LICENSE.chromium`). `presets.js` / `hotseatPreset.js` write them; each number is a token
(`component.shelf.*`) checked by lint L12 and `delivery/shelf_build.sh` (`contract/lint/shelf_preset.py`). The running
indicator is the round-capped line of ChromeOS (CILIORA, width / colour / offset from the stylesheet, `.focused` on the
foreground app's icon).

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

Modes: `bubble` (clamshell: Chromium's geometry, `metrics.js` / tokens `component.launcher.*`: 640 x 688 card (544 wide under a 1200 px work area), 8 px from the work area's left edge and from the shelf, 16 px corners, search box 48 high, 5 columns of tiles filling the width, 48 px icons, closes on a click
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
* Arranging by hand (drag and drop; the tiles are the Shell's draggable `AppIcon`): reorder, drop an app on another to make a
  folder, on a folder to fill it, drag one out of the open folder into the grid; Ctrl + arrow moves the selected tile. The data is
  the Shell's own (`app-picker-layout`, `org.gnome.desktop.app-folders`, written like appDisplay.js writes them), so the overview's
  grid and the launcher show the same arrangement. Pure logic in `layoutModel.js` and `dropTarget.js` (tests:
  `node --test m3e-launcher@ardoise.local/tests/test_layout_model.mjs m3e-launcher@ardoise.local/tests/test_drop_target.mjs`); GSettings in `layoutStore.js`; the drag in `launcherDrag.js`.
  New folders are named like the Shell names them (translated shared category, else the Shell's "Unnamed Folder").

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


## Notifications on the ChromeOS layout (`m3e-layout@ardoise.local`, chromeos-notifs)

Chromium references (`ash/system/notification_center`, `ash/system/unified`, `ash/system/tray`, revision e33b88cc0c91):

* `bannerPlacement.js`: the MessageTray's banner at the bottom end of the primary work area, above the shelf
  (`AshMessagePopupCollection::GetBaseline` / `GetPopupOriginX`); the distances and the 360 width are the theme's
  (`component.shelf.notification-*`, `15-shelf.css`); RTL mirrors it by direction (Clutter swaps START/END). The Shell shows one
  banner at a time and queues the others: no stack of three (limit). The bar-menu block (`bannerBlocked`) is ignored; the tray
  moves above an open quick settings or calendar bubble (8 above it) and above the hotseat in tablet mode (measured).
  Entry and exit motion live in m3e-motion (`mouvement/banner-placement.js`).
* `notificationStatus.js` + `notificationLogic.js`: up to 2 icons (resident or critical notifications) and a round counter
  (plus above 9) left of the clock in the status pill, a do-not-disturb icon instead of both; the count is what the notification
  list shows (sum of `source.notifications`); digits by `Intl.NumberFormat`, accessible name by `ngettext` (`po/`,
  `build-locale.sh`, domain `m3e-layout`).
* `shelfBackground.js` + `maximizedLogic.js`: `m3e-shelf-maximized` on the bar while a window is maximized or fullscreen (the
  shelf's top corners are rounded only otherwise, `ShelfWidget::UpdateBackground`).
* `appIcons.js`: `m3e-shelf-app-menu` on the boxpointer of the shelf's context menus (theme: Chromium's menu radius).

The numbers shared with the theme (`MAX_ICONS`, `MAX_COUNT`, `ICONS_MIN_DISPLAY`, `POPUP_GAP`) are checked against the tokens by
lint L12 (`contract/lint/shelf_preset.py` of post-install). Tests: `node --test m3e-layout@ardoise.local/tests/*.test.mjs`.
