#!/bin/sh
# Locks every file in a feature's test folder. Usage: specs/lock.sh <feature>
cd "$(dirname "$0")/.." || exit 1
find "test/$1" -type f | LC_ALL=C sort | xargs sha256sum > "specs/$1/tests.lock"
specs/stamp.sh "$1"
