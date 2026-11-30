# #287 part 1: the menu window's corner colours

## Source claim
Xeeynamo/ff7-decomp@33ce78c (reference only, no code copied; AGPL, and its maintainers forbid LLM-written contributions, so it is only read for facts):

- `include/game.h`: `SaveHeader.menu_color[NUM_MENU_COLOR]`, `NUM_MENU_COLOR` = 12, "4 corners x RGB". It is the last header field, and the header is 0x54 bytes, so it sits at savemap +0x48..+0x53. The ff7-mods flat wiki savemap has the same 12 bytes before the character records at 0x54.
- `config/symbols.main.us.txt`: `g_MenuColors` = 0x80049208.
- `src/main/1CDA4.c`: a window background is one POLY_G4. Its vertices are top-left, top-right, bottom-left, bottom-right, coloured from `g_MenuColors[0..2]`, `[3..5]`, `[6..8]`, `[9..11]`.
- `src/menu/savemenu.c`: after a load, `g_MenuColors[i] = Savemap.header.menu_color[i]`; a save copies them back. `src/menu/title.c` sets them from each slot's header while the load screen draws it.
- Field scripts can read and write `g_MenuColors` (`src/field/field_opcodes.c`), so the live copy is what the reader reads.

## What was added
- Save generator: optional `windowColors` (4 × `{ r, g, b }`), written at savemap 0x0048 + 3 × corner (`runner/savegen/layout.js` `MENU_COLORS`, `harness/schema/save.schema.json`).
- `semantic/addresses.js`: `menuColors` (0x80049208) and `savemapMenuColors` (savemap + 0x48), u8 × 12, confirmed by save-boot-33a. `MENU_COLOR_CORNERS` names the corner order.
- `semantic/window-colors.js`: `decodeWindowColors(bytes)`, a pure function that returns four frozen corners or null.
- `semantic/layer.js`: `windowColors()` makes one 12-byte read of `menuColors`. It returns `value: null` unless the entry is confirmed, so part 2 keeps its default tokens until then.

## Tier 2 scenario
`save-boot-33a-window-colors` loads `harness/saves/disc1-md1stin-window-colors.json` (Cloud alone at md1stin) with author-chosen corners (200,16,40), (24,180,60), (90,30,210), (250,240,8). All 12 bytes differ, so a read in the wrong order or at a shifted address fails. After the field loads and 60 frames, it marks; it then opens the menu and waits 60 frames. The checks:
- all 12 `g_MenuColors` bytes equal the save's and are unchanged since the field mark;
- all 12 savemap header bytes equal the save's;
- a rerun matches.

Only frame counts, 1/0 and the first and last author-chosen bytes leave.

### Results
| run | commit | check run | result | 33a metrics |
|---|---|---|---|---|
| 1 | `d1f07c1` | 142179054798 | 131/131 pass | load_done 371, menu_wait 1, mc0_ok 1, mc11_ok 1, sv0_ok 1, mc0 200, mc11 8, match 1 |

The scenario passed, so every one of its 38 checks held:
- all 12 `g_MenuColors` bytes equal the save's, in order, and none changed from the field mark to the open menu;
- all 12 savemap header bytes equal the save's;
- a rerun from the same snapshot matches.

Both entries are now confirmed. A second run checks that the metrics are identical.

## Limits
- One save, one field. The default colours (a New Game) are not read: they would be game data, and the reader does not need them.
- Whether Config's own edits land in `g_MenuColors` is a source claim, not run. Driving Config is a later slice if part 2 needs it.
