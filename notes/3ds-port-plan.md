# 3DS port (P1): plan after the review of 2026-12-15

The owner asked for a review of the P1 plan (chat, 2026-12-15). This note records the gaps found and the issue that covers each. Nothing here is a measurement: nothing has run on a 3DS or in a 3DS emulator yet.

## Where P1 stands
- **Done (no device):** `semantic/` as JSON (#317, #334), conformance fixtures for the decoders (#318), frame-based timing and no browser dependencies (#319), the reproducible core cross-build (#320), and the spike `.3dsx` build (#321, build half).
- **Waiting for the owner:** the on-device run of #321 (after 2026-12-22).
- **Approved by the owner (2026-12-15):** the CI job, #342.

## Gaps and where they went

| Gap | Covered by |
|---|---|
| No numbers behind "full speed with headroom" | #357: a thresholds table in `notes/321-3ds-spike-app.md` before the run |
| The spike measures only the core's defaults; every retest is a device round trip | #357: option presets from the SD card, cycled with a button |
| Audio output isn't in the measured budget | #357: ndsp output with a run-time toggle |
| The scene list misses the heavy cases (world map, summons) and there is no quick way to reach them | #357: load the owner's own memory card; longer checklist |
| Nothing has run anywhere before the single device session | #358: emulator smoke test (boot, both screens, colour order, orientation) |
| No CI for the port, so it can break when `semantic/` or the pins change | #342 |
| How `semantic/` reaches the device is undecided (about 5,500 lines of JS) | #359: try the JS unchanged in a small engine; the fallback is a C port checked by the fixtures |
| The fixtures don't cover the stateful parts (plan executor, naming plan, tap gates) | #360 |
| Nothing planned after the go/no-go | #361 (frontend skeleton), #362 (bottom-screen design), #363 (memory card exchange); all blocked on a "go" |
| One dynarec path: the Luma3DS probe is a hypothesis, and the interpreter is probably too slow | recorded on #361 as an open decision (`.cia` build), to settle from the #321 result |
| Planner speed: fast input replay may not exist on the device (`docs/ARCHITECTURE_SURVEY.md` §8) | #362 |

## How semantic/ reaches the device
Two routes, to be decided by #359 and the #321 numbers:
1. **The JS, unchanged, in an embedded engine.** One source of FF7 knowledge with no second implementation to keep in step. The costs are engine size, heap, and CPU per frame, all unmeasured.
2. **A C port.** It must pass the conformance fixtures (#318, #360) and read the generated JSON, and it never keeps its own addresses or decoders (§8). It costs a rewrite, and every later `semantic/` change is made twice.

Until that is decided, don't start a C port of anything beyond what the spike needs.

## Order of work
1. Before the owner's run: #357 and #358 (so one device session answers as much as possible), then #359 if it fits, so its device timing can ride on the same run.
2. Any time: #360, #342.
3. After a "go" on #321: #361, then #362 and #363.
4. After a "no-go": stop the port (`docs/PHASE0.md`, P1 stop condition) and close #361–#363.

Port issues still take their turn in the queue and don't displace iPhone work (§8, "iPhone first"). The exception is step 1, which has a date: the owner returns after 2026-12-22.
