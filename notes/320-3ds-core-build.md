# #320: 3DS cross-build of the pinned core

Measured 2026-12-09 in a cloud session (4 jobs).

## Approach
Attempt 1 of 3 (devkitPro container image) worked. Host pacman wasn't possible here: the session's network refuses `pkg.devkitpro.org`, `apt.devkitpro.org` and `downloads.devkitpro.org` (proxy 403). Docker Hub works. `dockerd` is installed in the cloud image but not running, so `build.sh` starts it when run as root.

- Image: `docker.io/devkitpro/devkitarm@sha256:116afba8df8453961de2936ffab20dd441edf4d682856c1ec8b0e53d7ed0bbf5` (tag `latest` on 2026-12-09, Debian 12).
- Packages: devkitARM r68-1 (arm-none-eabi-gcc 16.1.0, GNU ld 2.46.0.20260210), libctru 2.7.0-1, devkitarm-rules 1.6.0-4, general-tools 1.4.4-1.
- Core: pcsx_rearmed `7b0e8f8fadfbce3d170d195b9d9eecaabfa08c8e` (from `core/pins.env`), no patches, no submodules.

## Result
- `pcsx_rearmed_libretro_ctr.a`: 2,179,252 bytes, SHA-256 `7a7c3d4fb19270668a2b48c1b1c2ef06423c60fa90eb69e460941b6b1b72b3f7`.
- One member, `pcsx_rearmed_libretro_ctr.o` (a relocatable object: upstream links with `ld -r --gc-sections` and keeps only the libretro API global). ELF32 ARM, EABI5, `Tag_CPU_arch: v6K`, `Tag_FP_arch: VFPv2`, hard-float (VFP register args). It defines 25 `retro_*` functions.
- The build takes about 20 s. The only warning is the linker's "missing .note.GNU-stack" note for `frontend/plugin.o`.

## Reproducibility
Two runs, each from an empty source and output directory: **byte-identical** (same SHA-256 as above).

Before the fix, the two runs differed in exactly two places:
1. `frontend/main.c` prints `"build time: " __DATE__ " " __TIME__`. Fixed by `SOURCE_DATE_EPOCH` = the pinned commit's committer time (1793309867). GCC honours it, and the string now reads `Oct 29 2026 21:37:47`.
2. Upstream archives with `ar rcs`, which stores the member's mtime (devkitARM's ar isn't deterministic by default). Fixed by rebuilding the archive from the same object with `ar rcsD`.

The git short hash (`7b0e8f8`) is embedded through `GIT_VERSION`. It is the same on every run.

## Not done here
- The CI job (`.github/workflows/`, protected) is a separate `needs-owner` follow-up, per the issue.
- Nothing is linked into a 3DS executable. That is the device spike, #321.
- A Docker Hub anonymous pull limit (HTTP 429) hit one re-pull. `build.sh` skips the pull when the pinned digest is already local.
