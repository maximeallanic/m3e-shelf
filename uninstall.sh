#!/usr/bin/env bash
# Removes the three m3e-shelf extensions from your home. Switches the layout back to pixel first so the Shell is left
# with its stock panel. Leaves your settings (dconf) alone.
set -euo pipefail
EXT_DIR=${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions
if command -v gsettings >/dev/null && [ -f "$EXT_DIR/m3e-layout@ardoise.local/schemas/gschemas.compiled" ]; then
    GSETTINGS_SCHEMA_DIR=$EXT_DIR/m3e-layout@ardoise.local/schemas gsettings set org.gnome.shell.extensions.m3e-layout layout pixel 2>/dev/null || true
fi
if command -v gnome-extensions >/dev/null; then
    for u in m3e-layout@ardoise.local m3e-launcher@ardoise.local zorin-taskbar@zorinos.com; do
        gnome-extensions disable "$u" 2>/dev/null || true
    done
fi
for u in zorin-taskbar@zorinos.com m3e-layout@ardoise.local m3e-launcher@ardoise.local; do
    if [ -d "$EXT_DIR/$u" ]; then rm -rf -- "${EXT_DIR:?}/$u"; echo "removed $u"; fi
done
echo "Log out and in to leave nothing loaded in the running Shell."
