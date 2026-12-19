# #391: character and command names in battle

Part 1 (game-state lane): facts, readers and Tier 2 checks. Part 2 (UI, Labs flag `game-names`) follows in its own PR.

**No name, decoded string or byte from the disc or RAM goes in the repo, issues, PRs, logs or scenario results** (`docs/SECURITY.md`, issue #391). Tier 2 reports command IDs (numbers) and pass/fail only.

## Sources
- **decomp:** Xeeynamo/ff7-decomp @ `33ce78c94021b2e1705785347da58a2ca30ba705`. Reference only, for addresses and layouts: no code copied; its maintainers forbid LLM-written contributions there.
  - `include/game.h`: `ActiveCharacterData` (`commandMenu[NUM_BATTLE_COMMANDS]` at +0x04C; `NUM_BATTLE_COMMANDS` 16), `ActiveCharCommandMenu` (6 bytes: `id` at +0, then `initialCursorAction`, `targetFlags`, `menuOptionFlags`, `allCount`, `materiaEffectFlags`), `SavePartyMember` (`limit_charge` at +0x0F, `u8 name[12]` at +0x10, `weapon` at +0x1C).
  - `src/main/17238.c`: `SysInitPlayerTempStat` sets every `commandMenu[i].id` to 0xFF; `SysCopyAndSortCommand` / `SysCopyCommandToUnitStructure(commandId, order)` write `commandMenu[order].id`, where `order` comes from `SysGetCommandOrder` (still asm). So the cell a command lands in is decided there, not read here.
  - `src/battle/battle_private.h`: `CMD_ATTACK = 0x01`; `src/battle/battle.c` `g_BattleCmdDefaults` lists 0x01 `CMD_ATTACK`, 0x02 `CMD_MAGIC`, 0x03 `CMD_SUMMON`, 0x04 `CMD_ITEM`, 0x05 `CMD_STEAL` ….
- **wiki:** ff7-mods/ff7-flat-wiki @ `638936503b1ca08243d73846dde4299419bcf542` (the pin #260 used).
  - `docs/FF7/Kernel/Kernel.bin.md`: row 18 (1-based) "Command Names" → **0-based section 17**, as #260's note listed.
  - `docs/FF7/Command_data.md`: section 1 "Command data", 32 entries of 8 bytes, one per command ID → `NAME_KIND_COUNTS.command` 32 (an upper bound; Tier 2 reports the real count).
  - `docs/FF7/Battle/Battle_Mechanics.md`: Active Character Data 04Ch "Enabled Command Menu (16 entries of 6 bytes)"; the battle action queue's "Action command index (e.g CMD_MAGIC = 0x02)".
  - `docs/FF7/Savemap.md`: character names are FF Text.

## Facts and hypotheses
| What | Entry | Where | Status |
|---|---|---|---|
| Command names | `KERNEL_NAME_SECTIONS.command` | KERNEL.BIN section 17 (0-based) | source claim; Tier 2 `kernel-names-4-command` |
| Command ID per menu cell | `battleCommandId0`–`2` | `g_ActiveCharacters[slot]` (0x8009D84C + slot × 0x440) + 0x4C, 16 cells, stride 6, u8; 0xFF none | hypothesis until 4j and 49a pass |
| Cell ↔ cursor | — | cell = column × 4 + row (4 rows a column, `battleCommandRow`) | hypothesis: fits #171 (Attack row 0, Down to Item row 3) only if Item's cell is 3 |
| Character name | `characterName` | savemap record (0x8009C738 + record × 0x84) + 0x10, 12 bytes FF7 text | hypothesis until 49b passes |

`g_ActiveCharacters` is indexed by party slot (confirmed for `partyHp`, #78/#101, and for `battleMagicId0`, #253).

## Readers (`semantic/layer.js`)
- `battleCommands(slot)` → `{ value: [id|null × 16] }`, 0xFF as null. Only reads a **confirmed** `battleCommandId<slot>`; until Tier 2 confirms it, value is null.
- `partyName(slot)` → `{ value: Uint8Array(12) }`, the record's name bytes for `decodeFf7Text` on the device; reasons `empty slot`, `no record` (IDs 9–11). Only reads a confirmed `characterName` and a confirmed party slot.
- Tier 1: `runner/test/unit/semantic-battle-names-reader.test.js` (synthetic memory, author-made names).

## Tier 2 check `ff7Text` (new, format 2)
`{ "ff7Text": { "from": "<address>", "bytes": 1-64 }, "metric" }`: at the end of the script, the bytes are decoded inside the run with `decodeFf7Text` (`runner/kernel-names.js` `textHolds`). It passes for a non-empty string that ends (0xFF) within the bytes with no unknown byte. Only pass or fail leaves the run: not the bytes, the text or its length. Tier 1: loader and `textHolds` in `runner/test/unit/kernel-names.test.js`; a run on the pad-echo fixture in `runner/test/tier1/format2.test.js`.

## Tier 2 scenarios (four; the validator allows 192, main had 185)
- `kernel-names-4-command`: the command table builds, no entry fails, count in 1–32. Reports `command_n`, `command_empty`, `command_bad`. Run 2 pins the count (min = max), as #260 did.
- `reactor-mode-4j-battle-command-ids` (from `battle`, the first guard battle, Cloud alone): cell 0 must read 1 (Attack); reports cells 0–4 as numbers (Cloud's materia there is not asserted); Cloud's name decodes (`n0_ok`).
- `save-boot-49a-battle-command-ids` (from `stats-battle`, Cloud, Barret, Tifa, no materia): for every slot, cells 0–4 must read 1, 0xFF, 0xFF, 4, 0xFF, and one Down takes slot 2's row from 0 to 3 in the same run (#171's order).
- `save-boot-49b-party-names` (from `stats-battle`): party slots read records 0, 1, 2, and each record's name decodes (`n0_ok`–`n2_ok`).

## Results
_Pending the first Tier 2 run on the PR._
