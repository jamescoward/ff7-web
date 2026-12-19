# #391: character and command names in battle

Part 1 (game-state lane, PR #397): facts, readers and Tier 2 checks. Part 2 (UI, Labs flag `game-names`): see "Part 2" at the end.

**No name, decoded string or byte from the disc or RAM goes in the repo, issues, PRs, logs or scenario results** (`docs/SECURITY.md`, issue #391). Tier 2 reports command IDs (numbers) and pass/fail only.

## Sources
- **decomp:** Xeeynamo/ff7-decomp @ `33ce78c94021b2e1705785347da58a2ca30ba705`. Reference only, for addresses and layouts: no code copied; its maintainers forbid LLM-written contributions there.
  - `include/game.h`: `ActiveCharacterData` (`commandMenu[NUM_BATTLE_COMMANDS]` at +0x04C; `NUM_BATTLE_COMMANDS` 16), `ActiveCharCommandMenu` (6 bytes: `id` at +0, then `initialCursorAction`, `targetFlags`, `menuOptionFlags`, `allCount`, `materiaEffectFlags`), `SavePartyMember` (`limit_charge` at +0x0F, `u8 name[12]` at +0x10, `weapon` at +0x1C).
  - `src/main/17238.c`: `SysInitPlayerTempStat` sets every `commandMenu[i].id` to 0xFF; `SysCopyAndSortCommand` / `SysCopyCommandToUnitStructure(commandId, order)` write `commandMenu[order].id`, where `order` comes from `SysGetCommandOrder` (still asm). So the cell a command lands in is decided there, not read here.
  - `src/battle/battle_private.h`: `CMD_ATTACK = 0x01`; `src/battle/battle.c` `g_BattleCmdDefaults` lists 0x01 `CMD_ATTACK`, 0x02 `CMD_MAGIC`, 0x03 `CMD_SUMMON`, 0x04 `CMD_ITEM`, 0x05 `CMD_STEAL` ….
- **wiki:** ff7-mods/ff7-flat-wiki @ `638936503b1ca08243d73846dde4299419bcf542` (the pin #260 used).
  - `docs/FF7/Kernel/Kernel.bin.md`: row 18 (1-based) "Command Names" → **0-based section 17**, as #260's note listed.
  - `docs/FF7/Command_data.md`: section 1 "Command data", 32 entries of 8 bytes, one per command ID → `NAME_KIND_COUNTS.command` 32 (the upper bound; Tier 2 read exactly 32, and `kernel-names-4` now pins it).
  - `docs/FF7/Battle/Battle_Mechanics.md`: Active Character Data 04Ch "Enabled Command Menu (16 entries of 6 bytes)"; the battle action queue's "Action command index (e.g CMD_MAGIC = 0x02)".
  - `docs/FF7/Savemap.md`: character names are FF Text.

## Facts and hypotheses
| What | Entry | Where | Status |
|---|---|---|---|
| Command names | `KERNEL_NAME_SECTIONS.command` | KERNEL.BIN section 17 (0-based) | confirmed: Tier 2 `kernel-names-4-command` (32 entries, all decode) |
| Command ID per menu cell | `battleCommandId0`–`2` | `g_ActiveCharacters[slot]` (0x8009D84C + slot × 0x440) + 0x4C, 16 cells, stride 6, u8; 0xFF none | confirmed (4j, 49a; see Results) |
| Cell ↔ cursor | — | cell = column × 4 + row (4 rows a column, `battleCommandRow`) | column 0: cell = row, tested for rows 0, 1 and 3 (4j's cursor steps); row 2 seen only empty; columns ≥ 1 not read |
| Character name | `characterName` | savemap record (0x8009C738 + record × 0x84) + 0x10, 12 bytes FF7 text | confirmed (49b) |

`g_ActiveCharacters` is indexed by party slot (confirmed for `partyHp`, #78/#101, and for `battleMagicId0`, #253).

## Readers (`semantic/layer.js`)
- `battleCommands(slot)` → `{ value: [id|null × 16] }`, 0xFF as null. Only reads a **confirmed** `battleCommandId<slot>` (all three are confirmed). A cell's label is section 17's entry **at the cell's command ID** (`nameFor('command', id)`), not entry n.
- `partyName(slot)` → `{ value: Uint8Array(12) }`, the record's name bytes for `decodeFf7Text` on the device; reasons `empty slot`, `no record` (IDs 9–11). Only reads a confirmed `characterName` and a confirmed party slot.
- Tier 1: `runner/test/unit/semantic-battle-names-reader.test.js` (synthetic memory, author-made names).

## Tier 2 check `ff7Text` (new, format 2)
`{ "ff7Text": { "from": "<address>", "bytes": 1-64 }, "metric" }`: at the end of the script, the bytes are decoded inside the run with `decodeFf7Text` (`runner/kernel-names.js` `textHolds`). It passes for a non-empty string that ends (0xFF) within the bytes with no unknown byte. Only pass or fail leaves the run: not the bytes, the text or its length. Tier 1: loader and `textHolds` in `runner/test/unit/kernel-names.test.js`; a run on the pad-echo fixture in `runner/test/tier1/format2.test.js`.

## Tier 2 scenarios (four; the validator allows 192, main had 185)
- `kernel-names-4-command`: the command table builds, no entry fails, count in 1–32. Reports `command_n`, `command_empty`, `command_bad`. Run 2 pins the count (min = max), as #260 did.
- `reactor-mode-4j-battle-command-ids` (from `battle`, the first guard battle, Cloud alone): cell 0 must read 1 (Attack); reports cells 0–4 as numbers (Cloud's materia there is not asserted); Cloud's name decodes (`n0_ok`).
- `save-boot-49a-battle-command-ids` (from `stats-battle`, Cloud, Barret, Tifa, no materia): for every slot, cells 0–4 must read 1, 0xFF, 0xFF, 4, 0xFF, and Down presses take slot 2's row from 0 to 3. That **one** press does it is measured by `save-boot-11d` (#171) on the same boot point in the same Tier 2 run.
- `save-boot-49b-party-names` (from `stats-battle`): party slots read records 0, 1, 2, and each record's name decodes (`n0_ok`–`n2_ok`).

## Results
### Tier 2 run 1 (PR #397 at `b2dc4a6`: 189 pass, 0 fail)
| Scenario | Metrics |
|---|---|
| `kernel-names-4-command` | ok 1, entries 32, empty 5, failed 0 |
| `reactor-mode-4j-battle-command-ids` | open_wait 60; cells 0–4: 1, 2, 0xFF, 4, 0xFF; Cloud's name decodes (n0_ok 1); match 1 (run 1 had no Down presses; see below) |
| `save-boot-49a-battle-command-ids` | open_wait 549; every slot: cell 0 = 1, cell 3 = 4 (and the asserted 0xFF in cells 1, 2, 4); slot 2's row 0 → 3 by one Down; match 1 |
| `save-boot-49b-party-names` | n0_ok, n1_ok, n2_ok 1; party records 0, 1, 2; match 1 |

Reading:
- **Section 17 is the command name table**: 32 entries, as many as the wiki's Command data, all decoding; 5 are empty (`nameFor` falls back for them). The scenario now pins 32 (min = max).
- **`commandMenu[n].id` holds the shown commands.** Attack is 1 and Item 4 in every slot, as the decomp's `CMD_*` numbering says. In the guard battle Cloud has a magic materia equipped, and cell 1 reads 2 (Magic), the row between Attack and Item; without materia, cells 1 and 2 are empty and the cursor skips from row 0 to row 3 (#171). So for column 0, **cell = row**. A second column (cell ≥ 4) only appears with more commands than four, which neither save has: those cells read 0xFF, and the column × 4 + row rule for them stays a hypothesis.
- **The name field is right**: every party record's 12 bytes at +0x10 decode cleanly. No byte or length left the run.
- `battleCommandId0`–`2` and `characterName` are now `confirmed`.

### Reviewer finding (PR #397, FAIL at a8624a1) and the fix
"cell = row in column 0" rested on rows 0 and 3 only: run 1 never moved the cursor in the guard battle, so the Magic row (1) was inferred. `reactor-mode-4j` now also asserts cells 1–3 (2, 0xFF, 4) and presses Down once at a time: the row must read 1 after the first press and 3 after the second (row 2, the empty cell, is skipped). The loader also refuses overlapping `ff7Text` ranges in one scenario, so several checks cannot probe a name's length (reviewer's non-blocking suggestion). Run 2 is the Tier 2 on that push.

### Tier 2 runs 2 and 3
- Run 2 (a8624a1, 189 pass) and run 3 (477b202, 189 pass) give **the same metrics as run 1** for all four scenarios (command table 32 / 5 empty / 0 bad; 4j cells 1, 2, 0xFF, 4, 0xFF; 49a cells 1 and 4 in every slot; every name decodes; reruns match).
- Run 3 is the first with 4j's cursor steps: it passes, so in the guard battle one Down reads row 1 (the Magic cell) and a second reads row 3 (Item), skipping the empty cell 2. **Cell = row in column 0 is now tested for rows 0, 1 and 3**; row 2 (Summon) was only seen empty.

## Part 2: names in the battle UI (Labs flag `game-names`)
All of it is off unless `game-names` is on. With the flag off nothing new is read, and the labels are the ones the panels build ("Slot N", "Command N"); a Tier 1 test counts the reads (0) and compares the labels.

| Where | What it shows | From |
|---|---|---|
| Battle HUD strip (`battle-hud`, `web/js/battle-hud.js`) | the character's name in place of "Slot N" | `partyName(slot)` → `characterNameLabel` (`semantic/game-text.js`), decoded on the device |
| Battle status lines (`battle-status-panel`, `web/js/battle-status-panel.js`) | the same names on the header and compact lines | as above |
| Battle command panel (`battle-panel`, `web/js/battle-panel.js`) | the command's name on each row | `battleCommands(actor)` and the disc's section 17 → `battleCommandLabels` (`semantic/battle-panel.js`) |

- **Fallbacks, per label.** A slot keeps "Slot N" when its read fails, the slot is empty, the bytes do not decode (unknown byte, no end byte), or the name is blank or holds a name variable. A row keeps "Command N" when there are no tables (flag off, gate not passed, or the disc read failed), the read is not confirmed, the cell has no command, or section 17 has no name for the ID.
- **Rows are cells 0–3** (column 0). Cells 0, 1 and 3 were checked against the cursor in Tier 2 (4j); cell 2 (Summon) follows the decomp's layout and was only seen empty, so a Summon row's label is not yet checked in a game. The panel has four rows, so cells ≥ 4 are never shown.
- **Character names need only the flag**, not the disc tables: they come from game memory (`gameNames.on()`), and are read at the panels' 4 Hz poll only while a row is shown. The command names need the tables (`gameNames.names()`).
- **Security.** Names are decoded into the labels and nowhere else: not logged, stored or sent; a decode error's message (which names a byte) is caught and not shown. Tier 1 uses author-made names only ("Nib", "Quillon", "Poke", "Spark", "Snack"), and checks web storage holds none of them.
- **Scope note.** `web/js/battle-status-panel.js` is not in #391's allowed paths; #392 added its `label` option for this issue (the part 1 merge comment on #391, 2026-12-19, points part 2 at it), and the change is the names read and passed to it.
- **Tests (Tier 1).** `runner/test/unit/semantic-battle-name-labels.test.js` (the two pure helpers), `web/test/battle-names-unit.test.js` (`partyLabels`, the panel's labels, no reads with the flag off), `web/test/battle-names-browser.test.js` (strip, rows and status lines with the flag on and off).
- **Tier 3 (deferred, #123):** with `game-names`, `battle-hud` and `battle-panel` on, in a battle on the iPhone: names in the strip, Attack, Magic, Item on the rows.
