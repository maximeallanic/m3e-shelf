# Tablet mode on the ChromeOS layout (hotseat) and the animated layout switch

Code: `m3e-layout@ardoise.local/` (`hotseat*.js`, `flipLogic.js`, `screenHold.js`, `settle.js`, `motion.js`).
Bench: `bench/run-tablet.sh` (nested Shell, scenario `tablet`), captures in `docs/captures/tablette/`.

## What it does

* **Hotseat.** While tablet mode is on (the `m3e-tablet` class tablet-mode puts on `uiGroup`) and the shelf runs, the
  shelf's own settings are rewritten (`hotseatPreset.js`) and put back on leaving (snapshot in the key
  `hotseat-saved`, so a crash or a session restart inside tablet mode restores them at next start):
  taller shelf (56 instead of 48: Chromium hotseat, buttons 56 with 44 icons), icons grow with it, the launcher button leaves (the home gesture replaces it), the
  status area stays at the right. `intellihide` hides it over an app (windows are always maximized in tablet mode) and
  shows it on the home screen (overview). `uiGroup` carries `m3e-hotseat` while it is on: hook for the style sheet
  (transparent background on the home screen).
* **Gestures** (`hotseatGestures.js`), on TouchUp's navigation bar, the recogniser the desktop tablet mode already uses:
  hotseat hidden, the first stretch of a swipe up from the bottom edge (one hotseat height) pulls it up under the finger
  (spring `FastSpatial`); a longer swipe goes on to the overview/app grid (TouchUp's navigation, unchanged), which shows
  the hotseat; a short swipe that ends reveals it and holds it 4 s; shown, a swipe goes straight to the overview.
  TouchUp's bar stops reserving space and sits below the shelf; its pill is the handle of a hidden hotseat.
  Same shape as TouchUp's own Dash to Dock integration.
* **Morph shelf <-> hotseat** (`hotseatMorph.js`): FLIP with M3E springs (`DefaultSpatial`): panelBox slides up by the extra
  height (the background, blur and shadow layers follow its translation), each icon / status button moves and scales
  from its old rect (icons are matched by app: the taskbar rebuilds them when the size changes), the launcher button is a
  clone that shrinks and fades, a hotseat that gives way to the shelf slides in. Transforms only, no relayout per
  frame. Under tablet-mode's screen hold the capture of m3e-motion is clipped above the shelf's band, so the live shelf is
  what animates. Animations off or reduced motion: m3e's `animer` sets the targets at once.
* **Reveal** (`hotseatReveal.js`): the shelf's intellihide hid/revealed panelBox with a Clutter ease; while the layout
  runs it is an M3E spring (`DefaultSpatial`), which a finger can take over.
* **Layout switch** (`extension.js`, `screenHold.js`): pixel <-> chromeos is applied under m3e-motion's screen hold: one
  capture of the old layout fades over the new one, released once the new layout is up and 3 frames are painted.

## Conflicts resolved

* TouchUp's navigation bar and the shelf are both at the bottom: bar without reserved space, below the shelf in z-order;
  the recogniser listens on the stage so every swipe in the bottom band still reaches it.
* tablet-mode's switch animates `Main.panel.scale_y` from the top and clips the capture from the top: wrong for a shelf at
  the bottom. `integration/tablet-mode-transition-shelf.patch`: when `m3e-layout` marks `uiGroup` with
  `m3e-layout-chromeos`, tablet-mode keeps the hold, the apply and the release but skips the top bar's FLIP and clip.
* The shelf layers (m3e-motion panel background, blur, ombres) follow panelBox's translation: the morph is a translation
  of panelBox, so they need no change.

## Running the bench

    bench/run-tablet.sh [OUTPUT_DIR]

Needs the installed extensions (read only) and post-install's repository. Wraps the nested run in
`flock ~/.cache/claude-scratch/bench.lock`.

## Measurements (nested Shell, 1920x1080, software rendering, no vsync)

`docs/captures/tablette/tablet.json`; run 2026-11-20 (third run, after the struts fix). Frame cost = update + paint on the CPU side; the nested Shell has no
vsync, so the "dropped" count (intervals longer than 1.5 x 16.7 ms) measures the host's load and software rendering, not
a 60 Hz display: only the cost columns carry over to the real machine.

| transition | frames | cost p50 | p95 | max | longest gap | "dropped" |
|---|---|---|---|---|---|---|
| layout pixel -> chromeos | 19 | 2.97 ms | 8.03 ms | 8.03 ms | 126 ms | 15 |
| layout chromeos -> pixel | 33 | 0.73 ms | 4.01 ms | 7.37 ms | 192 ms | 18 |
| tablet mode on (shelf -> hotseat) | 56 | 1.13 ms | 16.03 ms | 34.16 ms | 145 ms | 21 |
| tablet mode off (hotseat -> shelf) | 56 | 1.37 ms | 5.15 ms | 13.60 ms | 139 ms | 9 |

Checks in the same file: no leftover transform/opacity on the shelf's elements after on, after off, with animations off,
and at the end; the work area back to 1032 px high after the hotseat leaves (the layout manager's struts are asked again once the slide is at rest); the shelf's keys (`panel-sizes`, `intellihide`, `panel-element-positions`) identical before, after off and
at the end; swipe from the bottom edge (touchscreen) pulls the hidden hotseat up under the finger (translation 56 -> 1 px
during the drag), a short swipe reveals and holds it then it hides again, a long swipe opens the overview with the
hotseat shown. Max cost 34 ms on tablet on is the frame that builds the new layout (taskbar relayout + stylesheet
change under the capture): to be looked at on the device.

Captures: `tablet-{on,off}-{1-start,2-mid,3-end}.png`, `layout-{pixel-to-chromeos,chromeos-to-pixel}-{1-start,2-mid,3-end}.png`
(motion clock slowed x5), `gesture-home.png`, contact sheets `sheet-tablet.png` (bottom 280 px) and `sheet-layout.png`.

Known noise in `shell.log`: Ombres' `_place` throws while Zorin Taskbar moves panelBox (`integration/ombres-detached-panelbox.patch`
fixes it), and the bench has no `m3e-gtk*-tablet-active.css` for tablet-mode's GTK sheets (bench set-up, not this work).
