#!/usr/bin/env bash
# Builds jsbench for the build host with the system C compiler and runs it
# (#359, Tier 1). Needs the pinned QuickJS checkout: ports/3ds/build.sh fetch.
#   ports/3ds/jsengine/run-host.sh [output dir]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT_DIR="$(cd "$HERE/.." && pwd)"
QJS="${PORT3DS_SRC_DIR:-$PORT_DIR/.src}/quickjs"
OUT="${1:-$(mktemp -d)}"
[ -f "$QJS/quickjs.c" ] || { echo "QuickJS sources missing; run: ports/3ds/build.sh fetch" >&2; exit 2; }
mkdir -p "$OUT"
node "$HERE/gen-embed.mjs" "$OUT/embed.c"
CC="${CC:-cc}"
for f in quickjs libregexp libunicode cutils dtoa; do
  "$CC" -O2 -w -D_GNU_SOURCE -DCONFIG_VERSION="\"$(cat "$QJS/VERSION")\"" -c "$QJS/$f.c" -o "$OUT/$f.o"
done
"$CC" -O2 -Wall -Wextra -DQJS_VERSION="\"$(cat "$QJS/VERSION")\"" -isystem "$QJS" -I"$HERE" -c "$HERE/jsbench.c" -o "$OUT/jsbench.o"
"$CC" -O2 -I"$HERE" -c "$OUT/embed.c" -o "$OUT/embed.o"
"$CC" -o "$OUT/jsbench" "$OUT"/{jsbench,embed,quickjs,libregexp,libunicode,cutils,dtoa}.o -lm -lpthread
"$OUT/jsbench"
