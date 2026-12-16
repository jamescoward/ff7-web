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
### Attempt 1: `e538659`, tier2 check 153013336925 (157 pass, 0 fail)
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

### Attempt 2 results: `59b966d`, tier2 check 153023091750 (159 pass, 0 fail)
| scenario | metrics |
|---|---|
| 42e pages after cast | ovl_wait 61, w_t 1, cast_wait 1, w_tt 1, w_l 1, w_k 1, match 1 |
| 42f screen for slot 1 | w_p 1, ovl_wait 1, pick 1, f0 255, f3 255 |

42a-42d report the same metrics as attempt 1, field for field (a second run).

What this shows:
- **The page model holds** (42e): after the cast, a Down moved the target (the target page stays open, so another member can be tapped); Cross then Down moved the spell row with the target unchanged (back to the list); Cross then Down moved the category (back to the category page), and Up moved it back. Every response came on the first frame checked; the cast took effect and a rerun matches.
- **The member is the party pick** (42f): Circle on Magic, Down reads partyPick 1, and it still reads 1 once the Magic screen opens (the first Circle after the pick opened it, ovl_wait 1). Slot 1's `enabledMagic` entries read 0xFF (Barret holds no materia), so the panel would show no spells for him. Only slot 0's list (`battleMagicId0`) is confirmed; the panel shows no spells for slots 1 and 2 until theirs are (`magicSpells` returns null for a hypothesis entry).

## The panel (`web/js/native-magic.js`)
- Shown while `magicScreen().open` (a confirmed menu mode and overlay 2). The page is tracked: `category` on opening; the panel's own Circle and Cross move it by `magicPageAfter`; any other pad input (after the opening press is released) makes it unknown, and spell and member taps stay off until the screen is reopened. Each page change waits `MAGIC_PAGE_FRAMES` (60, the scenarios' wait) before the next step.
- Only ids Tier 2 cast from the menu are offered (`magicSpellOffered`); others are greyed out.
- Spell tap: on the category page with the category cursor on row 0, Circle opens the list; then `magicSpellPlan` from the read cursor, every press checked on row, offset and column (`magicSpellCursor`); then Circle (the target page). Member tap on the target page: `magicTargetPlan`, then Circle; the panel reads the party's MP before and after and says "Cast" when some MP fell.
- Any executor stop releases and sends nothing more (no Circle). Back presses Cross; Hide uncovers the picture.

## Limits
- Only list entries 0 and 1 were cast from the menu, entry 9 and later cells never; that every cell holds `enabledMagic[n]` rests on the battle list's layout (#253) plus these two cells.
- Categories 1 and 2 were never opened; the panel opens only category 0.
- Spells for party slots 1 and 2 are not offered (their list entries are hypotheses).
- Only spell ids 0 and 1 are offered (`MAGIC_MENU_CAST_IDS`: the ids Tier 2 cast from the menu). A spell the game does not cast from the menu (an attack spell) would leave the tracked page wrong, so every other spell is shown greyed out. Widening the set needs a Tier 2 cast of each id from the menu.
- Names: the `game-names` tables hold no spell names, so labels are `Spell #id` with that flag on too.
