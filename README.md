# m3e-shelf

A ChromeOS / Pixel style shelf for GNOME Shell 51: a full-width bar at the bottom with the launcher at the left, the apps
in the middle and the status area at the right, a launcher bubble with folders and search, a tablet hotseat, notifications
above the shelf, and spring motion from the Material 3 Expressive (M3E) desktop.

![The shelf, the launcher with a folder open, and the quick settings opening upward](docs/images/tour.gif)

It is a fork of [ZorinOS/zorin-taskbar](https://github.com/ZorinOS/zorin-taskbar) (itself a fork of
[Dash to Panel](https://github.com/home-sweet-gnome/dash-to-panel), whose first lines come from the original Zorin
Taskbar of 2016 and from [Dash to Dock](https://github.com/micheleg/dash-to-dock)). Their history is kept in this
repository; our work sits on top of Zorin Taskbar 74, merged with 74.1.

## Why

* A bottom shelf that behaves like the Chromebook one: the launcher button opens a bubble above it, the status area is one
  rounded pill, menus open upward, notifications stack above the shelf.
* It reuses what GNOME already has. The launcher is built on the Shell's own app icons, folders (`app-folders`) and search
  providers, so the overview's app grid and the launcher always show the same arrangement.
* One key switches layouts: `pixel` (your session as it is, the default) or `chromeos` (the shelf). Nothing changes until
  you flip it, and flipping back restores the stock panel.

## Install

One line, as your own user (nothing is written outside `~/.local/share/gnome-shell/extensions`):

    curl -fsSL https://raw.githubusercontent.com/maximeallanic/m3e-shelf/main/install.sh | bash

The script downloads the pinned release, checks its SHA-256 and refuses to run anything that does not match. Or take the
three zips of the [release](https://github.com/maximeallanic/m3e-shelf/releases) and run `gnome-extensions install --force`
on each. Or, from a clone: `./install.sh` (it builds first; needs `make`, `glib-compile-schemas`, `msgfmt`, `zip`, `rsync`).

GNOME Shell only finds new extensions at login, so log out and in once (Wayland), then:

    gnome-extensions enable m3e-launcher@ardoise.local m3e-layout@ardoise.local
    GSETTINGS_SCHEMA_DIR=~/.local/share/gnome-shell/extensions/m3e-layout@ardoise.local/schemas \
      gsettings set org.gnome.shell.extensions.m3e-layout layout chromeos

`./install.sh --enable` does both after you have logged back in. Go back with the same command and `pixel`.

## Uninstall

    ./uninstall.sh        (also in the release tarball)

It switches the layout back to `pixel`, disables the three extensions and removes their folders. It leaves your dconf
settings alone.

## Compatibility

* GNOME Shell 51, the version of Debian sid. Checked on 51.0 only: the two companion extensions declare `51`
  and nothing was run on 46 to 50, although the taskbar itself comes from an upstream that targets 46 to 51.
* Debian: checked in a clean `debian:sid` container (Shell 51.0, headless): the three extensions install, load and are
  ACTIVE, the layout switches to the shelf, `gnome-extensions info` answers, the uninstaller leaves nothing, and the zips
  install with `gnome-extensions install`. Ubuntu and Fedora were not tried.
* Wayland only; no X11 session was tried.
* **The look needs the M3E theme.** The extensions carry behaviour; the colours, the rounded shapes and the launcher card
  are style sheets of the M3E desktop theme ([m3e-gnome](https://github.com/maximeallanic/m3e-gnome), being brought up to
  Shell 51). The pictures above are rendered with it. Without it everything works with the Shell's stock styling: the
  shelf, the launcher grid, folders, search and the menus are all there, but plain. See
  [docs/images/without-theme.png](docs/images/without-theme.png) for exactly what that looks like on a clean Shell.
* It does not need Dash to Dock. With Dash to Dock installed, the `chromeos` layout turns it off and the `pixel` layout
  turns it back on.
* The extension UUID `zorin-taskbar@zorinos.com` is kept from upstream so the code stays mergeable. It is the same UUID as
  the stock extension of Zorin OS: do not install both in one account.

## What is in it

| Extension | What it does |
|---|---|
| `zorin-taskbar@zorinos.com` | the taskbar (fork of Zorin Taskbar): Chromium's shelf geometry, indicators that move on springs, window previews with a peek, a file held over an app icon, a stylus long press |
| `m3e-layout@ardoise.local` | the layout switch and the ChromeOS preset, the tablet hotseat and its gestures, the notification banner and status bubble, the pen menu |
| `m3e-launcher@ardoise.local` | the launcher: bubble (clamshell) or full screen (tablet), folders, search, drag and drop to arrange |

How it works, and how the pieces fit: [docs/how-it-works.md](docs/how-it-works.md).

## Build and test

    make test                       # gjs unit tests of the taskbar
    node --test m3e-layout@ardoise.local/tests/*.test.mjs m3e-launcher@ardoise.local/tests/*.mjs
    scripts/build.sh 0.1.0          # dist/: three zips and the release tarball

## Known issues

* Opening the layout switch logs a few `value "-inf" ... property 'translation-y'` criticals from the Shell on a clean
  headless Shell; the shelf still comes up and works. Not yet traced.
* The launcher and the shelf are tested at the M3E desktop's scales (100 % and 160 %); other scales and several monitors
  of different sizes have had less use.

## Credits and license

GPL-2.0-or-later, as the code it derives from. Based on Zorin Taskbar by Zorin Group, Dash to Panel by the
home-sweet-gnome contributors and Dash to Dock by micheleg; see `COPYING` and the history. The shelf geometry follows
Chromium's `ash::ShelfConfig`. ChromeOS and Chromium are trademarks of Google LLC; this project is not affiliated with
Google or with Zorin.

Part of the code was written with an AI assistant (Claude) and reviewed and tested by the maintainer.
