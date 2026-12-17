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
(pending: first Tier 2 run)
