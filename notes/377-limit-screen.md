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
### Attempt 1, step 1: `988992c`, tier2 check 154317400858 (177 pass, 0 fail)
| scenario | metrics |
|---|---|
| 46a vertical track | ovl_wait 61; line 0, stop2 0, wrap2 0 matches |
| 46b horizontal track | ovl_wait 61; line 0, stop2 0; **wrap2 1, 0x801D2378** |
| 46c savemap entries | lv1_c/b/t 1, ln1_c/b/t 1 (all pass) |
| 46d select | lv_s 0, ln_s 0, bar_s 0, menu_ovl 7, game_state 5, match 1 |

What this shows:
- **The opening cursor is a row of two entries that wraps**, moved by Right and Left. The only byte in the overlay window to follow Right, Right, Left, Left as 0, 1, 0, 1, 0 is 0x801D2378. If it is a MenuTable's column (+0x0A), the table starts at 0x801D236E. The labels of the two entries are not read.
- **Down and Up move no byte** through any searched sequence on the opening screen.
- **The New Game hypothesis holds for records 0–2:** the limit level (+0x0E) reads 1 and the learned bits (+0x22, u16) read 0x0001, and opening the screen changes neither. This is a check against an expected value, not a read of author-chosen values: the generator cannot write these fields (#384).
- **Two Circles on entry 0 change nothing in the savemap** (level, learned bits, limit bar, sample) and leave the Limit screen open (overlay 7, game state 5); a rerun matches.

## Attempt 1, step 2: acceptance and the entries' contents
- `47a-limit-command-cursor` (acceptance 1): the candidate reads 0 on opening, then after each press: Right 1, Right 0 (wrap), Left 1 (wrap), Left 0. Each value is waited for for at most 30 frames (the metric is the frame count). Checks: still on overlay 7; level, learned bits and sample unchanged; a rerun matches.
- `47b`/`47c-limit-entry<0|1>-track` (diagnostic): Circle on entry 0, or on entry 1 after Right, then Down, Down, Up, Up with 46a's three layout searches. They look for a list (levels or limits) behind each entry.

## Limits
- **Acceptance 3 (changing the level by pad) needs a level other than 1 to be learned.** The generator cannot write one. That needs a generator extension: optional `limitLevel` and `limitLearned` per character in `harness/schema/save.schema.json` and `runner/savegen/`, which is a full-class change outside this contract. It is filed as a follow-up.

### Attempt 1, step 2: `83feebd`, tier2 check 154348863402 (180 pass, 0 fail)
| scenario | metrics |
|---|---|
| 47a command cursor | ovl_wait 61, w0 1, w_r1 1, w_r0 1, w_l1 1, w_l0 1, match 1 |
| 47b entry 0 track | line 0, stop2 0; **wrap2 1, 0x801D2367** |
| 47c entry 1 track | line 0, stop2 0; **wrap2 1, 0x801D238B** |

46a–46d report metrics identical to `988992c`, field for field (their determinism run).

What this shows:
- **`limitCommandCursor` (0x801D2378) is confirmed:** it reads 0 on opening, and Right, Right, Left, Left read 1, 0, 1, 0, each on the first frame after the press. A rerun matches.
- **Behind each entry is a list of two rows that wraps on Down and Up:** 0x801D2367 behind entry 0 and 0x801D238B behind entry 1. Each was found by one search only and is not promoted. With the command byte, they sit like three consecutive MenuTables 0x12 apart: 0x801D235C (row at +0x0B → 0x801D2367), 0x801D236E (column at +0x0A → 0x801D2378) and 0x801D2380 (row at +0x0B → 0x801D238B). That fits the #216, #244 and #351 layouts, but it is a hypothesis. What the two rows are is not read. One guess is level 1's two limits, of which only the first is learned.

## Promoted (`semantic/addresses.js`, synced to `web/js/semantic/`, `addresses.json` regenerated)
- `limitCommandCursor` (0x801D2378, s8, confirmed by save-boot-47a).
- `characterLimitLevel` (record + 0x0E, u8, stride 0x84, 9 records) and `characterLimitLearned` (record + 0x22, u16), both confirmed by save-boot-46c. They were checked against the expected New Game values, not author-chosen ones, and the meanings say so. `runner/test/unit/semantic.test.js` adds the three names to its confirmed list.

## Follow-ups
- #384: the save generator writes the limit level and learned limits, so a level change by pad can be shown (acceptance 3 in full).
- A native Limit panel: what the two entries and their lists are, then the panel.
