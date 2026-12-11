# #348: Magic screen (game-state half)

This follows #241 (`notes/241-materia-screen.md`).

## Sources (facts only, no code copied)
- **Xeeynamo/ff7-decomp @ `33ce78c`** (reference only, AGPL), `src/main/1F6B4.c`, enum `YamadaOvl`: "ids 1 to 10 follow the order of the main menu entries" (`notes/121-native-equip.md`). Item 1, Materia 3, Equip 4 and Save 10 are confirmed, so **Magic (row 1) should be 2**. A source claim until Tier 2 reads it.
- The save is #253's `harness/saves/disc1-md1stin-battle-lists.json`: Cloud alone, HP 200 of 600, MP 300, weapon materia 53 (AP 40000) and 49. #253 saw spell 0 of that set raise HP and lower MP in battle (`notes/253-battle-lists.md`).
- Materia 53 is Restore in the Black Chocobo wiki's Materia ID Guide (https://sourceforge.net/p/blackchocobo/wiki/Materia_ID_Guide/, a source claim; 49 is Fire there). No name goes in a scenario or reaches the run.

## Attempt 1: Tier 2 scenarios
`runner/test/unit/magic-scenarios.js` generates two scenarios. `magic.test.js` checks them.
- `save-boot-39a-magic-screen-open` (acceptance 1): the planned move to row 1, then Circle every 60 frames until `menu_ovl` reads 2, then 120 frames. It checks:
  - `menu_ovl` reads 2;
  - Cloud's HP and MP are unchanged since before the Circles;
  - the menu is still open and the field is unchanged.

  It reports the raw `menu_ovl` and `menu_prev`, so a different id would refute the source claim.
- `save-boot-39b-magic-cast-plan` (acceptance 2): as 39a, then mark, and Circle every 60 frames until `partyHp0` differs from 200. It checks HP increased and MP decreased since the mark, the overlay is still 2, and a rerun matches.

  **Hypotheses:** the screen opens on its category row, the next Circle opens the spell list on spell 0, the next picks it, and the target cursor starts on Cloud. No Magic-screen cursor is read.

Only change signs, frame counts and the overlay ids leave the run; no HP or MP value does.

## Results
_Pending the first Tier 2 run._
