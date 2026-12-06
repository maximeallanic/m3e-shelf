#!/usr/bin/env bash
# Builds the three extensions of this repository into dist/:
#   dist/stage/<uuid>/            ready to copy into ~/.local/share/gnome-shell/extensions (schemas and locale compiled)
#   dist/<uuid>.shell-extension.zip   one zip per extension, for `gnome-extensions install`
#   dist/m3e-shelf-VERSION.tar.gz     the three folders plus install.sh and uninstall.sh (what the one-line install fetches)
# Usage: scripts/build.sh VERSION      (VERSION like 0.1.0)
# Needs: make, glib-compile-schemas, msgfmt (gettext), zip, rsync, tar, gzip.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
VERSION=${1:?usage: scripts/build.sh VERSION}
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "bad version '$VERSION'" >&2; exit 2; }
UUIDS=(zorin-taskbar@zorinos.com m3e-layout@ardoise.local m3e-launcher@ardoise.local)
DIST=$ROOT/dist
rm -rf -- "$DIST"
mkdir -p "$DIST/stage"

# Taskbar: the Makefile of the upstream fork builds it (schemas, locale, ui, img).
make -s -C "$ROOT" _build >/dev/null
mv "$ROOT/_build" "$DIST/stage/${UUIDS[0]}"

for u in "${UUIDS[@]:1}"; do
    dest=$DIST/stage/$u
    mkdir -p "$dest"
    rsync -a --exclude tests/ --exclude po/ --exclude build-locale.sh "$ROOT/$u/" "$dest/"
    bash "$ROOT/$u/build-locale.sh" "$dest"
    glib-compile-schemas --strict "$dest/schemas"
done
make -s -C "$ROOT" clean >/dev/null

# Sanity: each folder carries its uuid.
for u in "${UUIDS[@]}"; do
    python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]+"/metadata.json"))["uuid"]==sys.argv[2] else 1)' \
        "$DIST/stage/$u" "$u" || { echo "build: $u/metadata.json has another uuid" >&2; exit 1; }
done

# Reproducible zips (sorted names, fixed time stamps).
for u in "${UUIDS[@]}"; do
    (cd "$DIST/stage/$u" && find . -type f -print | LC_ALL=C sort | sed 's|^\./||' | \
        TZ=UTC xargs -d '\n' touch -h -d '2026-01-01 00:00:00' && \
        find . -type f -print | LC_ALL=C sort | sed 's|^\./||' | zip -X -q "$DIST/$u.shell-extension.zip" -@)
done

# Tarball for the one-line install: gzip -n and fixed owner/mtime give the same bytes for the same tree.
NAME=m3e-shelf-$VERSION
mkdir -p "$DIST/tar/$NAME"
cp -a "$DIST/stage" "$DIST/tar/$NAME/extensions"
cp "$ROOT/install.sh" "$ROOT/uninstall.sh" "$ROOT/COPYING" "$DIST/tar/$NAME/"
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime='2026-01-01 00:00:00 UTC' -C "$DIST/tar" -cf - "$NAME" | gzip -n -9 > "$DIST/$NAME.tar.gz"
rm -rf -- "$DIST/tar"
(cd "$DIST" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256")
echo "Built $DIST/$NAME.tar.gz and ${#UUIDS[@]} zips"
cat "$DIST/$NAME.tar.gz.sha256"
