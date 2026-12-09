# #328: a choice's option range (first and last line)

## Where the range is (reference only, no code)
Xeeynamo/ff7-decomp@d4db3de:
- `src/field/field_opcodes.c` `OpcodeFuncAsk` reads its parameters through `GET_PARAM_U8(n)`, the byte at `g_FieldScripts + g_FieldScriptPC[g_CurrentEntity] + n`. It passes params 2–5 to `FieldDialogAskUpdateStates(window, message, first, last, …)`. While the choice waits it returns 1 without `PC_INC`, so the script position stays on the opcode.
- `src/field/field_dialog.c`: opening a window sets `g_WindowToEntity[window] = g_CurrentEntity`; closing sets it to 0xFF. In `WSTATE_TXT_DONE` the chosen line is clamped to `first..last` (no wrap), and `pointerY = line * 16 + 6`.
- `config/symbols.main.us.txt`: `g_FieldScriptPC` 0x800831FC (u16 × 48), `g_WindowToEntity` 0x8008326C (u8 × 4), `g_FieldScripts` 0x8009C6DC (pointer).
- ff7-flat-wiki `48_ASK.md`: the opcode is 0x48.

So for window w: `entity = g_WindowToEntity[w]`, `pc = g_FieldScriptPC[entity]`, and the bytes at `g_FieldScripts + pc` are `48 ?? w msg first last`.

## Harness: `index` locations
A fixed `addr` or a constant `deref` can't reach a byte whose offset is a runtime value. Format 2 memory locations gain `index: { mem, stride }`: the location moves by another named u8/u16 location's value × stride (1–4), after any `deref`. Chains are at most 3 deep, and cycles are refused. A missing index, or a location outside RAM, gives a missing value. The scenarios chain `ent` → `pc` (stride 2) → `op`/`win`/`first`/`last` (deref 0/2/4/5 off `g_FieldScripts`, stride 1).

## Attempt 1 (`eb8bbb7`, tier2: 143 pass, 0 fail)
| scenario | o | a | op | win | first | last | y | stop_ok | match |
|---|---|---|---|---|---|---|---|---|---|
| 38a kalm-8 (window 0) | 1 | 1 | 72 | 0 | 1 | 2 | 22 | — | 1 |
| 38a hall-3 (window 2) | 1 | 3 | 72 | 2 | 1 | 2 | 22 | — | 1 |
| 38b kalm-8 | 1 | 1 | — | — | — | 2 | 38 | 0 | 1 |
| 38b hall-3 | 1 | 3 | — | — | — | 2 | 38 | 0 | 1 |

What the table shows:
- The byte at the owner's script position is 72 = 0x48, `ask`, and its window parameter is the window being shown. This holds at both choices, in windows 0 and 2.
- `first` is 1, the line the pointer opens on (pointerY 22).
- `last` is 2. After five Down presses pointerY is 38 = 2 × 16 + 6, and a sixth Down leaves it unchanged (`stop_ok` 0 = unchanged; the check passed). The pointer stops at `last`.
- Reruns match. The three entries are confirmed (scenario `save-boot-38a-choice-range-kalm-8`). The confirmation push pins `last` 2 in 38a, and `last` 2 and `y` 38 in 38b.

Only numbers left the sandbox: one opcode byte, the window parameter, two option lines, pointerY and the route results.

## For #177
`dialogue()` gives `choice: { row, first, last }`. Draw `last - first + 1` rows. Plan from `row` to the tapped row with Up/Down: the game clamps at both ends and doesn't wrap. Picking takes Circle.
