#!/usr/bin/env bash
# Runs every tests/*.test.js with gjs. The tests that load Mutter's real Clutter (contextMenuGestures, penLongPress)
# need its private typelib and libraries, which live in a versioned folder outside the default search paths; the
# others need nothing and ignore these variables. Exit 0 only if every test passed.
#   tests/run.sh [test-file...]
set -u
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
mutter=$(compgen -G '/usr/lib/*/mutter-*' | sort -V | tail -n 1)
if [[ -n "$mutter" ]]; then
    export GI_TYPELIB_PATH="$mutter${GI_TYPELIB_PATH:+:$GI_TYPELIB_PATH}"
    export LD_LIBRARY_PATH="$mutter${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
tests=("$@")
[[ ${#tests[@]} -gt 0 ]] || tests=("$here"/*.test.js)
status=0
for t in "${tests[@]}"; do
    if out=$(gjs -m "$t" 2>&1); then echo "PASS  $(basename "$t")"; else echo "FAIL  $(basename "$t")"; echo "$out"; status=1; fi
done
exit "$status"
