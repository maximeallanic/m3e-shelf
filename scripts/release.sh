#!/usr/bin/env bash
# Release helper. It never pushes or tags anything: it checks, builds, verifies and prints the commands to run.
#
#   scripts/release.sh check VERSION   the tree is ready to tag VERSION (format, clean tree)
#   scripts/release.sh build VERSION   after `git tag vVERSION`: dist/ (tarball, SHA-256, three zips) built from the tag
#   scripts/release.sh pin VERSION     after the upload: downloads the published tarball, checks it is byte-identical to
#                                      dist/, then pins it in install.sh (the one-line install works from that commit on)
#   scripts/release.sh lint            install.sh's pin is empty or well formed
#
# VERSION looks like 0.1.0 or 0.2.0-rc1, without the leading v.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
NAME=m3e-shelf
REPO=maximeallanic/$NAME
die() { echo "error: $*" >&2; exit 1; }
usage() { sed -n '2,/^# VERSION/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }
pinned() { sed -n "s/^$1=\"\\(.*\\)\"\$/\\1/p" "$ROOT/install.sh"; }

lint() {
    local version sha
    version=$(pinned RELEASE_VERSION); sha=$(pinned RELEASE_SHA256)
    [ "$(grep -c '^RELEASE_VERSION=' "$ROOT/install.sh")" = 1 ] || die "install.sh must have one RELEASE_VERSION line"
    [ "$(grep -c '^RELEASE_SHA256=' "$ROOT/install.sh")" = 1 ] || die "install.sh must have one RELEASE_SHA256 line"
    if [ -z "$version" ] && [ -z "$sha" ]; then echo "install.sh: no release pinned yet"; return 0; fi
    [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || die "install.sh: bad RELEASE_VERSION '$version'"
    [[ $sha =~ ^[0-9a-f]{64}$ ]] || die "install.sh: RELEASE_SHA256 is not 64 lowercase hex digits"
    echo "install.sh pins $version ($sha)"
}

check() {
    [ -z "$(git -C "$ROOT" status --porcelain)" ] || die "the working tree is not clean"
    lint >/dev/null
}

build() {
    local version=$1 work
    check
    git -C "$ROOT" rev-parse -q --verify "refs/tags/v$version" >/dev/null || die "tag v$version does not exist: git tag -a v$version -m v$version"
    # Build from the tag in a scratch copy, never from the working tree.
    work=$(mktemp -d "${TMPDIR:-$HOME/.cache}/m3e-shelf-release.XXXXXX")
    git -C "$ROOT" archive "v$version" | tar -x -C "$work"
    "$work/scripts/build.sh" "$version" >/dev/null
    rm -rf -- "$ROOT/dist"; mv "$work/dist" "$ROOT/dist"; rm -rf -- "$work"
    echo "Built $ROOT/dist"; cat "$ROOT/dist/$NAME-$version.tar.gz.sha256"
    echo
    echo "Next, yourself:"
    echo "  git push origin v$version"
    echo "  gh release create v$version dist/$NAME-$version.tar.gz dist/$NAME-$version.tar.gz.sha256 dist/*.shell-extension.zip --repo $REPO --verify-tag --title v$version --notes-file <notes>"
    echo "  scripts/release.sh pin $version"
}

pin() {
    local version=$1 out local_sha remote_sha tmp
    out=$ROOT/dist/$NAME-$version.tar.gz
    [ -f "$out" ] || die "$out not found: run scripts/release.sh build $version first"
    local_sha=$(sha256sum "$out" | cut -d' ' -f1)
    tmp=$(mktemp)
    curl -fsSL -o "$tmp" "https://github.com/$REPO/releases/download/v$version/$NAME-$version.tar.gz" || { rm -f -- "$tmp"; die "the release asset is not downloadable yet"; }
    remote_sha=$(sha256sum "$tmp" | cut -d' ' -f1); rm -f -- "$tmp"
    [ "$remote_sha" = "$local_sha" ] || die "the published tarball ($remote_sha) differs from dist/ ($local_sha)"
    sed -i "s/^RELEASE_VERSION=\".*\"\$/RELEASE_VERSION=\"$version\"/; s/^RELEASE_SHA256=\".*\"\$/RELEASE_SHA256=\"$local_sha\"/" "$ROOT/install.sh"
    lint
    echo "Next, yourself: git commit -am 'Pin v$version in install.sh' && git push"
}

[ $# -ge 1 ] || { usage; exit 1; }
case "$1" in -h | --help) usage; exit 0 ;; lint) lint; exit 0 ;; esac
[ $# -eq 2 ] || die "usage: scripts/release.sh check|build|pin VERSION"
[[ $2 =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || die "bad version '$2'"
case "$1" in check) check; echo "ready to tag v$2" ;; build) build "$2" ;; pin) pin "$2" ;; *) die "unknown command: $1" ;; esac
