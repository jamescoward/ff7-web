# #353: Status screen (game-state half)

This follows #348 (`notes/348-magic-screen.md`) and #351 (`notes/351-magic-cursors.md`).

## Sources (facts only, no code copied)
- **Xeeynamo/ff7-decomp @ `33ce78c`** (reference only, AGPL), `src/main/1F6B4.c`, enum `YamadaOvl`: "Ids 1 to 10 follow the order of the main menu entries". Its sixth name is `YAMA_STATMENU`, so **Status (main-menu row 4) should ask for overlay 5**. A source claim until Tier 2 reads it. Item 1, Magic 2, Materia 3, Equip 4 and Save 10 are confirmed.
- The Status overlay is **not decompiled** there (`src/menu` holds bginmenu, cnfgmenu, itemmenu, savemenu and title only), so how the screen moves between members has no source.
- The save is #351's `harness/saves/disc1-md1stin-magic-party.json`: party Cloud, Barret, Tifa (records 0, 1, 2) with different HP and maxima, materia 53 and 49 on Cloud's weapon.

## Attempt 1: Tier 2 scenarios
`runner/test/unit/status-scenarios.js` generates three scenarios; `status.test.js` checks them.
- `save-boot-43a-status-screen-open` (acceptance 1 and 3): the planned move to row 4 (`menuPanelPlan(0, 4)`), mark, then Circle every 60 frames until `menu_ovl` reads **any** id in 1–16 (so a different id is read, not timed out), then 120 frames. Checks `menu_ovl` 5, still in the menu in field 116, a savemap sample unchanged since the mark, and a rerun matches. Reports `ovl_wait` (61 = a party pick came first), the raw `menu_ovl`, `menu_prev` and `partyPick`.
- `save-boot-43b-status-switch-shoulder` (acceptance 2, diagnostic): as 43a, then R1, R1, L1 with a mark before and after each press. A track check looks for a member index reading 0, 1, 2, 1 in the overlay window (may miss); `partyPick` is reported at the end.
- `save-boot-43c-status-switch-updown`: the same with Down, Down, Up.

**Savemap unchanged** is checked on a sample, not the whole savemap: the three party slots, the three HPs, Cloud's MP, inventory slot 0, Cloud's weapon and weapon materia slot 0 (all confirmed entries). The scenario format has no whole-savemap hash check.

Only frame counts, overlay ids, `partyPick`, match counts, change signs and addresses leave the run.

## Results
_Pending the first Tier 2 run._

## What a read-only Status panel can use today (confirmed in `semantic/`)
Per party slot (from `semantic/addresses.js`, all `confirmed`):
- who: `partySlot0-2` (character id);
- HP, max HP, MP, max MP: `partyHp0-2`, `partyMaxHp0-2`, `partyMp0-2`, `partyMaxMp0-2`;
- limit bar (outside battle): `characterLimit[record]`;
- equipment: `characterWeapon`, `characterArmor`, `characterAccessory` (per record; names via `semantic/game-names.js` from the player's own disc);
- materia: `characterWeaponMateria`, `characterArmorMateria` (8 slots each, per record).

Not confirmed, so **follow-ups, not guessed**: level and experience, the base stats (Strength, Dexterity, Vitality, Magic, Spirit, Luck), the derived stats (Attack, Defense, Magic attack and defense, evade percentages), the limit level and learned limits, status effects, and element and status attack/defence (the Status screen's second and third pages). Each needs a character-record offset confirmed in Tier 2 (a save with author-chosen values, as #130 did for HP and MP).
