#!/usr/bin/env bash
# Counts the Clutter "needs an allocation" warnings the nested Shell logs while the shelf is disabled by a lock and re-enabled by
# the unlock, with two monitors replugged meanwhile (bench scenario shelf-replug-locked of the Linux project's shelf bench).
# The warning appeared on about one run in two before the fix (48 lines per bad run); the expected count is 0 on every run.
# Usage: replug-alloc-warnings.sh THEME_MATERIAL_DIR [RUNS=6] [OUT_DIR]
#   THEME_MATERIAL_DIR  post-install/theme-material of the Linux project, whose bench/lib/bench-pins.json pins the
#                       SHELF_COMMIT under test (fetch-bench-inputs.sh must have fetched it: M3E_BENCH_INPUTS_ROOT is honoured).
# Exit 0: every run logged 0 warnings; 1: at least one run logged some, or a run produced no Shell log.
set -u
TM="${1:?post-install/theme-material directory}"
RUNS="${2:-6}"
OUT="${3:-$HOME/.cache/claude-scratch/shelf-replug-alloc}"
bad=0
mkdir -p "$OUT" || exit 1
for i in $(seq 1 "$RUNS"); do
    run="$OUT/run$i"
    rm -rf -- "$run"
    bash "$TM/outils/m3e-banc-shelf/lance.sh" --sortie "$run" --scenarios shelf-replug-locked --modes dark --scale 1 >"$OUT/run$i.txt" 2>&1
    log="$run/imbrique-multi/shell.log"
    if [[ ! -s "$log" ]]; then echo "run $i: no Shell log (bench output: $OUT/run$i.txt)"; bad=1; continue; fi
    n="$(grep -c "needs an allocation" "$log")"
    echo "run $i: $n allocation warning(s)"
    [[ "$n" -eq 0 ]] || bad=1
done
exit "$bad"
