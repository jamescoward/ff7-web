# Conformance fixtures for `semantic/` (#318)

Language-neutral test cases for the pure decoders in `semantic/`. A later port
(for example the C one under `ports/`, `docs/ARCHITECTURE_SURVEY.md` §8) reads
the same files and must produce the same outputs. Today they are also
regression tests for the JS (`runner/test/unit/conformance.test.js`).

Regenerate after a decoder or the address table changes, and check:

```sh
node tools/conformance/generate.js           # write every <group>.json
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
- `cardSaveFiles` (memory card directory) and the menu planners: not memory
  decoders over `readMem`; their unit tests cover them.

Confirmation (`confirmed`) follows each entry's `status` in the shipped table,
so a table change that confirms an entry makes these files stale; regenerate
them in the same PR.
