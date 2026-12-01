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
| 2 | `81f00d6` | (not recorded here) | pass | identical to run 1 (as reported in the part 1 closing comment on #287) |

The scenario passed, so every one of its 38 checks held:
- all 12 `g_MenuColors` bytes equal the save's, in order, and none changed from the field mark to the open menu;
- all 12 savemap header bytes equal the save's;
- a rerun from the same snapshot matches.

Both entries are now confirmed. A second run checks that the metrics are identical.

## Limits
- One save, one field. The default colours (a New Game) are not read: they would be game data, and the reader does not need them.
- Whether Config's own edits land in `g_MenuColors` is a source claim, not run. Driving Config is a later slice if part 2 needs it.

# #287 part 2: the menu theme in the player's colours

## What it does
With the Labs flag `menu-theme` on (off by default, `tier3-deferred`) and the semantic gate open, `web/js/menu-theme.js` polls `layer.windowColors()` once a second. It only reads memory, and which bytes are read and which corner is which come from `semantic/` (part 1).
- **Confirmed reading:** each corner is fitted for contrast (below). `<html>` gets `data-menu-colors`, the corner tokens `--ffw-tl`, `--ffw-tr`, `--ffw-bl` and `--ffw-br`, `--ffw-top` and `--ffw-bottom` (the means of the top and bottom pairs), and `--ffw-window-image`. That image is a 32×32 PNG of the four corners. `css/app.css` stretches it over every `.ff-window` (`:root[data-menu-colors] .ff-window`), with the plain gradient underneath.
- **No reading** (unconfirmed, null or malformed), the gate closing or the flag going off: all of that is removed and the #285 default tokens apply. A read that throws or returns no value keeps whatever is on screen.
- An unchanged reading is not redrawn.

## Decisions (agent defaults, Trip mode rule 11)
- **Shading:** source claim from part 1: the window is one shaded quad (POLY_G4) with vertices top-left, top-right, bottom-left and bottom-right. The console draws a four-point quad as two Gouraud triangles, (TL, TR, BL) and (TR, BL, BR), so the image is shaded the same way and the triangles meet on the TR–BL diagonal. CSS gradients can't express that, so it is a small canvas image. The browser smooths it when stretching it. The 32×32 size is a default.
- **Contrast fit:** the player's colours can be light (white is allowed in Config). Each corner is scaled towards black with its hue kept, by the smallest step that gives the text, accent and muted tokens 4.5:1 and the disabled token 3:1, the same promise as #285. Dark colours pass through unchanged. A linear mix of fitted corners is never lighter than its lightest corner, so the fit covers every pixel (unit test).
- **Rows stay as in #285** (blue `--ffw-row` and so on). Deriving the row colours from the player's corners is possible later work, not part of this issue.
- **Where the code lives:** the shading and the fit are rendering, not FF7 knowledge, so they are in `web/js/menu-theme.js`. The FF7 facts (address, byte order, corner order) stay in `semantic/` from part 1.
- **Without a canvas** (`makeImage` returns null), `data-menu-colors` is `gradient` and only the fitted top/bottom gradient is used.

## Tests (Tier 1)
- `web/test/menu-theme-colors-unit.test.js` (Node): corner validation; the fit (dark kept, light darkened just enough, hue kept); the shading (exact corners, the diagonal split, edges); every pixel of a fitted quad passes; the poll (applies, no redraw on an unchanged reading, clears on unconfirmed, keeps on a failed read, flag off reads nothing, the gate opening and closing, the no-canvas fallback).
- `web/test/menu-theme-colors-browser.test.js` (Chromium + WebKit): a fake reading drives all six panels' backgrounds (image plus gradient); the decoded image's corner pixels are the fitted corners; light colours are fitted to the contrast targets; no reading leaves the computed state as before; flag off changes nothing; switching the flag off restores everything.
- The existing `menu-theme-browser.test.js` and `iphone-profile.test.js` are unchanged.

## Not verified
- On a real iPhone (Tier 3, deferred), including how Safari smooths the stretched 32×32 image.
- With the real game: part 1's Tier 2 scenario proves the reading. The UI is only tested with fake readings here, and no Tier 2 run drives the theme.
