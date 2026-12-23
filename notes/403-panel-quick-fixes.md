# #403: panel quick fixes from the owner's device test (2026-12-23)

| Symptom on the iPhone | Cause | Fix |
|---|---|---|
| Main-menu Back and Close do nothing | both pressed Triangle, never checked in the game (`notes/115-menu-panel.md`, "Not verified") | Cross: Tier 2 closes the menu with it (`reactor-mode-3-menu-close`) and leaves the Item screen (`save-boot-14d`, `14e`) |
| Dragging in the menu exits it | a drag of 64 px holds Cross to run; Cross is cancel in menus and battle | `web/js/drag-run.js` polls `mode()` while drag-to-walk is shown; a confirmed menu or battle never gets Cross from a drag (`dragMayRun`) |
| Taps stop working after Equip | the party pick has the focus, so the main cursor does not move and the plan stops as `stuck`, silently | a line under the rows says so. The real fix is #405 |
| "Command 3" | the cell is empty (0xFF) and fell back to the generic label | the row is hidden, keeping its place (`battleCommandEmpty`), with `game-names` on |
| No way out of the battle Item list | the list view had no Back | `listBack` (Cross), also when the list cursor is not confirmed |
| "item #0" with `game-names` on | the list never used the tables | `battleListLabel` takes them. Spell names: #406 |
| Action buttons under Safari's toolbar | they sit at the bottom of the page | portrait with a menu or battle panel up: right under the panel |

Owner decision (2026-12-23): the panels must be complete without the on-screen gamepad, which takes too much space. It stays available from the Controls button.

## Limits
- The world map's menu keeps `gameState` at world (#226), so a drag there still holds Cross (#405).
- With `game-names` off no command ids are read, so an empty row still shows "Command N", as #391 fixed in its tests.
- The mode poll is 4 Hz: Cross may stay held up to about 250 ms into a menu opened while running.
- `save-boot-50a-battle-cross-back` checks Cross from target selection, the Magic list and the Item list, for slot 0.
- The result schema allows 192 Tier 2 scenarios and the repository has 190 with this one.
