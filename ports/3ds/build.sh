#!/usr/bin/env bash
# Cross-build the pinned PCSX ReARMed core for the New 3DS as the upstream
# libretro static library (Makefile.libretro, platform=ctr), with the devkitARM
# toolchain from a digest-pinned devkitPro container image (#320).
#
#   ports/3ds/build.sh fetch   # network: clone the pinned upstream, pull the image
#   ports/3ds/build.sh build   # offline (container runs with --network none)
#   ports/3ds/build.sh host    # offline: the spike host app (#321), needs node
#   ports/3ds/build.sh host-pattern   # offline: its test-pattern variant (#358)
#   ports/3ds/build.sh jsbench # offline: the JS engine experiment (#359), needs node
#   ports/3ds/build.sh         # fetch, build, host
#
# Output: ports/3ds/dist/pcsx_rearmed_libretro_ctr.a and build-info.txt
# (versions, size, SHA-256); with `host`, also dist/ff7-3ds-spike.3dsx and
# host-info.txt. Nothing here runs on a device or loads any game.
#
# Environment overrides:
#   PORT3DS_SRC_DIR   upstream checkout (default ports/3ds/.src)
#   PORT3DS_DIST_DIR  output directory (default ports/3ds/dist)
#   PORT3DS_HOST_SRC  host app sources (default ports/3ds/host; smoke.sh plants faults in a copy)
#   JOBS              parallel make jobs (default: nproc)
#   DOCKER            container CLI (default docker)
set -euo pipefail

PORT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$PORT_DIR/../.." && pwd)"
# The core commit comes from the Wasm build's pins, so both builds match.
# shellcheck source=../../core/pins.env
source "$REPO_DIR/core/pins.env"
# shellcheck source=pins.env
source "$PORT_DIR/pins.env"

SRC_DIR="${PORT3DS_SRC_DIR:-$PORT_DIR/.src}"
DIST_DIR="${PORT3DS_DIST_DIR:-$PORT_DIR/dist}"
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 2)}"
DOCKER="${DOCKER:-docker}"
PCSX_DIR="$SRC_DIR/pcsx_rearmed"
IMAGE_REF="$DEVKITARM_IMAGE@$DEVKITARM_IMAGE_DIGEST"
ARCHIVE_NAME=pcsx_rearmed_libretro_ctr.a
HOST_NAME=ff7-3ds-spike
HOST_SRC="${PORT3DS_HOST_SRC:-$PORT_DIR/host}"
PATTERN_NAME="$HOST_NAME-pattern"
QJS_DIR="$SRC_DIR/quickjs"
JSBENCH_SRC="$PORT_DIR/jsengine"
JSBENCH_NAME=ff7-3ds-jsbench

log() { printf '[ports/3ds/build] %s\n' "$*" >&2; }
die() { log "error: $*"; exit 1; }

need_docker() {
  command -v "$DOCKER" >/dev/null || die "$DOCKER not found; this build needs a container runtime"
  if ! "$DOCKER" info >/dev/null 2>&1; then
    # Cloud sessions ship dockerd without starting it; start it when we can.
    if [ "$(id -u)" = 0 ] && command -v dockerd >/dev/null; then
      log "starting dockerd"
      (dockerd >"${TMPDIR:-/tmp}/ports-3ds-dockerd.log" 2>&1 &)
      for _ in $(seq 1 30); do "$DOCKER" info >/dev/null 2>&1 && return 0; sleep 1; done
    fi
    die "the $DOCKER daemon is not running"
  fi
}

fetch() {
  mkdir -p "$SRC_DIR"
  [ -d "$PCSX_DIR/.git" ] || git init -q "$PCSX_DIR"
  if [ "$(git -C "$PCSX_DIR" rev-parse -q --verify HEAD 2>/dev/null)" != "$PCSX_REARMED_COMMIT" ]; then
    log "fetching pcsx_rearmed @ $PCSX_REARMED_COMMIT"
    git -C "$PCSX_DIR" fetch -q --depth 1 "$PCSX_REARMED_URL" "$PCSX_REARMED_COMMIT"
    git -C "$PCSX_DIR" checkout -q --force FETCH_HEAD
  fi
  # As in core/build.sh: the libretro build needs no submodules.

  [ -d "$QJS_DIR/.git" ] || git init -q "$QJS_DIR"
  if [ "$(git -C "$QJS_DIR" rev-parse -q --verify HEAD 2>/dev/null)" != "$QUICKJS_COMMIT" ]; then
    log "fetching quickjs @ $QUICKJS_COMMIT"
    git -C "$QJS_DIR" fetch -q --depth 1 "$QUICKJS_URL" "$QUICKJS_COMMIT"
    git -C "$QJS_DIR" checkout -q --force FETCH_HEAD
  fi

  need_docker
  # A digest is immutable, so a local copy is the pinned image; skipping the
  # pull also avoids Docker Hub's anonymous rate limit (429) on re-runs.
  if "$DOCKER" image inspect "$IMAGE_REF" >/dev/null 2>&1; then
    log "image already present: $IMAGE_REF"
  else
    log "pulling $IMAGE_REF"
    "$DOCKER" pull -q "$IMAGE_REF" >/dev/null
  fi
}

# Prints "name version" for each pinned package inside the image.
image_packages() {
  "$DOCKER" run --rm --network none "$IMAGE_REF" \
    dkp-pacman -Q devkitARM libctru devkitarm-rules general-tools
}

check_toolchain() {
  local pkgs want got name
  pkgs="$(image_packages)" || die "could not list packages in $IMAGE_REF"
  for want in "devkitARM $DEVKITARM_VERSION" "libctru $LIBCTRU_VERSION" \
              "devkitarm-rules $DEVKITARM_RULES_VERSION" "general-tools $GENERAL_TOOLS_VERSION"; do
    name="${want%% *}"
    got="$(printf '%s\n' "$pkgs" | awk -v n="$name" '$1 == n')"
    [ "$got" = "$want" ] || die "toolchain mismatch: expected '$want', image has '${got:-nothing}'"
  done
  log "toolchain matches pins: $(printf '%s\n' "$pkgs" | tr '\n' ' ')"
}

build() {
  [ -d "$PCSX_DIR/.git" ] || die "sources missing; run: ports/3ds/build.sh fetch"
  [ "$(git -C "$PCSX_DIR" rev-parse HEAD)" = "$PCSX_REARMED_COMMIT" ] ||
    die "pcsx_rearmed is not at $PCSX_REARMED_COMMIT; run: ports/3ds/build.sh fetch"
  need_docker
  "$DOCKER" image inspect "$IMAGE_REF" >/dev/null 2>&1 || die "image missing; run: ports/3ds/build.sh fetch"
  check_toolchain

  # Always build from a pristine tree, so every run starts clean.
  git -C "$PCSX_DIR" reset -q --hard "$PCSX_REARMED_COMMIT"
  git -C "$PCSX_DIR" clean -q -fdx

  # Reproducibility: upstream's frontend/main.c embeds __DATE__ __TIME__, which
  # GCC takes from SOURCE_DATE_EPOCH (set to the pinned commit's time), and
  # upstream archives with `ar rcs`, which stores the member's mtime; the
  # archive is rebuilt from the same single object with `ar rcsD`
  # (deterministic: zero mtime, uid and gid).
  local epoch
  epoch="$(git -C "$PCSX_DIR" log -1 --format=%ct HEAD)"
  log "building $ARCHIVE_NAME (platform=ctr, -j$JOBS, SOURCE_DATE_EPOCH=$epoch)"
  "$DOCKER" run --rm --network none \
    --user "$(id -u):$(id -g)" \
    -e SOURCE_DATE_EPOCH="$epoch" \
    -v "$PCSX_DIR:/src" -w /src \
    "$IMAGE_REF" \
    bash -c 'set -e
      make -f Makefile.libretro platform=ctr -j"$1"
      obj="${2%.a}.o"
      [ -f "$obj" ] || { echo "missing $obj" >&2; exit 1; }
      rm -f "$2"
      "$DEVKITARM/bin/arm-none-eabi-ar" rcsD "$2" "$obj"' \
    build "$JOBS" "$ARCHIVE_NAME"

  [ -f "$PCSX_DIR/$ARCHIVE_NAME" ] || die "build finished but $ARCHIVE_NAME is missing"
  mkdir -p "$DIST_DIR"
  cp "$PCSX_DIR/$ARCHIVE_NAME" "$DIST_DIR/$ARCHIVE_NAME"

  local size sha
  size="$(stat -c %s "$DIST_DIR/$ARCHIVE_NAME")"
  sha="$(sha256sum "$DIST_DIR/$ARCHIVE_NAME" | cut -d' ' -f1)"
  {
    echo "archive=$ARCHIVE_NAME"
    echo "size_bytes=$size"
    echo "sha256=$sha"
    echo "pcsx_rearmed_commit=$PCSX_REARMED_COMMIT"
    echo "image=$IMAGE_REF"
    image_packages | sed 's/^/package=/'
  } >"$DIST_DIR/build-info.txt"
  log "wrote $DIST_DIR/$ARCHIVE_NAME ($size bytes, sha256 $sha)"
}

# The spike host app (#321): a minimal libretro frontend linked against the
# archive above, packed as a .3dsx for the Homebrew Launcher. The game facts
# it shows come from semantic/addresses.json through a generated header.
#   host_app <output name> <work dir name> <info file> [extra compiler flag]
# `host` passes no extra flag, so its command line and output are those of #321.
host_app() {
  local name="$1" workname="$2" info="$3" extra="${4:-}"
  [ -f "$DIST_DIR/$ARCHIVE_NAME" ] || die "$ARCHIVE_NAME missing; run: ports/3ds/build.sh build"
  [ -f "$PCSX_DIR/deps/libretro-common/include/libretro.h" ] || die "libretro.h missing; run: ports/3ds/build.sh fetch"
  command -v node >/dev/null || die "node not found; it generates the address header from semantic/addresses.json"
  need_docker
  "$DOCKER" image inspect "$IMAGE_REF" >/dev/null 2>&1 || die "image missing; run: ports/3ds/build.sh fetch"
  check_toolchain

  local work epoch
  work="$DIST_DIR/$workname"
  rm -rf "$work"
  mkdir -p "$work/gen"
  node "$PORT_DIR/host/gen-addresses.mjs" "$work/gen/semantic_addresses.h"   # always the repository's generator
  epoch="$(git -C "$PCSX_DIR" log -1 --format=%ct HEAD)"
  log "building $name.3dsx (SOURCE_DATE_EPOCH=$epoch${extra:+, $extra})"
  # Same flags as the core's platform=ctr build (Makefile.libretro): ARMv6K,
  # hard-float VFP, soft TLS. Libraries: the core archive, libctru, libm.
  "$DOCKER" run --rm --network none \
    --user "$(id -u):$(id -g)" \
    -e SOURCE_DATE_EPOCH="$epoch" \
    -v "$HOST_SRC:/host:ro" \
    -v "$PCSX_DIR/deps/libretro-common/include:/libretro:ro" \
    -v "$DIST_DIR:/dist" -w "/dist/$workname" \
    "$IMAGE_REF" \
    bash -c 'set -e
      B="$DEVKITARM/bin/arm-none-eabi"
      ARCH="-march=armv6k -mtune=mpcore -mfloat-abi=hard -mfpu=vfp -mtp=soft -marm"
      "$B-gcc" $ARCH -O2 -g -Wall -Wextra -Wno-unused-parameter -Werror=implicit-function-declaration \
        -ffunction-sections -fdata-sections -D__3DS__ -ffile-prefix-map=/host=host \
        -I"$DEVKITPRO/libctru/include" -I/libretro -Igen $3 -c /host/main.c -o main.o
      "$B-gcc" $ARCH -O2 -g -Wall -Wextra -Werror=implicit-function-declaration \
        -ffunction-sections -fdata-sections -ffile-prefix-map=/host=host \
        -c /host/presets.c -o presets.o
      "$B-gcc" -specs=3dsx.specs $ARCH -g -Wl,--gc-sections -Wl,-Map,"$1.map" \
        main.o presets.o /dist/"$2" -L"$DEVKITPRO/libctru/lib" -lctru -lm -o "$1.elf"
      "$DEVKITPRO/tools/bin/3dsxtool" "$1.elf" "/dist/$1.3dsx"' \
    host "$name" "$ARCHIVE_NAME" "$extra"

  [ -f "$DIST_DIR/$name.3dsx" ] || die "host build finished but $name.3dsx is missing"
  local size sha
  size="$(stat -c %s "$DIST_DIR/$name.3dsx")"
  sha="$(sha256sum "$DIST_DIR/$name.3dsx" | cut -d' ' -f1)"
  {
    echo "app=$name.3dsx"
    [ -z "$extra" ] || echo "extra_flag=$extra"
    echo "size_bytes=$size"
    echo "sha256=$sha"
    echo "core_archive_sha256=$(sha256sum "$DIST_DIR/$ARCHIVE_NAME" | cut -d' ' -f1)"
    echo "addresses_json_sha256=$(sha256sum "$REPO_DIR/semantic/addresses.json" | cut -d' ' -f1)"
    echo "image=$IMAGE_REF"
  } >"$DIST_DIR/$info"
  log "wrote $DIST_DIR/$name.3dsx ($size bytes, sha256 $sha)"
}

host() { host_app "$HOST_NAME" host-build host-info.txt; }

# The same app with a synthetic picture in place of the core's (#358): colour
# bars and orientation marks through the same blit, for ports/3ds/smoke.sh.
# Not for the device run, and not part of `all`.
host_pattern() { host_app "$PATTERN_NAME" host-pattern-build host-pattern-info.txt -DSPIKE_TEST_PATTERN; }

# The JS engine experiment (#359): QuickJS plus semantic/ and the conformance
# fixtures, embedded as sources, packed as a .3dsx that needs no disc.
jsbench() {
  [ "$(git -C "$QJS_DIR" rev-parse -q --verify HEAD 2>/dev/null)" = "$QUICKJS_COMMIT" ] ||
    die "quickjs is not at $QUICKJS_COMMIT; run: ports/3ds/build.sh fetch"
  [ "$(cat "$QJS_DIR/VERSION")" = "$QUICKJS_VERSION" ] || die "quickjs VERSION is not $QUICKJS_VERSION"
  command -v node >/dev/null || die "node not found; it embeds the JS sources"
  need_docker
  "$DOCKER" image inspect "$IMAGE_REF" >/dev/null 2>&1 || die "image missing; run: ports/3ds/build.sh fetch"
  check_toolchain
  git -C "$QJS_DIR" reset -q --hard "$QUICKJS_COMMIT"
  git -C "$QJS_DIR" clean -q -fdx

  local work epoch
  work="$DIST_DIR/jsbench-build"
  rm -rf "$work"
  mkdir -p "$work"
  node "$JSBENCH_SRC/gen-embed.mjs" "$work/embed.c"
  epoch="$(git -C "$QJS_DIR" log -1 --format=%ct HEAD)"
  log "building $JSBENCH_NAME.3dsx (QuickJS $QUICKJS_VERSION, SOURCE_DATE_EPOCH=$epoch)"
  # QuickJS is compiled unpatched. Three shims for newlib, all on the command
  # line: no malloc_usable_size (the engine then tracks sizes as 0), no
  # tm_gmtoff (the time zone offset reads as 0), and int32_t is long there.
  "$DOCKER" run --rm --network none \
    --user "$(id -u):$(id -g)" \
    -e SOURCE_DATE_EPOCH="$epoch" \
    -v "$JSBENCH_SRC:/jsengine:ro" -v "$QJS_DIR:/quickjs:ro" \
    -v "$DIST_DIR:/dist" -w /dist/jsbench-build \
    "$IMAGE_REF" \
    bash -c 'set -e
      B="$DEVKITARM/bin/arm-none-eabi"
      ARCH="-march=armv6k -mtune=mpcore -mfloat-abi=hard -mfpu=vfp -mtp=soft -marm"
      COMMON="$ARCH -O2 -g -ffunction-sections -fdata-sections -D__3DS__ -ffile-prefix-map=/quickjs=quickjs -ffile-prefix-map=/jsengine=jsengine"
      for f in quickjs libregexp libunicode cutils dtoa; do
        "$B-gcc" $COMMON -w -D_GNU_SOURCE -DCONFIG_VERSION="\"$2\"" \
          "-Dmalloc_usable_size(p)=0" "-Dtm_gmtoff=tm_isdst*0" -Wno-error=incompatible-pointer-types \
          -c /quickjs/$f.c -o $f.o
      done
      "$B-gcc" $COMMON -Wall -Wextra -Werror=implicit-function-declaration -DQJS_VERSION="\"$2\"" \
        -I"$DEVKITPRO/libctru/include" -isystem /quickjs -I/jsengine -c /jsengine/jsbench.c -o jsbench.o
      "$B-gcc" $COMMON -I/jsengine -c embed.c -o embed.o
      "$B-gcc" -specs=3dsx.specs $ARCH -g -Wl,--gc-sections -Wl,-Map,"$1.map" \
        jsbench.o embed.o quickjs.o libregexp.o libunicode.o cutils.o dtoa.o \
        -L"$DEVKITPRO/libctru/lib" -lctru -lm -o "$1.elf"
      "$B-size" "$1.elf" > size.txt
      "$DEVKITPRO/tools/bin/3dsxtool" "$1.elf" "/dist/$1.3dsx"' \
    jsbench "$JSBENCH_NAME" "$QUICKJS_VERSION"

  [ -f "$DIST_DIR/$JSBENCH_NAME.3dsx" ] || die "jsbench build finished but $JSBENCH_NAME.3dsx is missing"
  {
    echo "app=$JSBENCH_NAME.3dsx"
    echo "size_bytes=$(stat -c %s "$DIST_DIR/$JSBENCH_NAME.3dsx")"
    echo "sha256=$(sha256sum "$DIST_DIR/$JSBENCH_NAME.3dsx" | cut -d' ' -f1)"
    echo "quickjs_commit=$QUICKJS_COMMIT"
    echo "elf_size=$(tail -1 "$work/size.txt" | awk '{print "text=" $1 " data=" $2 " bss=" $3}')"
    echo "image=$IMAGE_REF"
  } >"$DIST_DIR/jsbench-info.txt"
  log "wrote $DIST_DIR/$JSBENCH_NAME.3dsx ($(grep "^size_bytes" "$DIST_DIR/jsbench-info.txt"), $(grep "^sha256" "$DIST_DIR/jsbench-info.txt"))"
}

case "${1:-all}" in
  fetch) fetch ;;
  build) build ;;
  host) host ;;
  host-pattern) host_pattern ;;
  jsbench) jsbench ;;
  all) fetch; build; host ;;
  *) die "usage: $0 [fetch|build|host|host-pattern|jsbench]" ;;
esac
