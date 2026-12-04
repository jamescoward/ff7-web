# #317: the remaining semantic tables as JSON

Groundwork for a native frontend (`docs/ARCHITECTURE_SURVEY.md` §8), following #290.

## What is exported
`node tools/semantic-json/export.js` now writes one `semantic/<module>.json` for every
`semantic/*.js` module that has at least one export JSON can hold (tables, layouts,
enums, constants). Each file has `_about`, `_leftOut` (the functions and classes, which
JSON cannot hold), then the exports in sorted order. `--check` exits 1 and names the
stale files when any differs. `semantic/addresses.json` is byte-identical to #290's.

Modules with a file (`MODULES` in the exporter): addresses, battle-lists, bin-gzip,
controls, equip-screen, game-names, game-text, inventory, item-screen, layer,
materia-screen, menus, nearby, party-gauges, planner, regions, save-screen, walkmesh.

Modules without one (`MODULES_WITHOUT_DATA`, each with its reason):
- `battle-panel`, `menu-panel`: functions only; their rows come from `MENUS` (menus.json).
- `window-colors`: functions only; the savemap layout it decodes is in addresses.json.
- `sync-web`: a Node build tool, not FF7 knowledge.

A unit test fails if a new `semantic/*.js` module is in neither list.

## Constants moved into exports (no behaviour change)
A sweep for literals inside functions found two groups of FF7/PS1 facts not yet exported:
- `save-screen.js`: the PS1 memory-card directory layout used by `cardSaveFiles`
  (was six module-private consts) is now `MEMORY_CARD`, a frozen object.
- `inventory.js`: the item quantity mask (0x7f) and materia ID mask (0xff) are now
  `ITEM_QUANTITY_MASK` and `MATERIA_ID_MASK`.

Other literals left in functions are generic (0/1, `Number.isInteger` guards, bit
shifts derived from exported widths). `battle-panel.js`'s `HIDDEN` is a UI result shape,
not FF7 knowledge.

## Not copied to web/
The JSON files are not synced to `web/js/semantic/` (the web reads the JS). The JS sync
copies of `inventory.js` and `save-screen.js` change with the refactor, as
`sync-web.js --check` requires.

## Tests
`runner/test/unit/semantic-json-modules.test.js` (new): stale() is empty; `--check` exits 0;
coverage of semantic/; per-module round-trip (every kept export equals the JSON, `_leftOut`
is exactly the functions); key tables present; moved constants keep their values and
`cardSaveFiles`/`decodeItem`/`decodeMateria` behave the same on synthetic inputs.
