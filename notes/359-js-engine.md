# #359: can `semantic/` run unchanged in a small JS engine on the 3DS?

Measured 2026-12-15 in a cloud session. Host results only; **nothing here has run on a 3DS**.

## Short answer so far
- **It runs, unchanged.** QuickJS loads every `semantic/*.js` module as shipped (ES modules, async readers) and reproduces all 100 conformance fixtures (#318) on the build host. No change to `semantic/` was needed.
- **It cross-builds.** The same program builds with the pinned devkitARM as `ff7-3ds-jsbench.3dsx`, reproducibly.
- **Whether it is fast enough is not known.** That needs the device (below). The host numbers suggest the per-frame cost could be a real share of the frame on an ARM11, so don't assume it is free.

## What was built
`ports/3ds/jsengine/`:
- `jsbench.c`: embeds QuickJS, loads the JS from an in-memory table through a module loader, runs `bench.js`, prints and (on the 3DS) writes `sdmc:/ff7-3ds/jsbench.txt`. The same file builds for the host and for the 3DS.
- `bench.js`: replays the fixtures with the project's own `runner/test/conformance/replay.js`, then times `mode()`, the debug overlay's six readers (14 reads) and one plan-executor step, on synthetic zero memory.
- `gen-embed.mjs`: writes the sources as C strings (`semantic/*.js` except the Node tool `sync-web.js`, the replay code, the fixture files, `bench.js`).
- `run-host.sh` and `test/jsbench-host.test.mjs`: the host build and its test.
- `ports/3ds/build.sh jsbench`: the `.3dsx`.

It needs no disc, no core and no BIOS, and reads no game data: the owner only starts it.

**Engine:** QuickJS, Fabrice Bellard and Charlie Gordon, MIT licence (GPL-compatible). Pinned in `ports/3ds/pins.env` (commit `1cbb32a0…`, version 2026-06-04), fetched by `build.sh fetch`, not vendored. Compiled unpatched; newlib needs three command-line shims (no `malloc_usable_size`, no `tm_gmtoff`, `int32_t` is `long`), listed in `build.sh`. Only one engine was tried (the budget allowed two).

## Host numbers (x86-64 cloud VM, one run; not the device)
| | |
|---|---|
| Fixtures | 100/100 in 17 ms |
| Parse and link all 25 modules (359 KB of JS including fixtures; `semantic/` alone is 265 KB) | 7 ms |
| `mode()` | about 14 µs a call |
| Overlay sample (6 readers, 14 reads) | about 62 µs a call |
| Plan executor step | about 3 µs a call |
| Engine heap after the run | 1.3 MiB allocated, 0.75 MiB in use |

| Build | Size | SHA-256 |
|---|---|---|
| `ff7-3ds-jsbench.3dsx` | 1,361,172 bytes (ELF text 1,345,548, of which 358,906 are the embedded JS) | `5e8db262c49b28c0a8120920dec28baa8883b74cd7476ba283eb3398f66441a3` (three builds, the same) |

## What the device run must show (Tier 3, rides on #321's run)
Copy `ff7-3ds-jsbench.3dsx` to `sdmc:/3ds/`, start it, wait for "result", press START, and send `sdmc:/ff7-3ds/jsbench.txt`. One minute, no disc.

Read the result against the 2 ms a frame that `notes/321-3ds-spike-app.md` reserves for the semantic layer and UI:
- **Fine:** the overlay sample costs under about 0.5 ms and `mode()` under about 0.1 ms. Use the JS engine; no C port of `semantic/`.
- **Tight:** up to about 1.5 ms. Usable if the port polls at 4–15 Hz, which `semantic/` already supports (#319), or runs the engine on another core.
- **Too slow:** more than that, or the load time is many seconds, or it runs out of memory. Port to C against the fixtures (#318, #360).

A guess, to be replaced by the measurement: an 804 MHz ARM11 running an interpreter is plausibly 30 to 60 times slower than this host, which would put the overlay sample at roughly 2 to 4 ms and `mode()` at about 0.5 ms. That would be "tight" to "too slow" for per-frame polling, and fine at a few polls a second. Much of the cost is probably the async readers (a promise per call), not the decoding; a synchronous read path in `semantic/` would be the first thing to try, as a separate issue, if the device confirms it.

## Not verified
- Anything on a 3DS: that the `.3dsx` starts, the timings, the memory use, the load time.
- QuickJS's behaviour under the three newlib shims (the time zone reads as UTC; nothing in `semantic/` uses dates).
- The stateful fixtures of #360 are not in the embedded set yet (that PR was open when this was written); adding them is a one-line change in `gen-embed.mjs` and `bench.js` once both are merged.
