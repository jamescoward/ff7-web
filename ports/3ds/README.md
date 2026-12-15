# ports/3ds: New 3DS port groundwork

Port track P1 (`docs/PHASE0.md`, `docs/ARCHITECTURE_SURVEY.md` §8). The spike app (#321) builds, but nothing here has run on a device yet.
The plan after the spike, and the open gaps, are in `notes/3ds-port-plan.md`.

## Cross-build of the core (#320)

`build.sh` builds the pinned PCSX ReARMed commit (the same `core/pins.env` commit as the Wasm build) as the upstream libretro static library for the 3DS: `Makefile.libretro`, `platform=ctr`, giving `pcsx_rearmed_libretro_ctr.a`.

```sh
ports/3ds/build.sh          # fetch + build
ports/3ds/build.sh fetch    # network: clone the pinned commit, pull the pinned image
ports/3ds/build.sh build    # offline: the build container runs with --network none
```

- **Toolchain:** devkitPro's `devkitpro/devkitarm` image from Docker Hub, pinned by digest in `pins.env`. Before building, the script checks the package versions inside the image (`devkitARM`, `libctru`, `devkitarm-rules`, `general-tools`) against `pins.env` and stops on any mismatch.
- **Needs:** git, Docker and network access to `github.com` and Docker Hub (`registry-1.docker.io`, `auth.docker.io` and its blob CDN). devkitPro's own package hosts (`pkg.devkitpro.org`, `apt.devkitpro.org`, `downloads.devkitpro.org`) are not used. In a cloud session where `dockerd` is installed but not running, the script starts it when run as root.
- **Output:** `ports/3ds/dist/pcsx_rearmed_libretro_ctr.a`, plus `dist/build-info.txt` with the size, SHA-256, commit, image digest and package versions. `.src/` and `dist/` are git-ignored.
- **Reproducible:** every build starts from a pristine checkout. `SOURCE_DATE_EPOCH` is set to the pinned commit's time, because upstream embeds `__DATE__ __TIME__`. The archive is rebuilt with `ar rcsD` (no member mtime). Two clean runs give byte-identical archives (`notes/320-3ds-core-build.md`).
- **Overrides:** `PORT3DS_SRC_DIR`, `PORT3DS_DIST_DIR`, `JOBS`, `DOCKER`.

## Spike host app (#321)

`ports/3ds/build.sh host` builds `dist/ff7-3ds-spike.3dsx`, a minimal libretro frontend (`host/main.c`) linked against the archive above, in the same pinned image with `--network none`. It shows the picture on the top screen, maps the physical pad, and prints fps, emulation and blit time, CPU time left per frame and `gameState` on the bottom screen. It also logs those figures to `sdmc:/ff7-3ds/spike-log.csv`. Since #357 it can switch between core option presets (`host/presets.c`; `sdmc:/ff7-3ds/presets.txt` or a built-in list) and turn ndsp audio output on and off while running, and each log line names the active setting. Its addresses come from `semantic/addresses.json` through a header generated at build time (`host/gen-addresses.mjs`; needs `node`). Two builds give the same SHA-256 (`dist/host-info.txt`). The run checklist and the open questions are in `notes/321-3ds-spike-app.md`.

```sh
ports/3ds/build.sh host                                   # after fetch + build
node --test ports/3ds/host/test/gen-addresses.test.mjs    # header generator (Tier 1)
node --test ports/3ds/host/test/presets.test.mjs          # preset parser, built with the host cc (Tier 1)
```

## JS engine experiment (#359)

`ports/3ds/build.sh jsbench` builds `dist/ff7-3ds-jsbench.3dsx`: QuickJS with `semantic/` and the conformance fixtures embedded as sources. It replays the fixtures and times a few per-frame calls, to decide whether the port can run the JS unchanged or needs a C port. It needs no disc. Host results and what the device run must show are in `notes/359-js-engine.md`.

```sh
ports/3ds/build.sh fetch && ports/3ds/build.sh jsbench      # the .3dsx
ports/3ds/jsengine/run-host.sh                               # the same program on the build host
node --test ports/3ds/jsengine/test/jsbench-host.test.mjs    # Tier 1; needs the fetch
```

## Emulator smoke run (#358)

`ports/3ds/smoke.sh` runs the built apps headless in a 3DS emulator, to catch faults that need no real hardware before a device run. It is not a device test: it says nothing about speed, the dynarec or the Luma3DS probe (`notes/358-3ds-emulator-smoke.md`).

```sh
ports/3ds/build.sh                       # first: the core and the spike app
ports/3ds/smoke.sh                       # fetch the pinned emulator, run the checks; exit 0 = pass
SMOKE_PLANT=swap-rb ports/3ds/smoke.sh   # plant a fault in a copy of main.c; must exit 1
node --test 'ports/3ds/host/test/*.test.mjs'   # the checker and planter (Tier 1, no emulator)
```

- **Emulator:** Azahar, pinned by version and SHA-256 in `pins.env`. The script downloads the Linux AppImage from the GitHub release into `.emu/` (git-ignored), checks the hash and unpacks it. Nothing of it is committed.
- **Checks**, each in a fresh emulator profile with an empty virtual SD card:
  1. `dist/ff7-3ds-spike.3dsx`, the device build, shows its "No disc image found." screen (the whole bottom screen is read back as text and compared) and creates its SD folders.
  2. `dist/ff7-3ds-spike-pattern.3dsx` shows colour bars and two orientation marks on the top screen, compared pixel by pixel, from RGB565 frames.
  3. The same from XRGB8888 frames (marker file `sdmc:/ff7-3ds/pattern-xrgb8888`).
- **Pattern build:** `ports/3ds/build.sh host-pattern` compiles the same `host/main.c` with `-DSPIKE_TEST_PATTERN`. It sends a synthetic picture through `video_cb`, the blit the core's picture takes. The default build has none of that code, and its SHA-256 is unchanged.
- **Planted faults** (`smoke/plant.mjs`): `swap-rb`, `flip-y`, `early-exit`, `sd-path`. Each patches a copy of `main.c` under `dist/smoke/`; the repository's file is not touched.
- **Needs:** Docker and node as for the build, plus `Xvfb`, `xdotool` and Mesa's software OpenGL (Ubuntu: `xvfb xdotool libopengl0 libegl1 libgl1-mesa-dri libglx-mesa0`; `SMOKE_INSTALL_DEPS=1` installs them when run as root). Network: `github.com` release downloads only.
- **Screenshots** stay under `dist/smoke/` (git-ignored). They hold the app's own text and the synthetic pattern, nothing from a game.

## Licences

| Component | Licence | Notes |
|---|---|---|
| PCSX ReARMed (the built archive) | GPL-2.0 | upstream `libretro/pcsx_rearmed`; the archive is not committed |
| devkitARM (GCC 16.1.0, binutils 2.46) | GPL (GCC: GPL-3.0 with the GCC Runtime Library Exception; binutils: GPL-3.0) | build tool only; the runtime exception covers libgcc in linked output |
| libctru 2.7.0 | zlib | headers used by `frontend/3ds/`; linked into the spike app |
| `libretro.h` (from the pinned core's `deps/libretro-common`) | MIT | header only, read from the fetched checkout, not copied here |
| `host/` (spike app, generator, test) | GPL-2.0-or-later | original project code |
| QuickJS (pinned commit in `pins.env`) | MIT | fetched at build time for `jsbench` only; compiled unpatched, linked into `ff7-3ds-jsbench.3dsx`; not vendored |
| `jsengine/` (benchmark, embedder, test) | GPL-2.0-or-later | original project code |
| Azahar 2127.1.1 (3DS emulator, Linux AppImage) | GPL-3.0-or-later (`LICENSE.txt` at the tag); the AppImage also bundles Qt, FFmpeg, SDL2 and other libraries under their own licences | test tool for `smoke.sh` only; fetched at run time, checked by SHA-256, never committed or redistributed; nothing of it is linked into the app |
| `smoke.sh`, `smoke/` (checker, fault planter) | GPL-2.0-or-later | original project code |
| libctru's console font (inside `libctru.a`) | zlib | read out of the pinned image at smoke time into `dist/`, to read the bottom screen as text; not committed |
| devkitPro container image | the packages' own licences | pulled at build time, never redistributed here |

The output stays GPL-2.0 compatible. No game data or BIOS is used or produced.
