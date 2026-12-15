# #352: native Magic panel

This follows #348 (`notes/348-magic-screen.md`) and #351 (`notes/351-magic-cursors.md`).

## What the panel needs that #351 did not read
1. **Which page the screen is on.** `magicCursors()` reads all five cursors at once; the category, spell and target MenuTables keep their values while another page is active, so the cursors alone do not say whether a Circle will open the list, pick a spell or cast. A panel that guesses could cast on the wrong target. Without a page byte, the panel can only track the page from its own presses, which breaks as soon as the player uses the pad.
2. **Which spell sits in which grid cell.** In battle, `g_ActiveCharacters[n].enabledMagic` (`battleMagicId<n>`, 54 entries, fixed places by attack id) is the list (#253). Hypothesis: the Magic screen draws the same table, so list entry i of the member the screen was opened for is `enabledMagic[i]`.

## Semantic helpers (`semantic/magic-screen.js`)
- `MAGIC_GRID`: 3 columns, 7 rows a page (both confirmed, #351), 18 rows / 54 entries (hypothesis, from the battle list).
- `magicSpellIndex`, `magicSpellStep`, `magicSpellPlan(from, toIndex)`: vertical first, then horizontal, never wrapping (wrapping is not read). Every step carries the row, offset and column it should leave; `magicSpellCursor(plan, read)` gives the executor -1 when the index is right but the row/offset/column triple is not, so the plan stops.
- `magicTargetPlan(from, to)`: party slots 0-2, no wrap (#351 41b).
- `magicSpellEntries(ids)`, `magicSpellLabel`: ids only (`Spell #n`); the `game-names` tables hold no spell names today, so the label stays the id even with that flag on.

## Attempt 1: Tier 2 scenarios (`runner/test/unit/native-magic-scenarios.js`)
All load #351's save (`disc1-md1stin-magic-party`) and open the Magic screen as 41a does.
- `save-boot-42a-magic-page-track` (diagnostic, `mayMiss`): marks on the category, list, category (Cross), list, target; searches the overlay window for 0,1,0,1,2 and 1,2,1,2,3. Reports `menu_ovl` at the end, which shows whether Cross from the list kept the screen open.
- `save-boot-42b-magic-panel-cast-0-on-1` (the issue's Tier 2 acceptance): the panel's `magicSpellPlan({0,0,0}, 0)` (no presses) and `magicTargetPlan(0, 1)` (Down), each press checked, cast on slot 1: HP up, Cloud's MP down, others unchanged, rerun matches. The same presses as #351's 41b, now generated from the panel's module.
- `save-boot-42c-magic-panel-cast-1-on-2`: entry 1 (Right) on slot 2 (Down, Down). Hypothesis: entry 1 is a castable healing spell (in battle, #253 read id 1 there).
- `save-boot-42d-magic-list-read`: `enabledMagic[0..3]` of party slot 0 with the list open; hypothesis 0, 1, 2, 255.

## Results
### Attempt 1: `0cfa1a5`-era push, tier2 check 153013336925 (157 pass, 0 fail)
| scenario | metrics |
|---|---|
| 42a page-track | ovl_wait 61; z_n 0, o_n 0; menu_ovl 2 |
| 42b cast 0 on 1 | ovl_wait 61, w_t 1, cast_wait 1, hp_d 1, mp_d -1, match 1 |
| 42c cast 1 on 2 | ovl_wait 61, w_s 1, w_t 1, cast_wait 1, hp_d 1, mp_d -1, match 1 |
| 42d list read | e0 0, e1 1, e2 2, e3 255 |

What this shows:
- **The issue's Tier 2 acceptance holds:** the plans the panel builds (`magicSpellPlan`, `magicTargetPlan`) cast entry 0 on slot 1 (42b) and, with a column move checked on row, offset and column, entry 1 on slot 2 (42c). Each press was seen on the first frame checked.
- **The menu's spell list is `enabledMagic`** of the member, as far as read: with the list open, entries 0-3 of party slot 0 read 0, 1, 2, 0xFF, as #253 read in battle, and entry 1 (the cell one Right of the first) cast a healing spell (42c). A source-free hypothesis made good on two cells, not on every cell.
- **No page byte** in the overlay window follows 0,1,0,1,2 or 1,2,1,2,3 over category, list, category, list, target. The screen was still open at the end (menu_ovl 2), so Cross from the list did not close it.

### Attempt 2: the page model, by cursor responses (42e, 42f)
As the Equip panel does (#121, #216: no page variable there either), the panel tracks the page itself: the screen opens on the category page; its own Circle and Cross move the page; any input from another source makes the page unknown and disables spell and member taps until the screen is reopened. 42e checks the moves the model uses: after a cast, a Down moves the target (still the target page); Cross then Down moves the spell row (the list page); Cross then Down moves the category (the category page). 42f opens the screen for party slot 1: partyPick reads 1 there and slot 1's `enabledMagic` is empty (Barret holds no materia), so the panel shows the picked member's list.
