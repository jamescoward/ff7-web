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
### Attempt 1: `9daa9b7`, tier2 check 149751744160 (145 pass, 0 fail)
| scenario | metrics |
|---|---|
| 39a magic-screen-open | row_wait 1, ovl_wait 61, menu_ovl 2, menu_prev 0, hp_d 0, mp_d 0, game_state 5, load_done 371 |
| 39b magic-cast-plan | ovl_wait 61, cast_wait 121, hp_d 1, mp_d -1, menu_ovl 2, match 1, load_done 371 |

What this shows:
- **`menuOverlay` value 2 is the Magic screen.** It is asked for at the second Circle (`ovl_wait` 61 is the press at frame 60 plus one frame), so, as for Materia and Equip, the first Circle is the party pick. This matches the decomp's enum order.
- **The acceptance passes on the first attempt.** HP first changed one frame after the third Circle on the Magic screen (`cast_wait` 121: presses at 0, 60 and 120). HP rose and MP fell since the mark, the overlay is still 2, and a rerun matches. That fits the hypothesis: category row, spell 0, then target Cloud. No Magic-screen cursor is read, so this is shown **for this save** only.

### Confirmation push (determinism run)
`semantic/addresses.js` gains `MENU_OVERLAY_MAGIC = 2`, `values[2] = 'magic'` and `confirmedValues[2]` = save-boot-39a (synced to `web/js/semantic/`; `addresses.json` regenerated). The scenario descriptions now say 2 is confirmed; inputs and checks are unchanged. `semantic-equip-screen.test.js` used 2 as its example of an unconfirmed overlay value; it now uses 5 (Status, still unread), and 2 joins the "closed, confirmed" list, as #241 did for 3.

Tier 2 on `4441f6e` (check 149757522175, 145 pass, 0 fail): 39a and 39b report **identical metrics** to attempt 1, field for field, and 39b's rerun matched. So the overlay id and the cast are deterministic over two runs.

## Limits
- One save: Cloud alone, one healing materia. Other spells, other targets, a party of more than one and the Magic screen's cursors are not read.
- A track search for the Magic screen's cursors (as #216 did for Equip) is the follow-up a native Magic panel would need.
