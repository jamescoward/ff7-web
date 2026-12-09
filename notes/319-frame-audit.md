# #319: semantic/ against the 3DS limits (frame numbers, per-frame cost, no Web Crypto)

Groundwork for a native frontend (`docs/ARCHITECTURE_SURVEY.md` §8). Synthetic
memory only; nothing here reads or describes game data.

## 1. Frame numbers, not calls or wall time

Audit of every `semantic/` reader or helper that looks back over time or
waits (2026-12-09, `main` at fa926d0). Method: every module-level or closure
`let`/array/Map that outlives one call, every parameter named `frame`, `f`,
`framesOpen`, `since`, and every use of `hold`, `settle`, `gap`, `timeout`,
`every`. No module names a clock or timer (the purity test, #290, forbids
them).

| Where | What it looks back over | Clock | Result |
|---|---|---|---|
| `layer.js` `mode()` + `pushMovieSample` | movieFrame samples for the movie test | `backend.frame` (#146): the last `MOVIE_SPAN_FRAMES` frames | **confirmed**. Rate test: `semantic-movie-frames.test.js` (every 1/4/15 frames). Without a frame number it falls back to the last `MOVIE_WINDOW` calls; both backends (runner `backend.js`, web `backend.js`) give `frame`, and a native frontend must too (the fallback is documented in `mode()`). |
| `layer.js` `clearMovieWindow()` | resets the above | n/a | no clock |
| `planner.js` `createPlanExecutor().step(frame, cursor)` | press hold, settle, gap phases | caller's frame number (`frame - since`) | **confirmed** for hold, settle and gap |
| `planner.js` same, the `'unread'` timeout | consecutive unreadable cursor reads | **was calls** (`++unread >= settle`) | **fixed**: counts frames from the first unread one (`unreadFrom`). Only the start and settle phases count, as before. Stepped every frame the result is identical (tested); stepped every 4 frames it used to wait 4× as long. |
| `controls.js` `namingPressAt(f)` | which press group is held | caller's frame `f` | **confirmed**: a pure function of `f` (tested at 1/4/15) |
| `equip-screen.js` `equipTapAllowed`, `equipV2TapAllowed`; `materia-screen.js` `materiaTapAllowed` | `state.framesOpen` ≥ settle constants | caller's frame count | **confirmed**: pure, the caller passes frames (`web/js` counts them from `backend.frame`) |
| `equip-screen.js` tap schedule (`{ at, action }`), `*_SETTLE_FRAMES`, `*_LIST_FRAMES` | timing constants | frames | data only |
| `battle-panel.js`, `menu-panel.js`, `save-screen.js` `saveFileCursor`, `item-screen.js`, `battle-lists.js` | none | n/a | pure functions of one sample; they feed the executor above |
| `walkmesh.js`, `nearby.js`, `regions.js`, `window-colors.js`, `party-gauges.js`, `inventory.js`, `game-text.js`, `game-names.js`, `bin-gzip.js`, `menus.js`, `addresses.js` | none | n/a | no state across calls |

Outside `semantic/` (not in scope, listed so a port knows): `web/js`
panels step the executor once per new `backend.frame` (`battle-panel.js`
skips a repeated frame); the overlay polls `mode()` at 4 Hz, which #146 made
safe.

Test: `runner/test/unit/semantic-poll-rate.test.js` (executor timeouts and
the naming plan at every 1, 4 and 15 frames). A mutation check with the old
executor fails its "never reads" case (stopped on frame 117 instead of 33
when stepped every 4 frames).

## 2. Per-frame cost

`runner/test/unit/semantic-read-budget.test.js` counts `readMem` calls and
bytes against a fake backend (synthetic image, gate on). Measured on
2026-12-09 and recorded as the budget:

| Work | Calls | Bytes |
|---|---|---|
| `mode()` (gameState, prevGameState, movieFrame) | 3 | 8 |
| Debug overlay sample (`web/js/overlay-state.js` `sampleState`: mode, fieldId, playerPosition, menuCursor, party, partyHp) | 14 | 30 |

The same in field, battle, world and menu, and `mode()` costs the same on
every frame when polled every frame (the movie window adds no reads). The
test fails if either number rises, and also if it falls without the budget
being lowered (so the next rise is caught). A planted extra read per call
fails it. 17 reads of 38 bytes a frame is far below anything that matters
on a New 3DS; the point is to notice growth.

## 3. No Web Crypto

`semantic/sha1.js` is an original SHA-1 from FIPS 180-4 §6.1 (GPL-2.0-or-
later, like the rest of the project; no code taken from elsewhere).
`layer.js` `sha1Hex` calls it, keeping its async signature for
`bootExeSha1`, `activateSemantic` and `web/js/disc-gate.js`. The purity
test now has no exceptions (and asserts that). Known answers: FIPS 180's
"abc", the 448- and 896-bit messages, one million "a", and agreement with
`node:crypto` at every length 0..200 and around 1 KiB and 64 KiB block
boundaries. The existing gate tests in `semantic.test.js` pass unchanged.

Speed: about 300 KB hashes in well under a second in Node (measured in the
`300_001`-byte case of the unit test); the PS1 boot executable is of that
order. Not measured on an iPhone; the gate runs once per disc import.

`tools/semantic-json/export.js` lists `sha1` among the modules with no JSON
(functions only, not FF7 knowledge), as its unit test requires.
