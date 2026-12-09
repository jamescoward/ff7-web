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
