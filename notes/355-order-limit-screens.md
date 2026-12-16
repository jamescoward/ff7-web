# #355: Order and Limit screens (game-state halves)

This follows #348 (`notes/348-magic-screen.md`) and #353 (`notes/353-status-screen.md`).

## Sources (facts only, no code copied)
- **Xeeynamo/ff7-decomp @ `33ce78c`** (reference only, AGPL), `src/main/1F6B4.c`, enum `YamadaOvl`: "Ids 1 to 10 follow the order of the main menu entries". The seventh name is `YAMA_LIMTMENU`, so **Limit (main-menu row 6) should ask for overlay 7**; `func_80026090` loads it. The sixth is `YAMA_CHNGMENU` (6), in Order's place, but nothing in the decompiled C loads it, and the main menu's dispatch (`SysMenuShow`) is not decompiled. Whether Order loads an overlay has no source. Source claims until Tier 2 reads them.
- Same repository, `include/game.h`, `SavePartyMember`: `order` at **+0x20** of each 0x84-byte character record (after `status_flags` at +0x1F), commented "0xFF = front row, 0xFE = back row". The savemap's records start at +0x54 (`CHARACTER_RECORDS` in `semantic/addresses.js`). The save generator does not write this byte, so the save's value is the disc baseline's.
- How Order is driven has no source. Hypothesis (as the screen is commonly played): Circle on the Order row moves the cursor to the party, Circle picks a member, and Circle on the same member again toggles that member's row (on a different member it swaps their places).
- The save is #351's `harness/saves/disc1-md1stin-magic-party.json`: party Cloud, Barret, Tifa (records 0, 1, 2).

## Attempt 1: Tier 2 scenarios
`runner/test/unit/order-limit-scenarios.js` generates three scenarios; `order-limit.test.js` checks them.
- `save-boot-44a-limit-screen-open` (acceptance 1 and 3): the planned move to row 6 (`menuPanelPlan(0, 6)`: four Ups through the wrap, 0 → 9 → 8 → 7 → 6), mark, then Circle every 60 frames until `menu_ovl` reads any id in 1–16, then 120 frames. Checks `menu_ovl` 7, still in the menu in field 116, a savemap sample unchanged, and a rerun. Reports `ovl_wait` (61 = a party pick came first), the raw `menu_ovl`, `menu_prev` and `partyPick`.
- `save-boot-44b-order-row-toggle` (acceptance 2 and 3): the planned move to row 5 (five Downs), mark `o0`, Circle three times with 60 frames and a mark after each. Checks Cloud's order byte changed since `o0` (`c_sign`: -1 front to back, 1 back to front) and reads 0xFE or 0xFF (`c_valid`), Barret's and Tifa's unchanged, the savemap sample unchanged, still in the menu, and a rerun. Reports `menu_ovl` and `menu_prev` raw (does Order load an overlay?) and `partyPick`.
- `save-boot-44c-order-row-toggle-back` (diagnostic): as 44b with five Circles; Cloud's byte changed since `o3` (`back_sign`) and is unchanged since `o0` (`end_sign` 0).

The row bytes are compared inside the run and never reported raw. Only frame counts, overlay ids, `partyPick`, change signs, pass/fail and match counts leave the run.

## Results
### Attempt 1: `1fd9e36`, tier2 check 153431356801 (168 pass, 0 fail)
| scenario | metrics |
|---|---|
| 44a limit-screen-open | row_wait 1, ovl_wait 61, menu_ovl 7, menu_prev 0, pick 0, game_state 5, match 1, load_done 371 |
| 44b order-row-toggle | row_wait 1, menu_ovl 0, menu_prev 0, pick 0, c_sign -1, c_valid 1, match 1, load_done 371 |
| 44c order-row-toggle-back | menu_ovl 0, pick 0, back_sign 1, end_sign 0, load_done 371 |

What this shows:
- **`menuOverlay` value 7 is the Limit screen.** It is asked for at the second Circle (`ovl_wait` 61), so a party pick comes first, as for Magic, Materia, Equip and Status. This matches the decomp's enum order (`YAMA_LIMTMENU`). The savemap sample is unchanged and a rerun matches.
- **Order loads no overlay.** `menuOverlay` and the id before it stay 0 through the Order screen, so the enum's `YAMA_CHNGMENU` (6) is not asked for by Order; 6 stays unread.
- **Three Circles from the Order row move Cloud from the front row to the back.** His order byte (record 0 + 0x20) fell (`c_sign` -1) to a value in 0xFE–0xFF, so it went 0xFF → 0xFE; Barret's and Tifa's bytes, the party, HP, MP, an inventory slot and Cloud's gear are unchanged; a rerun matches. The first Circle enters the party column, the second picks Cloud (`partyPick` reads 0 throughout), the third, on the same member, toggles his row.
- **Two more Circles move him back** (44c: it rose since `o3` and ends equal to its value at `o0`).

### Attempt 2: promote to `semantic/` (determinism run)
`semantic/addresses.js` gains `MENU_OVERLAY_LIMIT = 7`, `values[7] = 'limit'`, `confirmedValues[7]` = save-boot-44a, and the entry `characterRow` (record + 0x20, stride 0x84, 9 records; confirmed by 44b). Synced to `web/js/semantic/`; `addresses.json` regenerated. Two tests used 7 or the unconfirmed list as examples: `semantic-item-screen.test.js` now uses 6 as its unconfirmed overlay, and `semantic.test.js` lists `characterRow` as confirmed. `semantic-equip-screen.test.js` adds 7 to its "closed, confirmed" overlays. The scenarios are unchanged, so the next Tier 2 run is the determinism run.

## Follow-ups
- A native Order panel (front/back row per member, swap two members): a swap (Circle on two different members) is not read yet; `partyPick` did not move during the toggle, so the Order cursor is not that byte.
- A native Limit panel: the Limit overlay's cursors and the learned-limit bits (`SavePartyMember.limit_learn`, +0x22) are unread.
