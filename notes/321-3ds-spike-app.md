# #321: the 3DS speed spike app (build half)

Built 2026-12-11 in a cloud session. The on-device half (Tier 3) waits for the owner's return after 2026-12-22.

## What it is
`ports/3ds/host/main.c` is a minimal libretro frontend for the New 3DS / New 2DS XL. It links the pinned core archive from #320 (`pcsx_rearmed_libretro_ctr.a`) and is packed as `ff7-3ds-spike.3dsx` for the Homebrew Launcher (Luma3DS; owner, 2026-12-11).

- **Top screen:** the core's picture, RGB565. It is shown 1:1 and centred when it fits in 400×240. Wider pictures are scaled down to 400 px and taller ones (480-line) to 240 lines, both nearest-neighbour. The software blit is timed separately from emulation.
- **Pad:** 3DS B/A/Y/X map to RetroPad B/A/Y/X, which sit where Cross/Circle/Square/Triangle do on the PS1 pad. L/R map to L1/R1, ZL/ZR to L2/R2, and the D-pad and circle pad both map to the D-pad. This is generic PS1 mapping, not FF7 knowledge.
- **Bottom screen, about once a second:** fps, average and maximum emulation time per frame, blit time, and CPU time left in the frame budget (1000 / the core's fps). Below those: the picture size, then `gameState`, `prevGameState` and `movieFrame` with their labels.
- **Log:** `sdmc:/ff7-3ds/spike-log.csv` gets the same figures, one line a second, with a header line naming the core, the disc file and the dynarec state. Core messages go to `sdmc:/ff7-3ds/core.log`.
- **Controls:** tap the touch screen to switch between vsync pacing and unthrottled, which shows the maximum speed. L+R+START+SELECT quits and writes the memory card.
- **Not included:** audio output (the core still emulates the SPU; its samples are dropped), touch UI, save states and core options. The core runs on its defaults.

## Game facts come from `semantic/`
`build.sh host` runs `ports/3ds/host/gen-addresses.mjs`, which writes `semantic_addresses.h` from `semantic/addresses.json`: the address, size, signedness, status and value labels of `gameState`, `prevGameState` and `movieFrame`. The header is a build product, not committed. The port keeps no addresses of its own (`docs/ARCHITECTURE_SURVEY.md` §8). `host-info.txt` records the SHA-256 of the `addresses.json` it was built from.

The app does not check the boot executable's hash (the web layer's boot gate). The CSV header prints the expected hash (`SEM_EXE_SHA1`), and the readings are only meaningful on the USA disc.

## Dynarec and Luma3DS
The core runs its ARM dynarec only when the frontend's `__ctr_svchax` is non-zero. Otherwise it falls back to the interpreter (`frontend/libretro.c`, `retro_init`). The dynarec needs `svcControlProcessMemory` and the core's memory mapping, which a stock kernel doesn't grant to homebrew. The app sets `__ctr_svchax` when `svcGetSystemInfo(0x10000, 0)` succeeds. That call answers only on Luma3DS (it returns the Luma version), and Luma3DS lifts the SVC access checks.

- This is a hypothesis to check on the device. If the app crashes at boot, create an empty file `sdmc:/ff7-3ds/interpreter`. That forces the interpreter, and the bottom screen then shows "dynarec allowed: no".
- The bottom screen and the CSV header show which mode ran.

## Build (Tier 1)
```sh
ports/3ds/build.sh            # fetch + core + host (git, Docker, node)
ports/3ds/build.sh host       # host only, after a core build
node --test ports/3ds/host/test/gen-addresses.test.mjs
```
Same digest-pinned image and package check as the core build. The compile and link run with `--network none`. Flags match the core's `platform=ctr` build: ARMv6K, MPCore tuning, hard-float VFP, soft TLS. The link order is the core archive, then libctru, then libm.

| Output | Bytes | SHA-256 |
|---|---|---|
| `pcsx_rearmed_libretro_ctr.a` | 2,179,252 | `7a7c3d4fb19270668a2b48c1b1c2ef06423c60fa90eb69e460941b6b1b72b3f7` (same as #320) |
| `ff7-3ds-spike.3dsx` | 1,433,408 | `864fdfeeaa4d670aea0ff51ccc10570a250fad22c11fd40ff383f3d1bc92a147` |

Two `host` builds, and a full `build.sh` run in empty source and output directories, gave the same `.3dsx` SHA-256. Each `host` run starts from an empty `dist/host-build/`, with `SOURCE_DATE_EPOCH` set and `-ffile-prefix-map`. There are no compiler warnings with `-Wall -Wextra`. The only linker message is the core object's executable-stack note, already seen in #320.

The core needed these from the frontend at link time: `__ctr_svchax` (defined here), `__heap_size`, `__linear_heap_size` and `__stacksize__`. devkitARM's `3dsx_crt0` provides the heap sizes. `__stacksize__` is set to 1 MiB, because the core warns of a past out-of-memory below that. Everything else resolves from newlib and libctru 2.7.0.

The first image pull got HTTP 429 from Docker Hub. It worked a few minutes later.

## Owner's run (Tier 3, after 2026-12-22)
1. Copy `ff7-3ds-spike.3dsx` to `sdmc:/3ds/`. Put your own disc image (`.cue` + `.bin`, `.chd` or `.pbp`) in `sdmc:/ff7-3ds/`. A BIOS is optional: the core uses its HLE BIOS unless it finds one in `sdmc:/ff7-3ds/system/`.
2. Start the app from the Homebrew Launcher, pick the disc, and play: boot to the title, then a field scene, a battle and an FMV (the opening movie counts).
3. In each scene, also tap the screen once for about 10 s unthrottled, then tap again.
4. Quit with L+R+START+SELECT and send `sdmc:/ff7-3ds/spike-log.csv`. It holds only timings and the three values above, nothing from the game's data. If the app crashed, send `core.log` too, and try again with the `interpreter` file.
5. An agent then writes the numbers and the go/no-go recommendation into this note (Outcome 3).

## Not verified
Nothing here has run on a 3DS or in an emulator of one. Open questions for the device run: whether the app boots at all, whether the dynarec probe is right, and whether the picture's colours and orientation are right. The RGB565 channel order is assumed to match between libretro and the 3DS GPU.
