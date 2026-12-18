# #376: native Order panel

Follows #355 (`notes/355-order-limit-screens.md`): Order loads no overlay (`menuOverlay` stays 0); from the Order row, Circle enters the party column, Circle picks a member, and Circle on the same member toggles that member's row (`characterRow`, confirmed for record 0 only).

## Decision (agent default, Trip mode rule 11): the Order-open signal
No overlay id marks the Order screen, and the main menu (`SysMenuShow`) is not decompiled, so no source names a state byte. The track-check windows (`runner/format2.js`) do not reach the main executable's data, and adding one is outside this issue's paths. The panel therefore tracks the party-column focus as its own state, as the issue allows: it is on the Order row while the main menu is open (`gameState` 5, `menuOverlay` 0) with `menuCursor` on the Order row, and it follows the focus from the press edges it sees (see "Panel").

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

## Panel (`web/js/native-order.js`, Labs flag `native-order`, off by default)
- **Focus.** `orderFocusAfter` over the press edges of every other input source (`mixer.onChange`): Circle on the Order row enters the party column, Cross leaves it, directions keep it, anything else (a pad Circle that picks, Triangle, ...) makes it unknown. Whenever `orderScreen()` says the cursor is off the Order row (or the menu is closed, or an overlay is open), the focus is reset to the main column. The panel shows only while the focus is the party column or unknown; when unknown, the member taps are off with "Pad used: move off Order and back to tap".
- **Toggle.** A member tap reads `orderCursor`, runs `orderCursorPlan` (never crosses an end) through `createPlanExecutor` with the cursor checked every frame, then waits 1 s, presses Circle (pick), waits 1 s, presses Circle (toggle): Tier 2 proved the toggle with 60 frames between presses. It confirms by the member's `characterRow` reading the other row within 8 polls ("Now in the back row"), else "No change seen". A cursor that does not move as planned stops the plan and no Circle is sent. Other input while the panel acts stops it and makes the focus unknown.
- **Back** presses Cross (to the main column; the panel hides). **Hide** uncovers the picture until the Order row is left.
- Labels are ids ("Character #1: Back"): the `game-names` tables hold no character names. Only filled party slots are offered.
- Not done: a swap (Circle on two different members; 45c shows it works), the menu theme (`THEMED_PANELS`), and an empty party slot's effect on the cursor.

## Tests
- Tier 1 unit: `order.test.js` (scenario generator), `semantic-order-screen.test.js` (pure module and the `orderScreen()` reader on synthetic memory), `semantic.test.js` (confirmed list gains `orderCursor`).
- Tier 1 browser: `web/test/native-order-browser.test.js`, a simulated main menu and Order screen as Tier 2 read it: flag off; shown only after Circle on Order; toggles with Down, Circle, Circle and Up, Circle, Circle; a stuck cursor sends no Circle; other input turns taps off until Order is left; Back presses Cross; the classic pad works with the panel up; layout in portrait and landscape (with and without `safe-layout`).

## #381: follow-ups
Filed from PR #380's review. Generator `runner/test/unit/order-panel-scenarios.js`, checked by `order-panel.test.js`.
- **`save-boot-45f-order-cursor-wrap`**: Circle, Down, Down, Down from the Order row, each followed by 60 frames and a one-frame check that `orderCursor` (t2row) reads 0, 1, 2, 0. Down from slot 2 is checked directly, not inferred from an end value as in 45e; the final value is also asserted (`wrap`).
- **`save-boot-45g-order-panel-timing`**: the panel's own timing on Tifa (slot 2, character record 2): Circle (enter), then `orderCursorPlan(0, 2)` with each step checked on t2row, 60 frames (`STEP_MS`), Circle held 6 frames (`PRESS_MS`), 60 frames, Circle held 6 frames, 120 frames. Checks Tifa's row byte changed since the second Circle and reads a row value; Cloud's and Barret's unchanged. Then Back as the panel sends it (Cross held 6 frames), and a Down must move `menuCursor` 5 → 6 within 30 frames (`main_wait`) with t2row unchanged: the focus model's "Cross returns to the main column". The frame counts come from `web/js/native-order.js`, so a change to the panel's timing fails the generator check until the scenario is regenerated.
- `web/js/native-order.js`: the confirm message uses `orderRowLabel` (no FF7 value in `web/js`).
- `native-order` is themed under `menu-theme` (`THEMED_PANELS`); its browser suite runs again with the theme on.
- Not done: a swap action on the panel (45c shows Circle on two members swaps them). Filed as #387.

### Results
`63d5f71`, tier2 check 154661681588 (182 pass, 0 fail)
| scenario | metrics |
|---|---|
| 45f order-cursor-wrap | wrap 1, t2row 0, pick 0, row0 5, match 1 |
| 45g order-panel-timing | cur_wait 1, t_sign -1, t_valid 1, main_wait 1, row0 6, match 1 |

What this shows:
- **The wrap is direct:** Down from slot 2 read 0 on the next frame check (45f passed every one-frame check: 0, 1, 2, 0).
- **The panel's timing toggles a row:** the planned move to slot 2, then Circle and Circle held 6 frames with 60 frames released before each, moved Tifa (record 2) from the front row to the back (`t_sign` -1, a row value). `characterRow` now holds for records 0, 1 and 2.
- **Cross returns to the main column:** after the panel's Back (Cross held 6 frames), a Down moved `menuCursor` from 5 to 6 within a frame check and `orderCursor` stayed where it was. This backs `orderFocusAfter`'s party → main on Cross.
- Each run matches its rerun (`match` 1).

## #387: the swap action
- **Semantic** (`semantic/order-screen.js`): `ORDER_SCREEN_ACTIONS.swap` (Circle on the first member, Circle on the second; 45c), `orderSwapPlans(from, a, b)` (the move to the first member, then from it to the second; a == b throws: that is a toggle), `orderSwapped(before, after, a, b)` (the two slots hold each other's member, both were filled with different members, the third slot is unchanged).
- **Panel** (`web/js/native-order.js`; agent default, Trip mode rule 11): a Swap button beside Back and Hide. Swap, then a member (marked, nothing sent), then a different member sends: the planned move to the first (checked every frame), 1 s, Circle held 100 ms (pick), 1 s, the planned move to the second (checked; the cursor moves after a pick, 45d), 1 s, Circle held 100 ms (swap). It confirms by `party()` reading the swap within 8 polls ("Swapped"), else "No change seen". A second tap on the first member unpicks it; Swap again turns it off; one swap per tap of Swap. A swap needs no row read, only filled slots.
- **A stop after the pick** leaves a member picked in the game, which the focus model cannot follow: the focus becomes unknown (taps off until the Order row is left), as for a pad Circle.
- **Tier 2 `save-boot-45h-order-panel-swap`** (generated in `order-panel-scenarios.js`): the panel's swap of Tifa (slot 2) with Cloud (slot 0), so the move before the pick is Down, Down and the one after is Up, Up (45c only moved Down after a pick). Checks the slots read 2, 1, 0; slot 0's HP below slot 2's (HP is per slot); slot 1's HP and every row byte unchanged; the inventory slot and Cloud's gear unchanged; rerun.
- **Tier 1:** `semantic-order-screen.test.js` (the three exports), `order-panel.test.js` (45h's presses, timing and checks), `native-order-browser.test.js` (two swaps in a row then a toggle; unpick and Swap off send nothing; a cursor stuck after the pick sends no second Circle and makes the focus unknown).
