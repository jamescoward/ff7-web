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
Pending.
