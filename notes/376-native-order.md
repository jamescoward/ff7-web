# #376: native Order panel

Follows #355 (`notes/355-order-limit-screens.md`): Order loads no overlay (`menuOverlay` stays 0); from the Order row, Circle enters the party column, Circle picks a member, and Circle on the same member toggles that member's row (`characterRow`, confirmed for record 0 only).

## Decision (agent default, Trip mode rule 11): the Order-open signal
No overlay id marks the Order screen, and the main menu (`SysMenuShow`) is not decompiled, so no source names a state byte. The track-check windows (`runner/format2.js`) do not reach the main executable's data, and adding one is outside this issue's paths. The panel therefore tracks the party-column focus as its own state, as the issue allows: it shows while the main menu is open (`gameState` 5, `menuOverlay` 0) with `menuCursor` on the Order row, and it knows the focus only from its own presses. See "Panel" below once written.

## Sources (facts only, no code copied)
- Xeeynamo/ff7-decomp @ `33ce78c` (reference only, AGPL): `config/symbols.main.us.txt` names `g_PartyMenuTables` at 0x8009A0C8 (size 0x36, three tables); `include/game.h` `MenuTable` (size 0x12, row at +0x0B). Table 0's row is `menuCursor` (#78), table 1's is `partyPick` (#215); table 2's row (0x8009A0F7) is unread.
- Hypotheses (no source): the Order party cursor is `partyPick`; after a pick, a second cursor moves (table 1 or table 2); Circle on a different member swaps their party slots.

## Attempt 1: Tier 2 scenarios
`runner/test/unit/order-scenarios.js` generates four scenarios; `order.test.js` checks them. All start from #351's save (party Cloud, Barret, Tifa) on the Order row (five planned Downs) and mark `o0`; each press is followed by 60 frames and a mark.
- `save-boot-45a-order-cursor`: Circle, Down, Down, Up. Reports `pick`, `t2row`, `row0` raw at the end; a track check (overlay window, may miss) for 0, 1, 2, 1. Checks no row byte or savemap-sample change; rerun.
- `save-boot-45b-order-row-toggle-barret`: Circle, Down, Circle, Circle. Checks Barret's row byte changed since `o2` and reads 0xFE/0xFF, Cloud's and Tifa's unchanged; rerun.
- `save-boot-45c-order-swap`: Circle, Circle, Down, Circle. Checks the party slots read 1, 0, 2; no row byte changed; rerun.
- `save-boot-45d-order-picked-cursor` (diagnostic): Circle, Circle, Down. Reports `pick` and `t2row`; checks nothing is committed.

Only frame counts, small cursor values, party slot ids (0-2), change signs, match counts and addresses leave the run.

## Results
### Attempt 1: `40d5362`, tier2 check 154060547604 (171 pass, 1 fail)
| scenario | status | metrics |
|---|---|---|
| 45a order-cursor | pass | pick 0, t2row 1, row0 5, trk_n 0, match 1, load_done 371 |
| 45b order-row-toggle-barret | pass | b_sign -1, b_valid 1, pick 0, t2row 1, match 1 |
| 45c order-swap | **fail** | slot0 1, slot1 0, slot2 2, pick 0, t2row 1, match 1 |
| 45d order-picked-cursor | pass | pick 0, t2row 1, row0 5, game_state 5 |

What this shows:
- **The Order cursor is table 2's row, not `partyPick`.** After Circle, Down, Down, Up `t2row` reads 1 and `pick` 0 (45a); after Circle, Circle (pick Cloud), Down, `t2row` reads 1 (45d), so the same byte moves after a pick. `menuCursor` stays 5 (Order) throughout. Nothing in the overlay window followed 0, 1, 2, 1 (no overlay is loaded). The intermediate values are read in attempt 2 (45e).
- **A second member's row toggles:** Circle, Down, Circle, Circle moved Barret (record 1) from the front row to the back (`b_sign` -1, a valid row value); Cloud's and Tifa's bytes and the savemap sample are unchanged; a rerun matches. `characterRow` now holds for records 0 and 1.
- **Circle on a different member swaps them:** the slots read 1, 0, 2. The scenario failed on its own check that HP and MP stayed unchanged: `partyHp0`-`2` and `partyMp0` are per party slot (`g_ActiveCharacters`), so they move with the members. That check was wrong, not the swap; attempt 2 checks that slot 0's HP is now below slot 1's instead (Barret 100, Cloud 200 in the save).

### Attempt 2: per-press reads and a corrected swap check
- `save-boot-45c-order-swap`: the same input; checks slots 1, 0, 2, `hp0 < hp1` (`hp_sign`), slot 2's HP, the inventory slot and Cloud's gear unchanged, no row byte changed, rerun.
- `save-boot-45e-order-cursor-sequence`: Circle, Down, Down, Up with a one-frame check that `t2row` reads 0, 1, 2, 1 after each, then Down, Down, reporting `t2row` raw (0 = wraps, 2 = stops).
45a, 45b and 45d are unchanged, so their metrics double as the determinism run.

### Attempt 2: `ade74bb`, tier2 check 154068678581 (173 pass, 0 fail)
| scenario | metrics |
|---|---|
| 45a order-cursor | pick 0, t2row 1, row0 5, trk_n 0, match 1 (as attempt 1) |
| 45b order-row-toggle-barret | b_sign -1, b_valid 1, pick 0, t2row 1, match 1 (as attempt 1) |
| 45c order-swap | slot0 1, slot1 0, slot2 2, hp_sign -1, pick 0, t2row 1, match 1 |
| 45d order-picked-cursor | pick 0, t2row 1, row0 5 (as attempt 1) |
| 45e order-cursor-sequence | t2row 0 at the end, pick 0, row0 5, match 1 |

What this shows:
- **`orderCursor` = `g_PartyMenuTables[2].row` (0x8009A0F7), confirmed.** It read 0, 1, 2, 1 after Circle, Down, Down, Up (each a one-frame check; 45e passed), and Down, Down from slot 1 ended on 0: **the column wraps** (1 → 2 → 0). `partyPick` stays 0 throughout.
- **The swap is confirmed** (45c): slots 1, 0, 2, slot 0's HP now below slot 1's, the per-record values unchanged, a rerun matches.
- 45a, 45b and 45d give the same metrics as attempt 1 (determinism).

## Promotion to `semantic/`
- `semantic/addresses.js`: `orderCursor` (0x8009A0F7, s8, confirmed by 45e); `characterRow`'s source now names 45b and says which records were toggled (0 and 1), as #355's reviewer asked.
- `semantic/order-screen.js` (+ JSON): `ORDER_ROW`, `ORDER_SCREEN_ACTIONS`, `orderFocusAfter` (the panel's focus model), `orderCursorPlan` (never crosses an end, though the column wraps), `orderMembers`, `orderRowLabel`, `orderToggled`, `orderMemberLabel`.
- `semantic/layer.js` `orderScreen()`: `{ onOrderRow, cursor, rows }`.
