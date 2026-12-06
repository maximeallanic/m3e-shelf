#!/usr/bin/env bash
# m3e-shelf installer: a ChromeOS/Pixel-style shelf for GNOME Shell 51 (taskbar, layout switch, launcher).
# Run it as yourself; it writes only under ~/.local/share/gnome-shell/extensions and never needs root.
#
#   curl -fsSL https://raw.githubusercontent.com/maximeallanic/m3e-shelf/main/install.sh | bash
#   ./install.sh [options]          (from a clone: it builds first; from an extracted release: it copies)
#
# Options:
#   --enable        also enable m3e-layout and m3e-launcher and switch the layout to the shelf (log out and in once)
#   --no-build      from a clone, do not build (use an existing dist/stage)
#   --uninstall     remove the three extensions (same as uninstall.sh)
#   --version, -h, --help
#
# Under `curl | bash`, pass options with: curl ... | bash -s -- --enable
set -euo pipefail

# Release this script installs when run through a pipe. Written by scripts/release.sh pin, never by hand.
RELEASE_VERSION="0.1.0"
RELEASE_SHA256="60d727b8a3a535790b7e9b171dfcefd955f3e0e74427f427ac1ac187f078b72b"

UUIDS=(zorin-taskbar@zorinos.com m3e-layout@ardoise.local m3e-launcher@ardoise.local)
die() { echo "error: $*" >&2; exit 1; }

bootstrap() {
    local base=${M3E_SHELF_RELEASE_BASE_URL:-https://github.com/maximeallanic/m3e-shelf/releases/download}
    local file work status
    if [ -z "$RELEASE_VERSION" ] || [ -z "$RELEASE_SHA256" ]; then
        cat >&2 <<'MSG'
error: no release of m3e-shelf is pinned in this script, so there is nothing to download.
Install from a clone instead:
    git clone https://github.com/maximeallanic/m3e-shelf.git
    cd m3e-shelf && ./install.sh
MSG
        exit 1
    fi
    for cmd in curl tar sha256sum; do
        command -v "$cmd" >/dev/null || die "$cmd is required to download the release"
    done
    file="m3e-shelf-$RELEASE_VERSION.tar.gz"
    work=$(mktemp -d)
    echo "Downloading m3e-shelf $RELEASE_VERSION..."
    curl -fsSL --proto '=https,file' -o "$work/$file" "$base/v$RELEASE_VERSION/$file" ||
        { rm -rf -- "$work"; die "could not download $base/v$RELEASE_VERSION/$file"; }
    if ! echo "$RELEASE_SHA256  $work/$file" | sha256sum -c --quiet - >/dev/null 2>&1; then
        rm -rf -- "$work"
        die "the downloaded release does not match its pinned SHA-256: refusing to run it"
    fi
    tar -xzf "$work/$file" -C "$work"
    status=0
    bash "$work/m3e-shelf-$RELEASE_VERSION/install.sh" "$@" || status=$?
    rm -rf -- "$work"
    exit "$status"
}

# Run through a pipe (no file next to us): fetch the pinned release and hand over.
SELF=${BASH_SOURCE[0]:-}
if [ -z "$SELF" ] || [ ! -f "$SELF" ]; then bootstrap "$@"; fi
HERE=$(cd "$(dirname "$SELF")" && pwd)

ENABLE=0 BUILD=1 UNINSTALL=0
while (($#)); do
    case "$1" in
        --enable) ENABLE=1 ;;
        --no-build) BUILD=0 ;;
        --uninstall) UNINSTALL=1 ;;
        --version) echo "m3e-shelf installer ${RELEASE_VERSION:-from a clone}"; exit 0 ;;
        -h | --help) sed -n '2,/^# Under/p' "$SELF" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) die "unknown option: $1 (see --help)" ;;
    esac
    shift
done
[ "$(id -u)" -ne 0 ] || die "run it as your own user, not as root: the extensions live in your home"
EXT_DIR=${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions

if ((UNINSTALL)); then exec bash "$HERE/uninstall.sh"; fi

if [ -d "$HERE/extensions" ]; then
    SRC=$HERE/extensions                       # extracted release
else
    SRC=$HERE/dist/stage                       # clone
    if ((BUILD)) || [ ! -d "$SRC" ]; then
        [ -x "$HERE/scripts/build.sh" ] || die "no build script next to install.sh"
        "$HERE/scripts/build.sh" "${M3E_SHELF_BUILD_VERSION:-0.0.0-dev}" >/dev/null
    fi
fi
for u in "${UUIDS[@]}"; do [ -f "$SRC/$u/metadata.json" ] || die "$SRC/$u is missing"; done

mkdir -p "$EXT_DIR"
for u in "${UUIDS[@]}"; do
    rm -rf -- "${EXT_DIR:?}/$u"
    cp -a "$SRC/$u" "$EXT_DIR/$u"
    echo "installed $u"
done

if ((ENABLE)); then
    command -v gnome-extensions >/dev/null || die "gnome-extensions is not installed (package gnome-shell-extension-prefs or gnome-shell)"
    gnome-extensions enable m3e-launcher@ardoise.local || echo "note: the Shell does not know the extensions yet: log out and in, then re-run with --enable" >&2
    gnome-extensions enable m3e-layout@ardoise.local || true
    GSETTINGS_SCHEMA_DIR=$EXT_DIR/m3e-layout@ardoise.local/schemas gsettings set org.gnome.shell.extensions.m3e-layout layout chromeos ||
        echo "note: could not set the layout; see the README (Use) for the command" >&2
fi

cat <<MSG

m3e-shelf is installed in $EXT_DIR.
GNOME Shell only finds new extensions at login: log out and in (Wayland), then
    gnome-extensions enable m3e-launcher@ardoise.local m3e-layout@ardoise.local
    GSETTINGS_SCHEMA_DIR=$EXT_DIR/m3e-layout@ardoise.local/schemas gsettings set org.gnome.shell.extensions.m3e-layout layout chromeos
(or re-run this installer with --enable after logging in again).
MSG
