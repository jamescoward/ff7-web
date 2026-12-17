# #377: Limit screen, game-state half (cursor and learned limits)

This follows #355 (`notes/355-order-limit-screens.md`): the Limit screen is `menuOverlay` 7, opened at the second Circle (a party pick comes first).

## Sources (facts only, no code copied)
- **Xeeynamo/ff7-decomp @ `33ce78c`** (reference only, AGPL): the LIMTMENU overlay is not decompiled, so the screen's cursors have no source. `include/game.h`, `SavePartyMember` (0x84-byte records from savemap 0x54): the limit level at **+0x0E** and `limit_learn` (u16) at **+0x22**. The wiki's "Character Record" agrees (limit level 1–4; learned limits, a bit per limit). Source claims until Tier 2 reads them.
- **The save generator writes neither field** (`runner/savegen/layout.js` writes the limit bar at +0x0F only), and `runner/savegen/` and `harness/schema/` are outside this issue's allowed paths. So the save's values are the New Game baseline's (the disc's initialization data). Hypothesis, as the game is commonly played: every character starts on limit level 1 with only the first level-1 limit learned, so the level reads 1 and the learned bits read 0x0001.
- How the screen is laid out has no source. Three layout hypotheses are searched (below).
- The save is #351's `harness/saves/disc1-md1stin-magic-party.json`: party Cloud, Barret, Tifa (records 0, 1, 2).

## Attempt 1: Tier 2 searches (`runner/test/unit/limit-scenarios.js`)
Each opens the Limit screen as 44a does (planned move to row 6, Circle every 60 frames until `menu_ovl` reads 7, 120 frames). Presses are 4 frames, then 30 frames before each mark.
- `46a-limit-cursor-vertical-track`: Down, Down, Up, Up. Searches the overlay window for three layouts (each `mayMiss`): `line` 0, 1, 2, 1, 0 (at least three rows the cursor moves onto, learned or not); `stop2` 0, 1, 1, 0, 0 (two entries, no wrap); `wrap2` 0, 1, 0, 1, 0 (two entries that wrap). A cursor that skips unlearned levels does not move, and all three miss.
- `46b-limit-cursor-horizontal-track`: Right, Right, Left, Left, with the same three searches.
- `46c-limit-savemap-entries` (acceptance 2): for records 0–2, the level reads 1 and the learned bits read 0x0001, each unchanged since before the screen opened; still on the Limit screen; rerun.
- `46d-limit-select` (acceptance 3, diagnostic): two Circles on the opening cursor. The change signs of Cloud's level, learned bits and limit bar since `l0` (expected 0: only level 1 is learned, so no other level can be set), and the raw `menu_ovl` and `game_state` afterwards.

Only frame counts, match counts, addresses, change signs and pass/fail leave the run.

## Results
_Pending the Tier 2 run on the first push._

## Limits
- **Acceptance 3 (changing the level by pad) needs a level other than 1 to be learned.** The generator cannot write one. That needs a generator extension: optional `limitLevel` and `limitLearned` per character in `harness/schema/save.schema.json` and `runner/savegen/`, which is a full-class change outside this contract. It is filed as a follow-up.
