# How m3e-shelf works

Three extensions, one repository.

| Folder | UUID | What it is |
|---|---|---|
| `src/`, `ui/`, `schemas/`, `po/` | `zorin-taskbar@zorinos.com` | the taskbar: a fork of [ZorinOS/zorin-taskbar](https://github.com/ZorinOS/zorin-taskbar) (itself a fork of Dash to Panel), merged with upstream 74.1 |
| `m3e-layout@ardoise.local/` | `m3e-layout@ardoise.local` | the layout switch (`pixel` or `chromeos`), the ChromeOS preset for the taskbar, the tablet hotseat, the notification banner and status bubble, the pen menu |
| `m3e-launcher@ardoise.local/` | `m3e-launcher@ardoise.local` | the app launcher: a bubble above the shelf (clamshell) or a full-screen grid (tablet) |

The UUID `zorin-taskbar@zorinos.com` is kept from upstream so that the schema and the code stay mergeable. It is
therefore the same UUID as the stock extension of Zorin OS: do not install both in one account.

## Layout switch

One key: `org.gnome.shell.extensions.m3e-layout layout`, `pixel` (default) or `chromeos`.

* `chromeos`: m3e-layout writes its preset into the taskbar's schema, disables Dash to Dock if it is enabled and enables the
  taskbar. The state is the user's `enabled-extensions`, so it survives a session restart, and every extension runs its own
  `disable()`.
* `pixel`: the reverse. With the default key nothing changes in the session.

## Launcher

The launcher reuses the Shell's own app system: tiles are the Shell's `AppIcon`, folders and their order come from
`org.gnome.desktop.app-folders` and `app-picker-layout`, search is the Shell's `SearchResultsView` (apps, GNOME search
providers, providers that extensions register). Drag and drop writes the same keys as the overview's grid, so both show the
same arrangement. Launches go through `Shell.App.activate_full`, so the new window takes the focus.

With `m3e-launcher` enabled the taskbar's launcher button and the Super key open the launcher; without it they open the
Shell's app grid.

## Motion

`m3e-layout@ardoise.local/m3e/` is a copy of the M3E motion engine (spring families, reduced-motion handling, the contract's
motion tokens). Everything that moves on the shelf goes through it. Reduced motion (Settings, Accessibility) is honoured.
The folder is not edited by hand here: it is synced from the M3E desktop's sources (`js/m3e` of
[m3e-gnome-extensions](https://github.com/maximeallanic/m3e-gnome-extensions)).

## What comes from the M3E theme, not from this repository

The colours and shapes of the shelf, of the launcher and of the status bubble are style sheets of the M3E theme
(m3e-gnome). This repository carries the behaviour; see the README for what it looks like without the theme.

## Tests

`make test` runs the gjs unit tests of the taskbar. The two companion extensions carry Node tests for their pure logic:
`node --test m3e-layout@ardoise.local/tests/*.test.mjs m3e-launcher@ardoise.local/tests/*.test.mjs`.

## Building and releasing

`scripts/build.sh VERSION` builds `dist/`: one folder per extension (schemas and locale compiled), one zip each
(`gnome-extensions install`), and `m3e-shelf-VERSION.tar.gz` (what the one-line install downloads).
`scripts/release.sh` checks, builds from a tag, and pins the tarball's SHA-256 in `install.sh`.

## Syncing with the M3E desktop

This repository is published from the maintainer's private tree. `m3e-layout@ardoise.local/m3e/` and the extension
sources are copied over from it; nothing else here should be edited in a way that cannot be merged back. Upstream
(`ZorinOS/zorin-taskbar`) is merged with `git fetch https://github.com/ZorinOS/zorin-taskbar.git --tags && git merge <tag>`.
