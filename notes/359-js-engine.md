# #359: can `semantic/` run unchanged in a small JS engine on the 3DS?

Measured 2026-12-15 in a cloud session. Host results only; **nothing here has run on a 3DS**.

## Short answer so far
- **It runs, unchanged.** QuickJS loads every `semantic/*.js` module as shipped (ES modules, async readers) and reproduces all 182 conformance fixtures on the build host: the 100 of #318 and the 82 stateful ones of #360 (plan executor, naming plan, tap gates). No change to `semantic/` was needed.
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
| Fixtures | 182/182 in about 32 ms (100/100 in 17 ms before #360's were added) |
| Parse and link all 26 modules (691 KB of JS including fixtures; `semantic/` alone is 265 KB) | 7 to 9 ms |
| `mode()` | 8 to 14 µs a call (two runs) |
| Overlay sample (6 readers, 14 reads) | 36 to 62 µs a call |
| Plan executor step | 1.5 to 3 µs a call |
| Engine heap after the run | 1.3 MiB allocated, 0.75 MiB in use |

| Build | Size | SHA-256 |
|---|---|---|
| `ff7-3ds-jsbench.3dsx` | 1,693,788 bytes (ELF text 1,678,156, of which 691,458 are the embedded JS and fixtures) | `4be506fd08196c29e2407f5042953db5246fa01d1701a5b209da71e6fa054efc` (with #360's fixtures; it was 1,361,172 bytes, `5e8db262…41a3`, before) |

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
