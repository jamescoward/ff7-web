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
| devkitPro container image | the packages' own licences | pulled at build time, never redistributed here |

The output stays GPL-2.0 compatible. No game data or BIOS is used or produced.
