#!/usr/bin/env bash
# Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
# Compiles po/*.po into DEST/locale/<lang>/LC_MESSAGES/m3e-launcher.mo (DEST defaults to this extension's folder).
set -eu
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${1:-$HERE}"
for po in "$HERE"/po/*.po; do
    [[ -e "$po" ]] || continue
    lang="$(basename "$po" .po)"
    mkdir -p "$DEST/locale/$lang/LC_MESSAGES"
    msgfmt --check -o "$DEST/locale/$lang/LC_MESSAGES/m3e-launcher.mo" "$po"
done
