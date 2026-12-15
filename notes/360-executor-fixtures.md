# #360: conformance fixtures for the executor, the naming plan and the tap gates

Written 2026-12-15 in a cloud session. Tier 1 only; no device and no game data.

## What #318 already covered
The seven groups in `runner/test/conformance/` (`mode`, `field`, `party`, `inventory`, `battle`, `menus`, `window-colors`) hold two kinds of case: `layer` (a reader of `createSemantic` over synthetic memory) and `pure` (a pure decoder). The only state carried between steps is `mode()`'s movie window.

None of them calls `planner.js`, `controls.js`, or the tap gates in `equip-screen.js` and `materia-screen.js`. The #318 README listed "the menu planners" as left out. The `menus` group has `equipScreen()`, `equipCursors()` and `materiaCursors()`, which are the memory readers a gate's `state` is built from, not the gates.

## What this adds
Three files in `runner/test/conformance/stateful/`, written by `node tools/conformance/generate.js` (cases in `tools/conformance/stateful.js`) and replayed by `runner/test/conformance/replay-stateful.js`:

| File | Cases | Steps |
|---|---|---|
| `plan-executor.json` | 63 | 20 scenarios at 3 poll rates, 3 hand-written frame sequences |
| `naming-plan.json` | 7 | default action and a made-up action at 3 rates, 1 bad-frame case |
| `tap-gates.json` | 12 | per gate: opening and settling at 3 rates, 1 rules case |

Two new case kinds, described in `runner/test/conformance/README.md`: `executor` (one executor per case; each step is a frame number, a cursor read and the expected `{ mask, state, error? }`; the case also holds `planArgs` and the expected `planCursorMove` plan) and `calls` (a pure function called once per step, with the frame, the arguments and the expected result or error).

## Choices
- **A subdirectory.** The #318 test (`conformance.test.js`) reads every `*.json` in `runner/test/conformance/`, requires kind `layer` or `pure`, and compares the file list with `build()`. A new kind there would fail it, and existing tests may not change. So the new files are in `stateful/`, `build()` is unchanged, and `buildStateful()` is separate. The CLI writes and checks both sets.
- **One step per line.** A gate asked every frame over its 120-frame settle is 132 steps with the whole state in each. The three files are about 280 KB.
- **The cursor reads are inputs.** The generator makes them with a made-up game (a press moves a row counter after a set lag), so a port replays the steps and needs no game model. The reads differ by poll rate, so a scenario can stop on a different frame at each rate; the expected values are per case.

## Left out
Listed in the README: non-integer frames and rows, `planCursorMove` bad input, `planFrames`, the screen plans built on `planCursorMove`, the outcome readers, and the naming action's `timeout` (the caller applies it, not `namingPressAt`).

## Tests
```sh
node tools/conformance/generate.js --check
node --test runner/test/unit/conformance-stateful.test.js
```
The test replays every case, plants wrong expected values in each kind (and wrong inputs), and runs the CLI's `--check` on a temporary copy, fresh and with a planted change in a stateful file.
