# #321: the 3DS speed spike app (build half)

Built 2026-12-11 in a cloud session. The on-device half (Tier 3) waits for the owner's return after 2026-12-22.

## What it is
`ports/3ds/host/main.c` is a minimal libretro frontend for the New 3DS / New 2DS XL. It links the pinned core archive from #320 (`pcsx_rearmed_libretro_ctr.a`) and is packed as `ff7-3ds-spike.3dsx` for the Homebrew Launcher (Luma3DS; owner, 2026-12-11).

- **Top screen:** the core's picture, RGB565. It is shown 1:1 and centred when it fits in 400×240. Wider pictures are scaled down to 400 px and taller ones (480-line) to 240 lines, both nearest-neighbour. The software blit is timed separately from emulation.
- **Pad:** 3DS B/A/Y/X map to RetroPad B/A/Y/X, which sit where Cross/Circle/Square/Triangle do on the PS1 pad. L/R map to L1/R1, ZL/ZR to L2/R2, and the D-pad and circle pad both map to the D-pad. This is generic PS1 mapping, not FF7 knowledge.
- **Bottom screen, about once a second:** fps, average and maximum emulation time per frame, blit time, and CPU time left in the frame budget (1000 / the core's fps). Below those: the picture size, then `gameState`, `prevGameState` and `movieFrame` with their labels.
- **Log:** `sdmc:/ff7-3ds/spike-log.csv` gets the same figures, one line a second, with a header line naming the core, the disc file and the dynarec state. Core messages go to `sdmc:/ff7-3ds/core.log`.
- **Controls:** the touch screen is split in thirds: left switches between vsync pacing and unthrottled (the maximum speed), middle moves to the next option preset, right turns audio output on and off (#357, below). L+R+START+SELECT quits and writes the memory card.
- **Not included:** touch UI and save states.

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
| `ff7-3ds-spike.3dsx` | 1,450,284 | `3b7110907bdd02fe4186bb2a27cf75df1e4e144b232a1171369f5afc569e85ff` (since #357; it was 1,433,408 bytes, `864fdfee…a147`, before) |

Two `host` builds, and a full `build.sh` run in empty source and output directories, gave the same `.3dsx` SHA-256. Each `host` run starts from an empty `dist/host-build/`, with `SOURCE_DATE_EPOCH` set and `-ffile-prefix-map`. There are no compiler warnings with `-Wall -Wextra`. The only linker message is the core object's executable-stack note, already seen in #320.

The core needed these from the frontend at link time: `__ctr_svchax` (defined here), `__heap_size`, `__linear_heap_size` and `__stacksize__`. devkitARM's `3dsx_crt0` provides the heap sizes. `__stacksize__` is set to 1 MiB, because the core warns of a past out-of-memory below that. Everything else resolves from newlib and libctru 2.7.0.

The first image pull got HTTP 429 from Docker Hub. It worked a few minutes later.

## One run, several settings (#357)
Added 2026-12-15, so that the single device session answers more than "the defaults".

**Option presets.** The app now answers the core's option queries (`SET_VARIABLES` / `GET_VARIABLE`) from a named preset. The middle third of the touch screen moves to the next preset while the game runs; L/R on the disc picker choose the preset to boot with (some options may only apply at boot; that is not verified). Presets come from `sdmc:/ff7-3ds/presets.txt` if it exists and parses, otherwise from the built-in list. The format is in `ports/3ds/host/presets.h`: `[name]` lines, each followed by `key=value` lines, `#` for comments.

| Built-in preset | Sets (prefix `pcsx_rearmed_` omitted) | Question it answers |
|---|---|---|
| `defaults` | nothing | the baseline |
| `threads-off` | `drc_thread`, `gpu_thread_rendering`, `spu_thread` = `disabled` | what the threads are worth |
| `threads-on` | the same three `enabled`, `3ds_appcputime=80` | do the extra New 3DS cores help? |
| `gpu-thread` | only `gpu_thread_rendering` enabled | which thread matters |
| `spu-full` / `spu-cheap` | `spu_reverb`, `spu_interpolation` on (`simple`) / off | the cost of better sound |
| `frameskip-1` | `frameskip_type=fixed_interval`, `frameskip_interval=1` | is half the drawn frames enough? |
| `underclock-45` | `psxclock=45` | does a slower emulated CPU help FF7? |
| `gpu-cheap` | `gpu_unai_fast_lighting=enabled`, `dithering=disabled` | cheaper drawing |
| `fastest` | all of the speed settings above together | the ceiling |

The names and values are from the pinned core's option table (`frontend/libretro_core_options.h`); the four threading options are present in the built archive (checked with `strings`). What each does on the device is unmeasured. A key the active preset doesn't set goes back to the core's default (the app copies the defaults from `SET_VARIABLES`), so presets don't leak into each other. One consequence: the core's default `3ds_appcputime` (35) is now applied at boot, as a full libretro frontend would; the first spike build never set it. A preset key the core doesn't offer is listed in `core.log` and the CSV as ignored.

**Audio.** Output through ndsp (one stereo PCM16 channel at the core's sample rate), off at start; the right third of the touch screen toggles it. ndsp needs the DSP firmware dump `sdmc:/3ds/dspfirm.cdc` (Luma3DS's Rosalina menu can dump it: Miscellaneous options → Dump DSP firmware); without it the screen says "audio unavailable" and the rest works. The time spent queueing samples is measured separately (`audio_avg_ms`). Samples that arrive while every buffer is still queued are dropped and counted (`audio_dropped`), which is expected when unthrottled.

**Log.** Each CSV line now ends with `audio,audio_avg_ms,audio_dropped,over_budget,preset`. `over_budget` is the number of frames in that second whose whole `retro_run` (emulation, blit and audio) took longer than one frame. A `#` line records every preset or audio change with its time, and the statistics window restarts, so no line mixes two settings.

**Memory card.** The app already loads the core's save RAM at start and writes it at quit: `sdmc:/ff7-3ds/saves/<disc file name>.srm` (for `FF7.cue`, `FF7.cue.srm`). With the core's default card setting that is memory card 1 as a raw 131,072-byte image, the same layout as a raw `.mcr`/`.mcd` card (from the core source: `RETRO_MEMORY_SAVE_RAM` → `Mcd1Data`, `MCD_SIZE`). So the owner can put their own card image there to reach the world map or a summon quickly. Not tested with a real card file.

## Go / no-go thresholds (proposal, written before the run)
Agent defaults (Trip mode rule 11); the owner can change them. They apply to the **best preset the owner finds acceptable to look at and listen to**, with **audio on**, vsync pacing, dynarec on. The target is the core's 59.94 fps (a 16.68 ms frame).

| Scene | fps (average) | Frames over budget | CPU left (average) |
|---|---|---|---|
| Field, menus, ordinary battles, world map | ≥ 59 | ≤ 2% | ≥ 2.0 ms (12%) |
| FMV, summons and other heavy effects | ≥ 57 | ≤ 10% | ≥ 0 ms |

- **Go:** every row holds with a preset that doesn't skip frames or underclock.
- **Go with caveats:** the rows hold only with `frameskip-1`, `underclock-45` or `fastest`. The owner decides whether it feels right; record which preset.
- **No-go:** no preset reaches 54 fps (90%) in the field or ordinary battles, or the dynarec can't run and only the interpreter is left. Stop the port (`docs/PHASE0.md`, P1).

The 2 ms is a guess at what the semantic layer and bottom-screen UI need; #359 is meant to replace it with a measurement. The unthrottled figure is the cross-check: about 66 fps or more unthrottled is the same 10% of headroom.

## Owner's run (Tier 3, after 2026-12-22)
About 20 minutes. Before starting: dump the DSP firmware if `sdmc:/3ds/dspfirm.cdc` isn't there, and optionally put your own memory card image in `sdmc:/ff7-3ds/saves/` (above).
1. Copy `ff7-3ds-spike.3dsx` to `sdmc:/3ds/`. Put your own disc image (`.cue` + `.bin`, `.chd` or `.pbp`) in `sdmc:/ff7-3ds/`. A BIOS is optional: the core uses its HLE BIOS unless it finds one in `sdmc:/ff7-3ds/system/`.
2. Start the app from the Homebrew Launcher, pick the disc (leave the boot preset on `defaults`), and tap the right third of the touch screen once to turn audio on.
3. Visit six scenes: boot/title, a field scene, an ordinary battle, an FMV (the opening counts), and, with a save, the world map and a summon. In each, stay about 10 s on every preset (tap the middle third to move on; the name is on the bottom screen), and on `defaults` also tap the left third for 10 s unthrottled, then again.
4. Note anything that looks or sounds wrong and on which preset (colours, orientation, crackle, missing effects). That is the one thing the log can't record.
5. Quit with L+R+START+SELECT and send `sdmc:/ff7-3ds/spike-log.csv`. It holds only timings, setting names and the three values above, nothing from the game's data. If the app crashed, send `core.log` too, and try again with the `interpreter` file.
6. An agent then writes the numbers, against the thresholds above, and the go/no-go recommendation into this note (Outcome 3).

## Not verified
Nothing here has run on a 3DS. Since #358 the app runs in an emulator (Azahar, `ports/3ds/smoke.sh`): it starts, shows the no-disc screen, and a test pattern comes through the blit with the right colours and orientation in that emulator (`notes/358-3ds-emulator-smoke.md`). That is not a device result. Open questions for the device run: whether the app boots at all, whether the dynarec probe is right, and whether the picture's colours and orientation are right. Since #357: whether ndsp audio plays cleanly, whether options changed while running take effect (the core is told through `GET_VARIABLE_UPDATE`), and whether a raw card image loads as the save RAM. The RGB565 channel order is assumed to match between libretro and the 3DS GPU.
