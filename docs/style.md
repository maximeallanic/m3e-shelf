# M3E style of the ChromeOS shelf

Scope: stylesheet and theming of the shelf (the `chromeos` layout of `m3e-layout`). Sources live in the theme
(`post-install/theme-material`), delivered as `integration/post-install-shelf.patch`; this repository only carries the
two hooks the sheet needs in the taskbar code.

## Decision: full-width shelf, not a floating pill

* ChromeOS (2025-2026, clamshell): the shelf is a full-width bar glued to the bottom edge, 48 dp high, translucent over
  the wallpaper, launcher button at the left, app buttons centred (40 dp round buttons, 32 dp icons), a 4 dp dot under a
  running application and a short pill under the foreground one, the status area at the right as one rounded tonal pill
  (tray icons, battery, clock), its menus (quick settings, calendar) opening upward. In tablet mode the shelf becomes
  the hotseat (floating, rounded): that is the business of the tablet agent, not of this sheet.
* Our dock (Pixel layout) is the floating pill (surface_container 85 %, full radius, 16 px margin, shadow). Reusing it
  for the ChromeOS layout would make the two layouts look the same; the point of the layout is the full-width shelf.
  So the shelf follows ChromeOS (full width, flush) with our tokens: the panels' material (`surface.bar` at
  `material.bar.floor`, blurred), no shadow, no radius.
* Density: dp are kept as logical pixels (the desktop's 160 % scale does the conversion), like the rest of the theme.

## Tokens

`contract/tokens/shelf.json` (group `component.shelf`): `height` 48, `item` 40, `item-padding` 4, `item-gap` 4,
`status-gap` 2, `status-inner-radius` 6, `status-margin` 8. Reused: `component.dock-indicator.*` (dot 4, pill 16),
`state.layer.*`, `shape.corner.*`, `surface.menu`, `elevation.level2`.

## Pieces

| Part | Rule |
|---|---|
| Shelf | the panels' material; background layer of m3e-motion and blur of m3e-extensions follow `panelBox` (diff of `panelBlur.js`) |
| Launcher | round tonal button (`secondary_container`, icon `on_secondary_container`), state layers as inner shadows |
| App buttons | transparent 40 round buttons, hover / focus / pressed layers `on_surface` 8 / 10 / 10 % |
| Indicators | Cairo, from the CSS node `.app-well-app-running-dot`: height 4, `width` 16 caps the foreground pill (`dot-style-focused` CILIORA), dots for the others; primary |
| Status area | quick settings and clock = two buttons soldered into one `surface_container_highest` pill (classes `m3e-shelf-status-start/end`), selected = primary |
| Previews, tooltip, menus | `#preview-menu` = menu surface (it carries `.dash-label` in the taskbar code, which made it a tooltip), tooltip and menus keep the theme's rules |

## Hooks in the taskbar code (minimal)

* `src/panel.js`: adds / removes `m3e-shelf-status-start` (quick settings) and `m3e-shelf-status-end` (clock).
* `src/appIcons.js`: the running dot's CSS `height` / `width` drive the indicator (thickness; width of a single window's
  pill, centred) instead of the constant `DOT_SIZE`.
* `m3e-layout@ardoise.local/presets.js`: `dot-style-focused` = `CILIORA` (pill under the foreground application).

## Reproducing the captures

`bench/style.sh` (nested Shell at 160 %, 2256x1504, one hold of the shared bench lock, dark and light in the same
Shell). `M3E_THEME_MATERIAL` must point at a theme-material checkout with the integration patch applied and
`contract/build.py` run. Captures are in `docs/captures/style/`.
