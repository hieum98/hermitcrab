#!/bin/sh
# Checks the lock, then snapshots the tree without touching HEAD or the index. Prints the tree hash.
cd "$(dirname "$0")/.." || exit 1
for lock in specs/*/tests.lock; do [ -f "$lock" ] || continue; grep -v '^#' "$lock" | sha256sum --quiet -c - || exit 1; done
GIT_INDEX_FILE=.git/sdd-index git add -A && GIT_INDEX_FILE=.git/sdd-index git write-tree
