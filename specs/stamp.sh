#!/bin/sh
# Writes the "from:" line (hashes of spec, core, brief) at the top of plan, tasks and tests.lock.
# Usage: specs/stamp.sh <feature> [--check]
cd "$(dirname "$0")/$1" || exit 1
from="from:"; bad=0
for f in spec core brief; do from="$from $f.md@$(sha256sum "$f.md" | cut -c1-8)"; done
put() {
  [ -f "$1" ] || return 0
  if [ "$3" = "--check" ]; then [ "$(head -1 "$1")" = "$2" ] || { echo "stale: $1"; bad=1; }; return 0; fi
  { echo "$2"; grep -v -e '^<!-- from:' -e '^# from:' "$1"; } > .tmp && mv .tmp "$1"
}
for f in plan.md tasks.md; do put "$f" "<!-- $from -->" "$2"; done
put tests.lock "# $from" "$2"
exit $bad
