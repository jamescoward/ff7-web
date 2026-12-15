#!/usr/bin/env bash
# Headless smoke run of the 3DS spike app in a 3DS emulator (#358), to catch
# faults that need no real hardware before the owner's device run: a crash at
# start, a blank, rotated or flipped top screen, a wrong channel order, a
# broken bottom-screen console, a bad SD path.
#
#   ports/3ds/smoke.sh          # fetch the pinned emulator, then run the checks
#   ports/3ds/smoke.sh fetch    # network: download and verify the emulator only
#   ports/3ds/smoke.sh run      # the checks only
#
# Run ports/3ds/build.sh first. The checks, each in a fresh emulator profile
# with an empty virtual SD card:
#   1. no-disc   dist/ff7-3ds-spike.3dsx (the device build) must show its
#                "No disc image found." screen and create its SD folders.
#   2. pattern   the -DSPIKE_TEST_PATTERN build must show the colour bars and
#                orientation marks, pixel for pixel, from RGB565 frames.
#   3. pattern   the same from XRGB8888 frames (SD marker file).
# The screenshots hold the app's own text and the synthetic pattern only. No
# game data or BIOS is involved, and nothing here is evidence about speed,
# the dynarec or the Luma3DS probe (notes/358-3ds-emulator-smoke.md).
#
# Exit status: 0 when every check passes, 1 when one fails, 2 when the run
# could not be set up (missing tool, download, build).
#
# Environment:
#   SMOKE_PLANT         plant a fault in a copy of host/main.c and test that
#                       build instead: swap-rb, flip-y, early-exit or sd-path
#                       (smoke/plant.mjs). The run must then exit 1.
#   SMOKE_INSTALL_DEPS  1: as root, apt-get install the missing system packages
#   SMOKE_TIMEOUT       seconds to wait for each screen (default 60)
#   SMOKE_EMU_DIR       emulator download directory (default ports/3ds/.emu)
#   PORT3DS_DIST_DIR, DOCKER  as for build.sh
set -euo pipefail

PORT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=pins.env
source "$PORT_DIR/pins.env"

DIST_DIR="${PORT3DS_DIST_DIR:-$PORT_DIR/dist}"
EMU_DIR="${SMOKE_EMU_DIR:-$PORT_DIR/.emu}"
WORK_DIR="$DIST_DIR/smoke"
DOCKER="${DOCKER:-docker}"
TIMEOUT="${SMOKE_TIMEOUT:-60}"
PLANT="${SMOKE_PLANT:-}"
IMAGE_REF="$DEVKITARM_IMAGE@$DEVKITARM_IMAGE_DIGEST"
EMU_ROOT="$EMU_DIR/azahar-$AZAHAR_VERSION"
EMU_BIN="$EMU_ROOT/squashfs-root/AppRun"
FONT="$WORK_DIR/console-font.bin"
APT_PACKAGES="xvfb xdotool libopengl0 libegl1 libgl1-mesa-dri libglx-mesa0"

log() { printf '[ports/3ds/smoke] %s\n' "$*" >&2; }
die() { log "error: $*"; exit 2; }

XVFB_PID=""
EMU_PID=""
# Stops one process this script started: TERM, then KILL after 3 s (the
# emulator's window can ignore TERM while it is busy).
stop_pid() {
  local pid="$1"
  kill "$pid" 2>/dev/null || return 0
  for _ in $(seq 1 30); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
  kill -9 "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}
stop_run() {
  [ -z "$EMU_PID" ] || { stop_pid "$EMU_PID"; EMU_PID=""; }
  [ -z "$XVFB_PID" ] || { stop_pid "$XVFB_PID"; XVFB_PID=""; }
}
trap stop_run EXIT

fetch() {
  local image="$EMU_ROOT/azahar.AppImage"
  if [ -x "$EMU_BIN" ] && [ "$(cat "$EMU_ROOT/.sha256" 2>/dev/null)" = "$AZAHAR_SHA256" ]; then
    log "emulator already present: Azahar $AZAHAR_VERSION"
    return 0
  fi
  command -v curl >/dev/null || die "curl not found"
  rm -rf "$EMU_ROOT"
  mkdir -p "$EMU_ROOT"
  log "fetching Azahar $AZAHAR_VERSION"
  curl -fsSL --retry 3 -o "$image" "$AZAHAR_URL" || die "download failed: $AZAHAR_URL"
  local got
  got="$(sha256sum "$image" | cut -d' ' -f1)"
  [ "$got" = "$AZAHAR_SHA256" ] || { rm -f "$image"; die "emulator SHA-256 mismatch: expected $AZAHAR_SHA256, got $got"; }
  chmod +x "$image"
  # No FUSE in a container: unpack the AppImage instead of mounting it.
  (cd "$EMU_ROOT" && ./azahar.AppImage --appimage-extract >/dev/null) || die "could not unpack the AppImage"
  [ -x "$EMU_BIN" ] || die "the AppImage has no AppRun"
  rm -f "$image"
  echo "$AZAHAR_SHA256" >"$EMU_ROOT/.sha256"
  log "emulator ready: $EMU_ROOT (sha256 $AZAHAR_SHA256)"
}

check_deps() {
  local missing="" tool
  for tool in node Xvfb xdotool sha256sum "$DOCKER"; do
    command -v "$tool" >/dev/null || missing="$missing $tool"
  done
  [ -x "$EMU_BIN" ] || die "emulator missing; run: ports/3ds/smoke.sh fetch"
  if ldd "$EMU_ROOT/squashfs-root/usr/bin/azahar" 2>/dev/null | grep -q 'not found'; then
    missing="$missing $(ldd "$EMU_ROOT/squashfs-root/usr/bin/azahar" | awk '/not found/ { print $1 }' | sort -u | tr '\n' ' ')"
  fi
  [ -n "$missing" ] || return 0
  if [ "${SMOKE_INSTALL_DEPS:-0}" = 1 ] && [ "$(id -u)" = 0 ] && command -v apt-get >/dev/null; then
    log "installing: $APT_PACKAGES (missing:$missing)"
    apt-get update -qq >/dev/null 2>&1 || true
    # shellcheck disable=SC2086
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends $APT_PACKAGES >/dev/null ||
      die "apt-get install failed"
    SMOKE_INSTALL_DEPS=0 check_deps
    return 0
  fi
  die "missing:$missing. On Ubuntu: apt-get install $APT_PACKAGES (or run with SMOKE_INSTALL_DEPS=1 as root)"
}

# libctru's console font, from the pinned toolchain image (zlib licence; a
# build product under dist/, not committed).
extract_font() {
  mkdir -p "$WORK_DIR"
  if [ "$(sha256sum "$FONT" 2>/dev/null | cut -d' ' -f1)" != "$LIBCTRU_CONSOLE_FONT_SHA256" ]; then
    "$DOCKER" image inspect "$IMAGE_REF" >/dev/null 2>&1 || die "toolchain image missing; run: ports/3ds/build.sh"
    "$DOCKER" run --rm --network none --user "$(id -u):$(id -g)" -v "$WORK_DIR:/out" -w /tmp "$IMAGE_REF" \
      bash -c 'set -e
        B="$DEVKITARM/bin/arm-none-eabi"
        d="$(mktemp -d)"; cd "$d"
        "$B-ar" x "$DEVKITPRO/libctru/lib/libctru.a" default_font.bin.o
        "$B-objcopy" -O binary -j .rodata.default_font_bin default_font.bin.o /out/console-font.bin' ||
      die "could not read the console font out of libctru.a"
  fi
  [ "$(sha256sum "$FONT" | cut -d' ' -f1)" = "$LIBCTRU_CONSOLE_FONT_SHA256" ] ||
    die "console font SHA-256 mismatch (expected $LIBCTRU_CONSOLE_FONT_SHA256)"
}

# Sets APP_DEFAULT and APP_PATTERN: the real builds, or planted ones.
prepare_apps() {
  if [ -z "$PLANT" ]; then
    APP_DEFAULT="$DIST_DIR/ff7-3ds-spike.3dsx"
    [ -f "$APP_DEFAULT" ] || die "ff7-3ds-spike.3dsx missing; run: ports/3ds/build.sh"
    PORT3DS_DIST_DIR="$DIST_DIR" "$PORT_DIR/build.sh" host-pattern || die "the pattern build failed"
    APP_PATTERN="$DIST_DIR/ff7-3ds-spike-pattern.3dsx"
    return 0
  fi
  # A planted fault: build both variants from a patched copy of host/, in
  # their own output directory, so dist/ keeps the real builds.
  local planted="$WORK_DIR/planted-$PLANT"
  rm -rf "$planted"
  mkdir -p "$planted/dist"
  cp -r "$PORT_DIR/host" "$planted/host"
  node "$PORT_DIR/smoke/plant.mjs" "$PLANT" "$PORT_DIR/host/main.c" "$planted/host/main.c" || die "could not plant $PLANT"
  cp "$DIST_DIR/pcsx_rearmed_libretro_ctr.a" "$planted/dist/" || die "core archive missing; run: ports/3ds/build.sh"
  log "PLANTED FAULT: $PLANT (this run is expected to fail)"
  PORT3DS_HOST_SRC="$planted/host" PORT3DS_DIST_DIR="$planted/dist" "$PORT_DIR/build.sh" host || die "the planted build failed"
  PORT3DS_HOST_SRC="$planted/host" PORT3DS_DIST_DIR="$planted/dist" "$PORT_DIR/build.sh" host-pattern || die "the planted pattern build failed"
  APP_DEFAULT="$planted/dist/ff7-3ds-spike.3dsx"
  APP_PATTERN="$planted/dist/ff7-3ds-spike-pattern.3dsx"
}

# run_check <name> <app.3dsx> <no-disc|pattern> [rgb565|xrgb8888]
# Returns 0 when the screen checks pass, 1 when they don't.
run_check() {
  local name="$1" app="$2" mode="$3" format="${4:-}"
  local run="$WORK_DIR/run-$name"
  local home="$run/home" shots="$run/screenshots"
  local user="$home/.local/share/azahar-emu" sd
  sd="$user/sdmc"
  rm -rf "$run"
  mkdir -p "$home/.config/azahar-emu" "$shots" "$sd"   # an empty virtual SD card
  [ "$format" != xrgb8888 ] || { mkdir -p "$sd/ff7-3ds"; : >"$sd/ff7-3ds/pattern-xrgb8888"; }
  # Only what differs from the emulator's defaults: no update check (network),
  # no exit prompt, nearest-neighbour output, native-size screenshots (400x480,
  # default layout: top screen above the bottom one) in our directory.
  cat >"$home/.config/azahar-emu/qt-config.ini" <<INI
[Layout]
filter_mode=false
filter_mode\\default=false

[Miscellaneous]
check_for_update_on_start=false
check_for_update_on_start\\default=false

[UI]
confirmClose=false
confirmClose\\default=false
Paths\\screenshotPath=$shots
Paths\\screenshotPath\\default=false
screenshot_resolution_factor=1
screenshot_resolution_factor\\default=false
INI

  local display
  Xvfb -displayfd 3 -screen 0 1280x1024x24 -nolisten tcp 3>"$run/display" >"$run/xvfb.log" 2>&1 &
  XVFB_PID=$!
  for _ in $(seq 1 50); do [ -s "$run/display" ] && break; sleep 0.1; done
  [ -s "$run/display" ] || die "Xvfb did not start (see $run/xvfb.log)"
  display=":$(cat "$run/display")"

  # Software OpenGL (Mesa llvmpipe): a cloud session has no GPU.
  HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" \
    DISPLAY="$display" LC_ALL=C.UTF-8 LIBGL_ALWAYS_SOFTWARE=1 QT_QPA_PLATFORM=xcb \
    "$EMU_BIN" "$app" >"$run/emulator.log" 2>&1 &
  EMU_PID=$!

  local deadline=$((SECONDS + TIMEOUT)) reason="no screenshot was taken" verdict=1 wid shot count=0
  while [ "$SECONDS" -lt "$deadline" ]; do
    sleep 2
    if ! kill -0 "$EMU_PID" 2>/dev/null; then
      reason="the emulator exited early (see $run/emulator.log)"
      EMU_PID=""
      break
    fi
    wid="$(DISPLAY="$display" xdotool search --name "^Azahar $AZAHAR_VERSION" 2>/dev/null | head -1 || true)"
    [ -n "$wid" ] || { reason="the emulator window did not appear"; continue; }
    DISPLAY="$display" xdotool key --window "$wid" ctrl+p 2>/dev/null || true   # Capture Screenshot
    for _ in $(seq 1 20); do
      [ "$(find "$shots" -name '*.png' | wc -l)" -gt "$count" ] && break
      sleep 0.1
    done
    sleep 0.3   # let the file finish
    shot="$(find "$shots" -name '*.png' -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-)"
    count="$(find "$shots" -name '*.png' | wc -l)"
    [ -n "$shot" ] || { reason="the emulator took no screenshot (is the app running?)"; continue; }
    # shellcheck disable=SC2086
    if reason="$(node "$PORT_DIR/smoke/check.mjs" "$mode" "$shot" "$FONT" $format 2>&1)"; then
      verdict=0
      break
    fi
  done

  # The SD card after the no-disc screen: the app's folders and core log, at
  # the paths the owner's checklist names, and nothing else.
  if [ "$verdict" = 0 ] && [ "$mode" = no-disc ]; then
    local want got
    want="$(printf '%s\n' ff7-3ds ff7-3ds/core.log ff7-3ds/saves ff7-3ds/system)"
    got="$(cd "$sd" && find . -mindepth 1 | sed 's#^\./##' | LC_ALL=C sort)"
    if [ "$got" != "$want" ]; then
      verdict=1
      reason="the virtual SD card holds [$(echo "$got" | tr '\n' ' ')], expected [$(echo "$want" | tr '\n' ' ')]"
    fi
  fi

  local renderer
  renderer="$(grep -h -o 'GL_RENDERER: .*' "$user/log/azahar_log.txt" 2>/dev/null | head -1 || true)"
  stop_run
  if [ "$verdict" = 0 ]; then
    log "PASS $name ($(basename "$app"), ${renderer:-renderer unknown})"
  else
    log "FAIL $name ($(basename "$app")): $reason"
  fi
  return "$verdict"
}

run() {
  check_deps
  extract_font
  prepare_apps
  log "apps: $(sha256sum "$APP_DEFAULT" "$APP_PATTERN" | awk '{ n = split($2, p, "/"); printf "%s %s  ", p[n], $1 }')"
  local failed=0
  run_check no-disc "$APP_DEFAULT" no-disc || failed=$((failed + 1))
  run_check pattern-rgb565 "$APP_PATTERN" pattern rgb565 || failed=$((failed + 1))
  run_check pattern-xrgb8888 "$APP_PATTERN" pattern xrgb8888 || failed=$((failed + 1))
  if [ "$failed" -gt 0 ]; then
    log "$failed of 3 checks failed${PLANT:+ (planted fault: $PLANT)}"
    exit 1
  fi
  log "all 3 checks passed (emulator: Azahar $AZAHAR_VERSION). An emulator pass is not a device pass."
}

case "${1:-all}" in
  fetch) fetch ;;
  run) run ;;
  all) fetch; run ;;
  *) die "usage: $0 [fetch|run]" ;;
esac
