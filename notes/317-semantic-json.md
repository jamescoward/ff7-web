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
Sweep: every module-level `const` in `semantic/*.js` (`grep -n "^const " semantic/*.js`)
plus literals inside functions. The first pass missed module-private constants; the
reviewer caught them (PR #333, first verdict FAIL). Now exported:
- `save-screen.js`: the PS1 memory-card layout used by `cardSaveFiles` is `MEMORY_CARD`
  (frozen; includes the "MC" header as `magic`).
- `inventory.js`: `ITEM_QUANTITY_MASK` (0x7f) and `MATERIA_ID_MASK` (0xff).
- `game-text.js`: the character table, enough to decode text from the JSON alone:
  `TEXT_ASCII` (0x00-0x5E, byte + 0x20), `TEXT_HIGH_FIRST` and `TEXT_HIGH` (0x60-0xD3),
  `TEXT_SPECIAL` (was a Map; now a frozen object keyed by byte, the Map is built from it),
  `TEXT_NAME_VARS` and `TEXT_COLOURS` ranges. A unit test decodes every byte from the JSON
  and compares with `decodeFf7Text`.
- `walkmesh.js`: `TALK_Z` (256; equals `nearby.js`'s `TALK_Z_LIMIT`, tested). Not imported
  from nearby.js because walkmesh.js is copied to `runner/semantic/` on its own.
- `layer.js`: the game-state values (`FIELD_GAME_STATE`, `BATTLE_GAME_STATE`,
  `WORLD_GAME_STATE`, `MENU_GAME_STATE`, `MOVIE_GAME_STATE`, `FIELD_SETTLED`),
  `NAME_ENTRY_EVENT_CMD`, `ITEM_PAGES`, `CHARACTER_RECORDS` (9, the record count; renamed
  `CHARACTER_RECORD_COUNT` by #334, which also exports `PARTY_SLOT_EMPTY` (0xFF); not
  `addresses.js`'s layout object of the same name), `RAM_START`/`RAM_END`,
  `BATTLE_LIST_OF_WIDGET`.

Left private, on purpose:
- `addresses.js`'s builder constants (`ACTIVE_CHARACTERS`, `WINDOW_DATA`, the `*_SOURCE`
  strings, entry lists, ...): they only build `ADDRESS_TABLE`, whose entries already carry
  every resulting address, stride and provenance string in `addresses.json` (#290).
- Small helpers (`isInt`, `hex`, `u16`, `clamp01`, ...), `menus.js`'s `SC` path helper,
  `battle-panel.js`'s `HIDDEN` (a UI result shape), `layer.js`'s `DECODERS` (functions),
  `sync-web.js`'s paths: not FF7 knowledge.

Literals left in functions are generic (0/1, bit shifts from exported widths).

## Not copied to web/
The JSON files are not synced to `web/js/semantic/` (the web reads the JS). The JS sync
copies (`web/js/semantic/`, and `runner/semantic/` for game-text.js and walkmesh.js)
change with the refactor, as `sync-web.js --check` requires.

## Tests
`runner/test/unit/semantic-json-modules.test.js` (new): stale() is empty; `--check` exits 0;
`stale(dir)` names drifted and missing files; coverage of semantic/; per-module round-trip (every kept export equals the JSON, `_leftOut`
is exactly the functions); key tables present; moved constants keep their values and
`cardSaveFiles`/`decodeItem`/`decodeMateria` behave the same on synthetic inputs; game-text.json alone decodes like `decodeFf7Text`; `TALK_Z` equals `TALK_Z_LIMIT`.
