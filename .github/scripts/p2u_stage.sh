#!/usr/bin/env bash
# Stage the given paths for a job's commit. HANDOFF 5.13.
#   .github/scripts/p2u_stage.sh PATH...
# Each path is added on its own, only when it exists. Strategy records / usage
# (engine/data/strategy-codes, engine/data/strategy-usage) are added with -f so an ignore rule can never
# silently drop one. A plain `git add -- A B C || true` is all-or-nothing: one missing
# path (a strategy that wrote no record) aborts the whole add and stages nothing, and the
# `|| true` hid it. Never fails; prints what it staged.
for p in "$@"; do
  if [ -e "$p" ]; then
    case "$p" in
      engine/data/strategy-codes*|engine/data/strategy-usage*) force="-f" ;;
      *) force="" ;;
    esac
    git add $force -A -- "$p" && echo "staged: $p" || echo "::warning::could not stage $p"
  else
    echo "skip (missing): $p"
  fi
done
exit 0
