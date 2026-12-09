# ports/3ds: New 3DS port groundwork

Port track P1 (`docs/PHASE0.md`, `docs/ARCHITECTURE_SURVEY.md` §8). Nothing here runs on a device or loads the game yet.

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

## Licences

| Component | Licence | Notes |
|---|---|---|
| PCSX ReARMed (the built archive) | GPL-2.0 | upstream `libretro/pcsx_rearmed`; the archive is not committed |
| devkitARM (GCC 16.1.0, binutils 2.46) | GPL (GCC: GPL-3.0 with the GCC Runtime Library Exception; binutils: GPL-3.0) | build tool only; the runtime exception covers libgcc in linked output |
| libctru 2.7.0 | zlib | headers used by `frontend/3ds/`; a later host app links it |
| devkitPro container image | the packages' own licences | pulled at build time, never redistributed here |

The output stays GPL-2.0 compatible. No game data or BIOS is used or produced.
