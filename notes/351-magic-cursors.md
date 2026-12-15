# #351: Magic screen cursors

This follows #348 (`notes/348-magic-screen.md`).

## Why a track search
Xeeynamo/ff7-decomp @ `33ce78c` (reference only) has no Magic menu overlay: `src/menu` holds only bginmenu, cnfgmenu, itemmenu, savemenu and title, and `config/` has no symbols file for a magic menu (the `symbols.magic-*` files are per-spell battle effects). So the cursors have no source, and this issue uses #216's format 2 `track` check over the `overlay` window, as #244 did for Materia.

## Save
`harness/saves/disc1-md1stin-magic-party.json`, all author-chosen: party Cloud, Barret, Tifa (records 0, 1, 2), HP 200/600, 100/500, 100/400; Cloud MP 300/300; Cloud's weapon holds materia 53 (AP 40000) and 49 (AP 0), the IDs #253 and #348 used. A source claim, not read: 53 is Restore and 49 is Fire in the Black Chocobo wiki's Materia ID Guide (https://sourceforge.net/p/blackchocobo/wiki/Materia_ID_Guide/). No name goes in a scenario.

## Attempt 1, step 1: search scenarios (`runner/test/unit/magic-cursor-scenarios.js`)
Each opens the Magic screen as #348's 39a does (planned move to row 1, Circle every 60 frames until `menuOverlay` reads 2, 120 frames). Each press is 4 frames, then 30 frames before the mark. Every search is `mayMiss`: each rests on a hypothesis.
- `40a-magic-category-track`: Down, Down, Up, Up; category 0, 1, 2, 1, 0 (three categories, and the cursor moves onto one with no materia for it).
- `40b-magic-spell-track`: Circle opens the spell list (#348), then Right, Right, Left, Left, Down, Up (a single Down and Up for the row, not the Down, Down, Up, Up the issue names; 41a's six Downs cover the row further). Three hypotheses for a three-column grid opening on its first entry: column 0, 1, 2, 1, 0, 0, 0; row 0, 0, 0, 0, 0, 1, 0 (weak); one index row × 3 + column 0, 1, 2, 1, 0, 3, 0.
- `40c`/`40d-magic-spell-offset-track-*`: in the list, marks after 0, 4, 5, …, 10 Downs; offset max(0, d − (P − 1)) for P = 5–7 (40c) and 8–10 (40d). Assumes the list has at least 11 rows (as when every spell has a fixed place); a short list does not scroll.
- `40e-magic-target-track`: a second Circle picks the first spell (#348), then Down, Down, Up, Up; target 0, 1, 2, 1, 0 (starts on party slot 0). No Circle follows, so nothing is cast. The target cursor may live outside the overlay window; then this search misses.

## Results
### Attempt 1, step 1: `98dc3f4`, tier2 check 152540028623 (151 pass, 0 fail)
| scenario | metrics |
|---|---|
| 40a category-track | ovl_wait 61; k_n 1, k_a1 0x801D2A87 |
| 40b spell-track | column: c_n 1, c_a1 0x801D2AAA; row: r_n 1, r_a1 0x801D2AAB; index: i_n 0 |
| 40c offset 5–7 | page 5: 0; page 6: 0; page 7: o7_n 2, first 0x801D2AA2 |
| 40d offset 8–10 | 0 matches each |
| 40e target-track | t_n 1, t_a1 0x801D2A99 |

What this shows:
- **One candidate each, laid out as three consecutive MenuTables** (#135, #216, #244: 0x12 bytes, rowOffset at +0x02, column at +0x0A, row at +0x0B):
  - category: the row of the table at 0x801D2A7C;
  - target: the row of the next table, 0x801D2A8E;
  - spell list: the table after that, 0x801D2AA0, with the column at +0x0A, the row at +0x0B and the page-7 offset match at +0x02 (its rowOffset).
- **The spell list is a grid with separate row and column bytes**, not one index (the index search found nothing).
- **The spell list shows 7 rows**, scrolls by one at the bottom, and has at least 11 rows with this save's two materia: only the page-7 hypothesis matched. That fits every spell having a fixed place (a hypothesis, not read).
- **The category cursor moves onto categories** this save has no materia for (Down, Down reached 2).
- **The target cursor starts on party slot 0** and moves Down, Down, Up, Up over slots 0, 1, 2, 1, 0.
- As in #216's 17c and #244's 24c, the offset search's second match is not reported.

## Attempt 1, step 2: acceptance (`save-boot-41a`, `41b`)
- **41a:** the category reads 0, Down 1, Up 0. In the list, column, row and offset read 0; Right, Right read column 1, 2; Left, Left 1, 0; nine Downs read row 1–6, then offset 1–3 with the row at 6. Nothing is cast: Cloud's and Barret's HP and Cloud's MP unchanged (Tifa's HP is not checked in 41a); a rerun matches.
- **41b:** in the list (column 0, row 0, offset 0), Circle picks the first spell, the target reads 0, the menu planner's move 0 → 1 is checked on the target candidate, and Circle casts: party slot 1's HP rises, Cloud's MP falls, slots 0 and 2 keep their HP; a rerun matches.

### Attempt 1, step 2 results: `ea4e9eb`, tier2 check 152549475024 (153 pass, 0 fail)
| scenario | metrics |
|---|---|
| 41a magic-cursors | ovl_wait 61, w_k1 1, w_c2 1, w_row6 1, w_off3 1, match 1 |
| 41b magic-cast-target | ovl_wait 61, w_t 1, cast_wait 1, hp_d 1, mp_d -1, match 1 |

40a–40e report the same metrics as on `98dc3f4`, field for field.

What this shows:
- **All five candidates are confirmed** on the first attempt: every value was read on the first frame checked after its press (each wait metric is 1). The category moves to 1 and back; the spell column reaches 2 and back to 0; six Downs read row 1–6, then three more read offset 1–3 with the row held at 6. Nothing is cast in 41a, and its rerun matches.
- **41b:** the target reads 0 after Circle picks the first spell, the planner's move reaches 1, and one Circle casts on party slot 1: its HP rose one frame after the press, Cloud's MP fell, and slots 0 and 2 kept their HP. A rerun matches.
- Entries added (confirmed): `magicCategoryCursor` (0x801D2A87, s8), `magicTargetCursor` (0x801D2A99, s8), `magicSpellColumn` (0x801D2AAA, s8), `magicSpellRow` (0x801D2AAB, s8), `magicSpellOffset` (0x801D2AA2, s16); `MAGIC_SPELL_PAGE_ROWS` 7 and `MAGIC_SPELL_COLUMNS` 3. The reader is `magicCursors()` (`semantic/layer.js`), with conformance fixtures in `runner/test/conformance/menus.json`.

### Determinism run: `86e1589`, tier2 check 152560070155 (153 pass, 0 fail)
All seven scenarios (40a–40e, 41a, 41b) report metrics **identical** to `ea4e9eb`, field for field, and 41a's and 41b's reruns match within the run. So the cursors and the targeted cast are deterministic over two runs (acceptance 3).

## Limits and follow-ups
- `magicSpellOffset` is typed s16 (a MenuTable rowOffset), but only its low byte was tracked and read (values 0–4).
- One save: Cloud's two materia, a party of three. Which spell sits in which grid cell (the order of spells in the list) is not read; a native Magic panel (#352) must get it from the list's layout or confirm by reading HP/MP after the cast.
- Categories 1 and 2 were only moved onto, never opened.
- Wrapping is not tested: no move went past an edge (the planner moves use `wraps: false`).
- The offset search's second page-7 match is unexplained, as in #216 and #244.
