# Conformance fixtures for `semantic/` (#318)

Language-neutral test cases for the pure decoders in `semantic/`. A later port
(for example the C one under `ports/`, `docs/ARCHITECTURE_SURVEY.md` §8) reads
the same files and must produce the same outputs. Today they are also
regression tests for the JS (`runner/test/unit/conformance.test.js`).

Regenerate after a decoder or the address table changes, and check:

```sh
node tools/conformance/generate.js           # write every <group>.json and stateful/<group>.json
node tools/conformance/generate.js --check   # exit 1 if any file is stale
```

## Game data

Every byte is **synthetic**: values picked by hand in
`tools/conformance/generate.js` and placed at the addresses of the shipped
address table (`semantic/addresses.json`). Nothing comes from a RAM dump, save
state, snapshot or Tier 2 result. The expected outputs are what today's JS
returns for those bytes.

## Format (version 1)

One JSON file per group (`mode`, `field`, `party`, `inventory`, `battle`,
`menus`, `window-colors`):

```json
{
  "format": 1,
  "group": "mode",
  "generatedBy": "tools/conformance/generate.js",
  "exe": "<SHA-1 of the boot executable the address table is for>",
  "cases": [ ... ]
}
```

Two kinds of case.

**`"kind": "layer"`**: a reader of the semantic layer (`createSemantic` in
`semantic/layer.js`, built over the address table for `exe`, so its hash gate
is on).

```json
{
  "id": "mode-movie-advancing",
  "kind": "layer",
  "call": "mode",
  "args": [],
  "steps": [
    { "frame": 1000, "mem": [["0x8009c560", "0100"], ["0x80071740", "64000000"]], "expect": { ... } }
  ]
}
```

- Memory starts as all zeros: any byte no step writes reads `0x00`.
- Each step first applies its `mem` writes, in order, then calls
  `call(...args)` once, and the result must equal `expect`. Writes persist into
  later steps. One layer serves all the steps of a case, so state a reader
  keeps between calls (`mode()`'s movie window) carries over.
- `mem` is a list of `[address, bytes]`: `address` is the PS1 address the
  decoder passes to `readMem` (KSEG0, `0x80000000`-based), as 8 lower-case hex
  digits after `0x`; `bytes` is lower-case hex, two digits per byte, stored
  from `address` upward. Multi-byte values are little-endian, as in PS1 RAM.
- `frame` is the backend's frame number for that call (`backend.frame`), or
  `null` when the backend gives none. Only `mode()` uses it.

**`"kind": "pure"`**: a pure function of a `semantic/` module, no memory.

```json
{ "id": "decode-item-weapon", "kind": "pure", "module": "inventory", "call": "decodeItem", "args": [3714], "expect": { ... } }
```

`module` is the file name in `semantic/` without `.js`; `args` and `expect`
are plain JSON.

### Comparing outputs

`expect` is the JS result as JSON: object key order does not matter; a field
the JS leaves `undefined` is absent; numbers are plain JSON numbers
(`partyGauges` fractions are IEEE-754 doubles, `value / max` clamped to
0..1). A layer reader returns `{ value, confirmed, reason? }`
(`semantic/layer.js`, top comment).

## Coverage

| Group | Calls |
|---|---|
| `mode` | `mode()` (every labelled `gameState`, previous mode, movie detection over frames), `naming()` |
| `field` | `fieldId()`, `playerPosition()`, `menuCursor()`, `dialogue()` (windows 0–3, choice row), `nearby()` |
| `party` | `party()`, `partyHp()`, `partyStatus(slot)` (field and battle), `partyGauges` |
| `inventory` | `inventory()`, `materia()`, `equipment(slot)`, `decodeItem`, `decodeMateria` |
| `battle` | `battleInput()`, `battleList()`, `battleListEntries(list, actor)`, `battleListIndex` |
| `menus` | `itemScreen()`, `equipScreen()`, `equipCursors()`, `materiaCursors()`, `partyPick()`, `saveScreen()` |
| `window-colors` | `windowColors()`, `decodeWindowColors` |

Left out:

- `activateSemantic`, `sha1Hex`, `bootExeSha1`: they hash the disc's boot
  executable, which can't be built from synthetic bytes (#319 covers a pure
  SHA-1 gate).
- `evaluateGate` with a wrong hash: every case here runs with the gate on.
- `cardSaveFiles` (memory card directory): not a memory decoder over
  `readMem`; its unit tests cover it.
- The menu planner (`planCursorMove`, the plan executor), the naming plan and
  the tap gates are not in these groups: they are in the stateful fixtures
  below (#360).

Confirmation (`confirmed`) follows each entry's `status` in the shipped table,
so a table change that confirms an entry makes these files stale; regenerate
them in the same PR.

## Stateful fixtures (`stateful/`, #360)

The files in `stateful/` cover the parts of `semantic/` that keep state between
calls or depend on the frame the caller asks on. They need no memory and no
address table: every input is in the case.

| File | Calls |
|---|---|
| `stateful/plan-executor.json` | `planner.js`: `planCursorMove(planArgs)`, then `createPlanExecutor(plan).step(frame, cursor)` |
| `stateful/naming-plan.json` | `controls.js`: `namingPressAt(f)`, `namingPressAt(f, action)` |
| `stateful/tap-gates.json` | `equip-screen.js`: `equipTapAllowed(state, row)`, `equipV2TapAllowed(state, slot, index)`; `materia-screen.js`: `materiaTapAllowed(state, column, slot)` |

Each file has the same head as above without `exe` (`format` 1, `group`,
`generatedBy`, `cases`). It is plain JSON; each step is written on one line.
The cases are defined in `tools/conformance/stateful.js` and replayed in JS by
`replay-stateful.js` (`runner/test/unit/conformance-stateful.test.js`).

All inputs are **synthetic**. The cursor reads of an executor case come from a
small made-up game model in the generator (a press moves a row counter), and
the gate states are values picked by hand. Nothing comes from the game.

Every case has:

- `id`: unique across the stateful files.
- `kind`: `"executor"` or `"calls"`.
- `note`: what the case shows. For people; a replayer ignores it.
- `every`: the poll rate the steps were written at: a step every `every`
  frames (1, 4 or 15), or `null` for a case not written at a rate. Each
  stepped scenario is there three times, as `<name>-every-1`, `-every-4` and
  `-every-15`. A replayer does not need `every`: each step carries its own
  `frame`.
- `steps`: the calls to make, in order.

### `"kind": "executor"`

```json
{
  "id": "exec-done-every-4",
  "kind": "executor",
  "every": 4,
  "planArgs": { "from": 0, "to": 3, "rows": 8 },
  "plan": { "from": 0, "to": 3, "rows": 8, "wraps": false, "skips": false,
            "timing": { "hold": 4, "settle": 30, "gap": 8 },
            "steps": [ { "button": "down", "mask": 32, "expect": 1 }, ... ] },
  "steps": [
    { "frame": 1, "cursor": 0, "expect": { "mask": 32, "state": "running" } },
    { "frame": 5, "cursor": 1, "expect": { "mask": 0, "state": "running" } },
    ...
  ]
}
```

To replay a case:

1. Call `planCursorMove(planArgs)`. `planArgs` holds `from`, `to`, `rows` and,
   when not the default, `wraps` (default `false`), `axis` (`"vertical"`,
   the default, or `"horizontal"`), `skips` (default `false`) and `timing`
   (any of `hold`, `settle`, `gap`; a missing one takes its default: 4, 30,
   8). The result must equal `plan`. In `plan.steps`, `button` is `"up"`,
   `"down"`, `"left"` or `"right"`, `mask` is its pad bit (up 16, down 32,
   left 64, right 128: `PLAN_PAD`), and `expect` is the row the cursor should
   read after that press.
2. Make **one** executor from that plan. It serves all the steps of the case.
3. For each step, in order, call `step(frame, cursor)` once. `frame` is an
   integer: the number of the game frame that just ended. `cursor` is the row
   read from memory at the end of that frame, an integer, or `null` when the
   read failed. The result must equal `expect`.

`expect` is `{ mask, state }`, plus `error` when `state` is `"failed"`:

- `mask`: the pad bits to hold from the next frame on (0: nothing held).
- `state`: `"running"`, `"done"` or `"failed"`.
- `error`: `{ reason, step, expected, actual, frame }`. `reason` is one of
  `"start"`, `"moved"`, `"stuck"`, `"unread"`, `"frame"` (see
  `createPlanExecutor` in `semantic/planner.js`). `step` is the index in
  `plan.steps` of the press being run. `expected` and `actual` are rows, or
  `null`. `frame` is the frame number of the call that stopped the executor.

Every case goes on for at least one step after the executor stops: those
steps must return the same result as the step that stopped it (its `error.frame`
does not change).

The executor counts **frames, not calls**. `frame` values are the only clock: a
replayer must not assume a step is one frame. In the `-every-4` and
`-every-15` cases the frame number rises by 4 or 15 a step; three cases have
uneven or repeated frame numbers (`every` is `null`). The same frame number
twice is allowed; a lower one than the call before fails with `"frame"`. The
cursor values at different rates are different inputs (a caller that asks
less often holds a button longer and sees the cursor later), so a scenario
can stop on a different frame at each rate. What the phases mean:

- **start**: the first read must be `plan.from`. Unread steps wait.
- **hold**: the press's mask is returned until `timing.hold` frames have
  passed since the step that started it. Reads are ignored.
- **settle**: mask 0. The cursor is checked on each step for up to
  `timing.settle` frames after the release.
- **gap**: mask 0 for `timing.gap` frames after the cursor arrived, then the
  next press starts. With `gap` 0 the next press starts on the arriving step.
- **`"unread"`**: the read failed for `timing.settle` frames in a row at the
  start or while settling, counted from the frame number of the first failed
  read. A failed read in a gap or while a button is held is not counted.

Covered: a plain run (`done`), a late cursor, a wrapping list, the horizontal
axis, `gap` 0, a custom timing with a clock that starts at 5000, an empty
plan, unread reads that do not time out (at the start, in a gap), `skips`
plans, and every failure reason: `start`, `unread` (at the start, while
settling, on the settle bound), `stuck`, `moved` (while settling, in a gap,
with `skips`), `frame`.

### `"kind": "calls"`

A pure function called once per step. Nothing is kept between steps.

```json
{
  "id": "equip-tap-every-15",
  "kind": "calls",
  "module": "equip-screen",
  "call": "equipTapAllowed",
  "every": 15,
  "steps": [
    { "frame": 91, "args": [ { "open": false, "framesOpen": null, ... }, 0 ], "expect": { "ok": false, "reason": "closed" } },
    { "frame": 106, "args": [ { "open": true, "framesOpen": 6, ... }, 0 ], "expect": { "ok": false, "reason": "settling" } },
    ...
  ]
}
```

- `module` is the file name in `semantic/` without `.js`; `call` is the
  function's name.
- For each step, call `call(...args)`. `args` is the full argument list as
  plain JSON. A field that is absent from an object, or `null`, is a value
  the caller could not read.
- A step has either `expect` (the result must equal it, compared as in
  "Comparing outputs" above) or `throws` (the call must reject its input; in
  JS it throws an error with that name, `"RangeError"`).
- `frame` is the frame the call is made on, or `null` when the case is not
  about time. The function does not take it: anything that depends on the
  frame is already in `args`. It is there so a replayer that keeps its own
  frame counter can check it against `args`.

**Naming plan** (`naming-plan.json`). `namingPressAt(f)` gives the buttons to
hold on frame `f` of a run (0 on the frame of the first press): a list of pad
button names, or `null` for nothing held. `args` is `[f]`, and `frame` equals
`f`. With one argument the action is the default, `NAMING_ACTIONS.useDefault`
in `semantic/controls.js`: `sequence` `[["start"], ["circle"]]`, `hold` 4,
`every` 30. The `naming-action-*` cases pass a made-up action as the second
argument, `{ sequence, hold, every }`: group `floor(f / every) mod n` of the
`n` in `sequence` is held on frames with `f mod every < hold`. The answer
depends only on `f`, so the three rates sample the same pattern.

**Tap gates** (`tap-gates.json`). Each gate returns `{ ok, reason }`: `ok`
`true` with `reason` `null`, or `ok` `false` with the first check that failed.
The `state` argument's fields are described at each function in
`semantic/equip-screen.js` and `semantic/materia-screen.js`.

- `<gate>-every-<N>`: a made-up screen that opens on frame 100, asked from
  frame 91 on. Before it opens, `state.open` is `false` and `framesOpen` is
  `null`; from frame 100, `open` is `true` and `framesOpen` is
  `frame - 100`. The gate must say `"closed"`, then `"settling"`, then allow
  the tap on the first step with `framesOpen >= 120` (`EQUIP_SETTLE_FRAMES`,
  `MATERIA_SETTLE_FRAMES`): frame 220 at every rate that asks on it, else the
  first step after it.
- `<gate>-rules`: one call per step, `frame` `null`: every `reason` the gate
  can give, then a run of calls that each fail one check fewer than the call
  before, which fixes the order the checks are made in.

### Left out of the stateful fixtures

- A frame number that is not an integer (JS fails it with `"frame"`), and
  non-integer rows, slots and frame counts: a port with integer types cannot
  be given them.
- `planCursorMove` with bad input (it throws `RangeError`), and `planFrames`.
- The plans built on `planCursorMove` (`equipSlotPlan`, `equipListPlan`,
  `materiaColumnPlan`, `materiaRowPlan`, `materiaListPlan` and any other
  caller of it) and the outcome readers (`equipOutcome`,
  `equipV2Outcome`, `materiaEquipOutcome`). Their unit tests cover them.
- `NAMING_ACTIONS.useDefault.timeout`: `namingPressAt` does not read it; the
  caller stops the run.
